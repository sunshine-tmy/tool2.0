import fs from "node:fs/promises";
import { createReadStream } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { nanoid } from "nanoid";
import sharp from "sharp";
import type { FastifyInstance } from "fastify";
import {
  ArchiveMediaRotationInputSchema,
  ContentArchiveItemSchema,
  XhsArchiveMediaParamsSchema,
  ApiFailureSchema,
  apiSuccessSchema,
  ok,
  fail,
  type ArchiveMediaRotationInput,
  type XhsArchiveMediaParams,
  type ContentArchiveMedia
} from "@toolbox/shared";
import type { AppConfig } from "../../../config";
import { REQUEST_QUOTAS } from "../../../security/request-quotas";
import { ContentArchiveStore, ContentArchiveStoreError } from "./store";
import { archiveMediaAssets, mediaFile } from "./media-assets";
import { probeMedia, runMediaProcess, VideoEditError, type MediaTools } from "../video-edit/renderer";

async function inspect(file: string, mimeType: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return { fileName: path.basename(file), mimeType, size: (await fs.stat(file)).size, checksum: hash.digest("hex") };
}

export function registerMediaRotation(
  app: FastifyInstance,
  store: ContentArchiveStore,
  config: AppConfig,
  tools: () => Promise<MediaTools>
) {
  const controllers = new Set<AbortController>();
  const pending = new Set<Promise<unknown>>();
  let closing = false;
  app.addHook("onClose", async () => {
    closing = true;
    controllers.forEach((controller) => controller.abort());
    await Promise.allSettled([...pending]);
  });
  app.post<{ Params: XhsArchiveMediaParams; Body: ArchiveMediaRotationInput }>(
    "/api/v1/tools/media-archive/items/:id/media/:mediaId/rotate",
    {
      config: { rateLimit: REQUEST_QUOTAS.ai.rateLimit, concurrencyLimit: 1 },
      schema: {
        params: XhsArchiveMediaParamsSchema,
        body: ArchiveMediaRotationInputSchema,
        response: {
          200: apiSuccessSchema(ContentArchiveItemSchema),
          400: ApiFailureSchema,
          404: ApiFailureSchema,
          409: ApiFailureSchema,
          413: ApiFailureSchema,
          415: ApiFailureSchema,
          429: ApiFailureSchema,
          503: ApiFailureSchema,
          507: ApiFailureSchema
        }
      }
    },
    async (request, reply) => {
      if (closing) return reply.code(503).send(fail("ARCHIVE_ROTATION_STOPPED", "服务正在退出，请稍后重试"));
      const controller = new AbortController();
      controllers.add(controller);
      const abort = () => controller.abort();
      request.raw.once("aborted", abort);
      reply.raw.once("close", abort);
      const work = (async () => {
        const current = await store.mediaPath(request.params.id, request.params.mediaId);
        if (!current) throw new ContentArchiveStoreError("ARCHIVE_MEDIA_NOT_FOUND", 404, "归档素材不存在");
        const lease = await store.beginVideoEdit(
          current.item.id,
          current.media.id,
          request.body.checksum,
          current.media.audioEdit?.revision ?? 0,
          "visual"
        );
        let staging: string | undefined;
        try {
          const signal = controller.signal;
          signal.throwIfAborted();
          await fs.mkdir(config.xhsArchiveStagingDir, { recursive: true });
          staging = await fs.mkdtemp(path.join(config.xhsArchiveStagingDir, "rotate-"));
          const previous = lease.media;
          // Repeated rotations render from one immutable source, avoiding cumulative encoding loss.
          const saved = previous.rotationEdit?.resultChecksum === previous.checksum ? previous.rotationEdit : undefined;
          const source = saved?.source ?? mediaFile(previous);
          if (path.basename(source.fileName) !== source.fileName || /[:\\]/.test(source.fileName))
            throw new VideoEditError("ARCHIVE_MEDIA_PATH_INVALID", "素材文件路径无效");
          const input = path.join(lease.directory, source.fileName);
          const actual = await inspect(input, source.mimeType);
          if (actual.checksum !== source.checksum || actual.size !== source.size)
            throw new VideoEditError("ARCHIVE_ROTATION_SOURCE_CHANGED", "素材文件已改变，请重新归档后再试", 409);
          const angle = (((saved?.angle ?? 0) + (request.body.direction === "right" ? 90 : 270)) % 360) as
            0 | 90 | 180 | 270;
          const video = ["video", "live-photo"].includes(previous.kind);
          const name = `rotated-${nanoid()}.${video ? "mp4" : "png"}`;
          const output = path.join(staging, name);
          const maxBytes = Math.min(config.xhsArchiveMaxStorageBytes, 2 * 1024 ** 3);
          let dimensions: { width: number; height: number; durationMs?: number };
          let runtime: MediaTools | undefined;
          if (video) {
            runtime = await tools();
            await probeMedia(runtime, input, signal);
            const rotate =
              angle === 90
                ? "transpose=clock,"
                : angle === 270
                  ? "transpose=cclock,"
                  : angle === 180
                    ? "hflip,vflip,"
                    : "";
            await runMediaProcess(
              runtime.ffmpeg,
              [
                "-v",
                "error",
                "-nostdin",
                "-y",
                "-protocol_whitelist",
                "file,pipe",
                "-format_whitelist",
                "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi",
                "-i",
                input,
                "-map",
                "0:v:0",
                "-map",
                "0:a?",
                "-vf",
                `${rotate}pad=ceil(iw/2)*2:ceil(ih/2)*2,setsar=1`,
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "18",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-map_metadata",
                "-1",
                "-metadata:s:v:0",
                "rotate=0",
                "-movflags",
                "+faststart",
                output
              ],
              signal,
              { output, maxBytes, timeoutMs: 30 * 60 * 1000 }
            );
            const info = await probeMedia(runtime, output, signal, true, true);
            dimensions = { width: info.width, height: info.height, durationMs: info.duration * 1000 };
          } else {
            const image = sharp(input, { limitInputPixels: 40_000_000 });
            if (((await image.metadata()).pages ?? 1) > 1)
              throw new VideoEditError("ARCHIVE_ROTATION_ANIMATED", "暂不支持动态图片旋转，请选择静态图片", 415);
            const info = await image.autoOrient().rotate(angle).png().toFile(output);
            dimensions = { width: info.width, height: info.height };
          }
          signal.throwIfAborted();
          const result = await inspect(output, video ? "video/mp4" : "image/png");
          if (result.size > maxBytes)
            throw new VideoEditError("ARCHIVE_ROTATION_TOO_LARGE", "旋转结果超出空间限制，原素材已保留", 413);
          const assets = new Map(archiveMediaAssets(previous, false).map((file) => [file.fileName, file]));
          // A baked result is the next editor's source; original source assets stay retained on disk.
          const next: ContentArchiveMedia = {
            ...previous,
            ...result,
            ...dimensions,
            rotationEdit: { source, assets: [...assets.values()], angle, resultChecksum: result.checksum }
          };
          delete next.audioEdit;
          const base = `/api/v1/tools/media-archive/items/${lease.item.id}/media/`;
          next.previewUrl = `${base}${next.id}?v=${next.checksum}`;
          next.downloadUrl = `${base}${next.id}?download=1&v=${next.checksum}`;
          const added = [name];
          let cover: ContentArchiveMedia | undefined;
          const primary = lease.item.media.find((entry) => ["video", "live-photo"].includes(entry.kind));
          if (runtime && primary?.id === previous.id) {
            const old = lease.item.media.find(
              (entry) => entry.id === lease.item.coverMediaId && entry.kind === "cover"
            );
            const coverName = `rotated-cover-${nanoid()}.png`;
            const coverPath = path.join(staging, coverName);
            await runMediaProcess(
              runtime.ffmpeg,
              [
                "-v",
                "error",
                "-nostdin",
                "-y",
                "-i",
                output,
                "-frames:v",
                "1",
                "-vf",
                "scale=1280:1280:force_original_aspect_ratio=decrease",
                coverPath
              ],
              signal,
              { output: coverPath, maxBytes: 20 * 1024 * 1024 }
            );
            const info = await sharp(coverPath).metadata();
            const file = await inspect(coverPath, "image/png");
            const id = old?.id ?? nanoid();
            cover = {
              id,
              kind: "cover",
              index: old?.index ?? lease.item.media.length,
              ...file,
              width: info.width,
              height: info.height,
              previewUrl: `${base}${id}?v=${file.checksum}`,
              downloadUrl: `${base}${id}?download=1&v=${file.checksum}`
            };
            if (old) next.rotationEdit!.assets.push(...archiveMediaAssets(old));
            added.push(coverName);
          }
          signal.throwIfAborted();
          return await store.saveMediaRotation(
            lease.item.id,
            lease.token,
            previous.checksum,
            next,
            staging,
            added,
            cover,
            signal
          );
        } finally {
          if (staging) await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
          lease.release();
        }
      })();
      pending.add(work);
      try {
        return ok(await work);
      } catch (error) {
        if (error instanceof ContentArchiveStoreError || error instanceof VideoEditError)
          return reply.code(error.statusCode).send(fail(error.code, error.message));
        if (controller.signal.aborted)
          return reply.code(409).send(fail("ARCHIVE_ROTATION_CANCELLED", "旋转已停止，原素材保留"));
        request.log.error({ err: error }, "archive media rotation failed");
        return reply.code(400).send(fail("ARCHIVE_ROTATION_FAILED", "旋转失败，请检查素材或媒体运行时；原素材保留"));
      } finally {
        controllers.delete(controller);
        pending.delete(work);
        request.raw.off("aborted", abort);
        reply.raw.off("close", abort);
      }
    }
  );
}
