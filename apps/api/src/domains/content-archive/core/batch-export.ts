import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { nanoid } from "nanoid";
import { Type } from "@sinclair/typebox";
import { ZipArchive, type ZipEntryData } from "archiver";
import type { FastifyInstance } from "fastify";
import {
  ArchiveBatchDownloadInputSchema,
  ArchiveBatchDownloadReadySchema,
  ArchiveBatchDownloadPreviewSchema,
  ApiFailureSchema,
  apiSuccessSchema,
  fail,
  ok,
  type ArchiveBatchDownloadInput,
  type ArchiveBatchDownloadPreview,
  type ContentArchiveItem
} from "@toolbox/shared";
import { REQUEST_QUOTAS } from "../../../security/request-quotas";
import { ContentArchiveStore } from "./store";
import { archiveExportDocuments, archiveMediaExportNames, archiveZipName } from "./export";

class BatchExportError extends Error {
  constructor(
    readonly code: string,
    readonly statusCode: number,
    message: string
  ) {
    super(message);
  }
}

type Ready = {
  files: Array<{ file: string; name: string }>;
  documents: Array<{ name: string; text: string }>;
  expires: number;
  release: () => void;
};

function downloadPlan(items: ContentArchiveItem[]) {
  const entries: ArchiveBatchDownloadPreview["entries"] = [];
  const documents: Ready["documents"] = [];
  for (const [index, item] of items.entries()) {
    const directory = `${String(index + 1).padStart(3, "0")}-${archiveZipName(item).replace(/\.zip$/i, "")}`;
    const names = archiveMediaExportNames(item.media);
    const cover =
      item.media.find(
        (media) =>
          media.id === item.coverMediaId && ["image", "cover"].includes(media.kind) && !media.frameSourceMediaId
      ) ?? item.media.find((media) => media.kind === "cover");
    const primaryVideo = item.media.find(
      (media) => ["video", "live-photo"].includes(media.kind) && !media.derivedFromImages
    );
    for (const [mediaIndex, media] of item.media.entries()) {
      const video = ["video", "live-photo"].includes(media.kind);
      const sourceImage = media.derivedFromImages?.[0];
      const poster = sourceImage
        ? item.media.find(
            (image) => image.id === sourceImage.id && image.checksum === sourceImage.checksum && image.kind === "image"
          )
        : media.id === primaryVideo?.id
          ? cover
          : undefined;
      entries.push({
        id: `${item.id}:${media.id}`,
        itemId: item.id,
        title: item.title,
        path: `${directory}/${names[mediaIndex]}`,
        mediaId: media.id,
        size: media.size,
        kind: video ? "video" : media.kind === "cover" ? "cover" : media.kind === "audio" ? "audio" : "image",
        ...(video ? { videoPath: `视频/${directory}-${names[mediaIndex]}`, previewUrl: media.previewUrl } : {}),
        ...(video
          ? poster
            ? { thumbnailUrl: poster.previewUrl }
            : {}
          : media.kind === "audio"
            ? {}
            : { thumbnailUrl: media.previewUrl })
      });
    }
    for (const [index, document] of archiveExportDocuments(item).entries()) {
      const name = `${directory}/${document.name}`;
      entries.push({
        id: `${item.id}:document:${index}`,
        itemId: item.id,
        title: item.title,
        path: name,
        kind: "document",
        size: Buffer.byteLength(document.text, "utf8")
      });
      documents.push({ ...document, name });
    }
  }
  return {
    entries,
    documents,
    archiveCount: items.length,
    snapshot: createHash("sha256").update(JSON.stringify(items)).digest("hex")
  };
}

/** Short-lived, in-memory export snapshots let the browser stream a single ZIP to disk. */
export function registerArchiveBatchExport(app: FastifyInstance, store: ContentArchiveStore) {
  const prefix = "/api/v1/tools/media-archive/batch-downloads";
  const tickets = new Map<string, Ready>();
  const streams = new Set<ZipArchive>();
  let closing = false;
  const expire = () => {
    for (const [id, ticket] of tickets)
      if (ticket.expires <= Date.now()) {
        tickets.delete(id);
        ticket.release();
      }
  };
  const timer = setInterval(expire, 15_000);
  timer.unref();
  app.addHook("onClose", async () => {
    closing = true;
    clearInterval(timer);
    for (const ticket of tickets.values()) ticket.release();
    tickets.clear();
    for (const stream of streams) stream.destroy();
    streams.clear();
  });
  const loadItems = async (ids: string[]) => {
    const items: ContentArchiveItem[] = [];
    for (const id of ids) {
      const item = await store.get(id);
      if (!item) throw new BatchExportError("ARCHIVE_NOT_FOUND", 404, "所选归档已不存在，请刷新列表重新选择");
      items.push(item);
    }
    return items;
  };
  app.post<{ Body: ArchiveBatchDownloadInput }>(
    `${prefix}/preview`,
    {
      config: REQUEST_QUOTAS.batchDownload,
      schema: {
        body: ArchiveBatchDownloadInputSchema,
        response: {
          200: apiSuccessSchema(ArchiveBatchDownloadPreviewSchema),
          400: ApiFailureSchema,
          404: ApiFailureSchema,
          429: ApiFailureSchema
        }
      }
    },
    async (request, reply) => {
      try {
        const { documents: _, ...preview } = downloadPlan(await loadItems(request.body.itemIds));
        reply.header("cache-control", "no-store");
        return ok(preview);
      } catch (error) {
        if (error instanceof BatchExportError)
          return reply.code(error.statusCode).send(fail(error.code, error.message));
        throw error;
      }
    }
  );
  app.post<{ Body: ArchiveBatchDownloadInput }>(
    prefix,
    {
      config: REQUEST_QUOTAS.batchDownload,
      schema: {
        body: ArchiveBatchDownloadInputSchema,
        response: {
          200: apiSuccessSchema(ArchiveBatchDownloadReadySchema),
          400: ApiFailureSchema,
          404: ApiFailureSchema,
          409: ApiFailureSchema,
          429: ApiFailureSchema,
          503: ApiFailureSchema
        }
      }
    },
    async (request, reply) => {
      expire();
      const releases: Array<() => void> = [];
      const release = () => {
        for (const end of releases.splice(0)) end();
      };
      let retained = false;
      try {
        if (closing) throw new BatchExportError("ARCHIVE_EXPORT_STOPPED", 503, "服务正在退出");
        if (tickets.size >= 4) throw new BatchExportError("ARCHIVE_EXPORT_BUSY", 429, "待下载批次较多，请稍后重试");
        const files: Ready["files"] = [],
          documents: Ready["documents"] = [];
        const items = await loadItems(request.body.itemIds);
        const plan = downloadPlan(items);
        if (request.body.snapshot && request.body.snapshot !== plan.snapshot)
          throw new BatchExportError("ARCHIVE_EXPORT_CHANGED", 409, "归档内容已变化，请刷新下载预览后重试");
        const entries = request.body.onlyVideos ? plan.entries.filter((entry) => entry.kind === "video") : plan.entries;
        if (!entries.length) throw new BatchExportError("ARCHIVE_EXPORT_EMPTY", 400, "所选归档中没有可下载的视频");
        const selectedMedia = new Map(
          entries.filter((entry) => entry.mediaId).map((entry) => [`${entry.itemId}:${entry.mediaId}`, entry])
        );
        for (const item of items) {
          const id = item.id;
          if (closing || reply.raw.destroyed)
            throw new BatchExportError("ARCHIVE_EXPORT_STOPPED", 409, "下载准备已停止");
          for (const media of item.media) {
            const entry = selectedMedia.get(`${item.id}:${media.id}`);
            if (!entry) continue;
            const value = await store.mediaPath(id, media.id);
            if (!value || value.media.checksum !== media.checksum)
              throw new BatchExportError("ARCHIVE_EXPORT_CHANGED", 409, "所选素材正在更新，请稍后重新下载");
            releases.push(store.pinMedia(value.filePath));
            const stat = await fs.stat(value.filePath).catch(() => undefined);
            if (!stat?.isFile() || stat.size !== media.size)
              throw new BatchExportError(
                "ARCHIVE_EXPORT_MEDIA_MISSING",
                409,
                "所选归档的媒体缺失或大小不符，无法导出完整批次"
              );
            files.push({ file: value.filePath, name: request.body.onlyVideos ? entry.videoPath! : entry.path });
          }
        }
        if (!request.body.onlyVideos) documents.push(...plan.documents);
        if (closing || reply.raw.destroyed) throw new BatchExportError("ARCHIVE_EXPORT_STOPPED", 409, "下载准备已停止");
        if (tickets.size >= 4) throw new BatchExportError("ARCHIVE_EXPORT_BUSY", 429, "待下载批次较多，请稍后重试");
        const id = nanoid();
        tickets.set(id, { files, documents, release, expires: Date.now() + 60_000 });
        retained = true;
        reply.header("cache-control", "no-store");
        return ok({ downloadUrl: `${prefix}/${id}/download.zip`, count: request.body.itemIds.length });
      } catch (error) {
        if (error instanceof BatchExportError)
          return reply.code(error.statusCode).send(fail(error.code, error.message));
        throw error;
      } finally {
        if (!retained) release();
      }
    }
  );
  app.get<{ Params: { ticket: string } }>(
    `${prefix}/:ticket/download.zip`,
    {
      config: REQUEST_QUOTAS.batchDownload,
      schema: {
        params: Type.Object({ ticket: Type.String({ pattern: "^[A-Za-z0-9_-]{21}$" }) }),
        response: { 404: ApiFailureSchema, 429: ApiFailureSchema }
      }
    },
    async (request, reply) => {
      expire();
      const ticket = tickets.get(request.params.ticket);
      if (!ticket) return reply.code(404).send(fail("ARCHIVE_EXPORT_EXPIRED", "下载请求已过期，请重新点击下载所选"));
      tickets.delete(request.params.ticket);
      const archive = new ZipArchive({ zlib: { level: 6 } });
      streams.add(archive);
      const release = () => {
        streams.delete(archive);
        ticket.release();
      };
      archive.once("close", release);
      archive.once("error", release);
      archive.on("warning", () => archive.destroy(new Error("ARCHIVE_EXPORT_READ_FAILED")));
      reply.raw.once("close", () => {
        archive.destroy();
        release();
      });
      for (const document of ticket.documents) archive.append(document.text, { name: document.name });
      // Existing media is already compressed; store it without expensive recompression.
      for (const file of ticket.files) {
        const entry: ZipEntryData = { name: file.name, store: true };
        archive.file(file.file, entry);
      }
      reply
        .header("content-type", "application/zip")
        .header("cache-control", "no-store")
        .header("content-disposition", `attachment; filename="archives-${Date.now()}.zip"`);
      void archive.finalize().catch(() => archive.destroy(new Error("ARCHIVE_EXPORT_FAILED")));
      return reply.send(archive);
    }
  );
}
