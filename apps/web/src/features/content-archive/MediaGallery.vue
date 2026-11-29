<!-- 中文模块说明：小红书归档前端模块，负责列表、详情、媒体和原文交互 -->
<template>
  <div class="media-gallery" :class="{ 'is-compact': compact }" data-tour="archive-detail-gallery">
    <div v-if="media" class="media-stage">
      <n-image
        v-if="media.kind === 'image' || media.kind === 'cover'"
        class="media-image"
        :src="mediaUrl(media.previewUrl)"
        :alt="item.title"
        object-fit="contain"
      />
      <video
        v-else
        ref="videoElement"
        :key="thumbnailKey(media)"
        :src="mediaUrl(media.previewUrl)"
        crossorigin="anonymous"
        :poster="videoPoster(media)"
        controls
        playsinline
        preload="metadata"
        @play="onVideoPlay"
        @pause="onVideoPause"
        @loadeddata="onVideoFrameReady"
        @seeking="onVideoSeeking"
        @seeked="onVideoFrameReady"
      />
      <span v-if="isCapturedVideoFrame(media)" class="captured-frame-badge" role="img" aria-label="视频截帧图片">
        <Camera :size="15" aria-hidden="true" />
        <span>截帧</span>
      </span>
      <template v-if="visualMedia.length > 1">
        <button
          class="media-nav media-nav-prev"
          type="button"
          aria-label="上一张"
          :disabled="selected === 0 || !!rotationDirection"
          @click="changeMedia(-1)"
        >
          <ChevronLeft :size="24" />
        </button>
        <button
          class="media-nav media-nav-next"
          type="button"
          aria-label="下一张"
          :disabled="selected === visualMedia.length - 1 || !!rotationDirection"
          @click="changeMedia(1)"
        >
          <ChevronRight :size="24" />
        </button>
      </template>
    </div>
    <div v-else class="media-empty">没有可预览媒体</div>

    <template v-if="media">
      <div class="media-thumbs" data-tour="archive-detail-thumbnails">
        <button
          v-for="(entry, index) in visualMedia"
          :key="thumbnailKey(entry)"
          type="button"
          :aria-label="`预览媒体 ${index + 1}`"
          :class="{ active: selected === index }"
          :disabled="!!rotationDirection"
          @click="selected = index"
        >
          <img
            v-if="entry.kind === 'image' || entry.kind === 'cover'"
            :src="mediaUrl(entry.previewUrl)"
            :alt="`媒体 ${index + 1}`"
            loading="lazy"
          />
          <video
            v-else
            :src="mediaUrl(entry.previewUrl)"
            :poster="videoPoster(entry)"
            crossorigin="anonymous"
            muted
            playsinline
            :preload="selected === index ? 'metadata' : 'none'"
            @loadedmetadata="showFirstVideoFrame"
            @loadeddata="rememberVideoThumbnail(entry, $event)"
            @seeked="rememberVideoThumbnail(entry, $event)"
          />
          <span
            v-if="
              isVideoMedia(entry) &&
              selected !== index &&
              !videoThumbnails.has(thumbnailKey(entry)) &&
              !videoPoster(entry)
            "
            class="video-thumb-placeholder"
          >
            <Play :size="18" aria-hidden="true" />视频
          </span>
          <span
            v-if="isCapturedVideoFrame(entry)"
            class="captured-frame-thumb-badge"
            title="视频截帧"
            aria-label="视频截帧"
          >
            <Camera :size="11" aria-hidden="true" />
            <span>截帧</span>
          </span>
        </button>
      </div>
      <div class="media-actions" data-tour="archive-detail-media-actions">
        <div class="media-primary-actions">
          <div class="media-rotation-actions" role="group" aria-label="旋转当前素材">
            <n-tooltip>
              <template #trigger>
                <n-button
                  size="small"
                  class="media-rotate-button"
                  aria-label="向左旋转 90°并保存"
                  :disabled="savingFrame || deletingFrame || !!rotationDirection"
                  :loading="rotationDirection === 'left'"
                  @click="rotateCurrentMedia('left')"
                >
                  <template #icon><RotateCcw :size="16" aria-hidden="true" /></template>
                </n-button>
              </template>
              向左旋转 90°
            </n-tooltip>
            <n-tooltip>
              <template #trigger>
                <n-button
                  size="small"
                  class="media-rotate-button"
                  aria-label="向右旋转 90°并保存"
                  :disabled="savingFrame || deletingFrame || !!rotationDirection"
                  :loading="rotationDirection === 'right'"
                  @click="rotateCurrentMedia('right')"
                >
                  <template #icon><RotateCw :size="16" aria-hidden="true" /></template>
                </n-button>
              </template>
              向右旋转 90°
            </n-tooltip>
          </div>
          <div v-if="isVideoMedia(media)" class="frame-capture-actions">
            <n-button
              size="small"
              type="primary"
              :disabled="!canCaptureFrame"
              :loading="savingFrame"
              @click="saveCurrentFrame"
            >
              保存当前帧
            </n-button>
          </div>
        </div>
        <div class="media-secondary-actions">
          <n-button tag="a" :href="mediaUrl(media.downloadUrl)" size="small" secondary :disabled="!!rotationDirection">
            <template #icon><Download :size="15" /></template>下载当前媒体
          </n-button>
          <div v-if="isVideoMedia(media)" class="media-editor-actions" role="group" aria-label="视频编辑操作">
            <n-button size="small" :disabled="!!rotationDirection" @click="openCutEditor">视频编辑</n-button>
          </div>
          <n-button
            v-if="media.kind === 'image' && !media.frameSourceMediaId"
            size="small"
            :disabled="!!rotationDirection"
            @click="openSlideshow"
            >图集生成视频</n-button
          >
          <n-button
            v-if="isCapturedVideoFrame(media)"
            size="small"
            type="error"
            secondary
            :loading="deletingFrame"
            :disabled="deletingFrame || savingFrame || !!rotationDirection"
            @click="removeCurrentFrame"
          >
            <template #icon><Trash2 :size="15" /></template>删除截帧
          </n-button>
        </div>
      </div>
      <small v-if="isVideoMedia(media)" class="frame-feedback frame-capture-feedback" aria-live="polite">{{
        frameMessage || frameHint
      }}</small>
      <small v-else-if="frameMessage" class="frame-feedback" role="status">{{ frameMessage }}</small>
    </template>
    <section
      v-for="audio in soundtracks"
      :key="audio.id"
      class="archive-soundtrack"
      aria-label="原作品配乐"
      data-tour="archive-detail-soundtrack"
    >
      <div class="soundtrack-heading">
        <span class="soundtrack-icon"><Music2 :size="17" aria-hidden="true" /></span>
        <div class="soundtrack-title">
          <span>原作品配乐</span>
          <strong :title="audio.title || '原作品配乐'">{{ audio.title || "原作品配乐" }}</strong>
        </div>
        <n-button tag="a" :href="mediaUrl(audio.downloadUrl)" size="small" secondary aria-label="下载原配乐">
          <template #icon><Download :size="15" /></template>下载
        </n-button>
      </div>
      <div class="soundtrack-player">
        <span><Headphones :size="16" aria-hidden="true" />试听配乐</span>
        <audio
          ref="soundtrackPlayers"
          controls
          preload="metadata"
          :aria-label="`试听配乐 ${audio.title || '原作品配乐'}`"
          :src="mediaUrl(audio.previewUrl)"
          @play="onSoundtrackPlay(audio.id)"
        />
      </div>
    </section>
    <p v-for="warning in showWarnings ? item.warnings : []" :key="warning" class="frame-feedback" role="status">
      {{ warning }}
    </p>
    <ArchiveAudioEditor
      v-if="editorOpen && slideshowMediaId"
      v-model:show="editorOpen"
      :item="item"
      :media-id="slideshowMediaId"
      @saved="onAudioSaved"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onScopeDispose, ref, watch } from "vue";
import { NButton, NImage, NTooltip } from "naive-ui";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Headphones,
  Music2,
  Play,
  RotateCw,
  RotateCcw,
  Trash2
} from "lucide-vue-next";
import type { ContentArchiveItem } from "@toolbox/shared";
import { resolveBackendUrl } from "../../shared/config/runtime";
import { formatApiError, isApiErrorCancelled } from "../../shared/http/http";
import { useRequestScope } from "../../shared/composables/useRequestScope";
import { useConfirmDialog } from "../../shared/composables/useConfirmDialog";
import { contentArchiveApi } from "./content-api";

const props = withDefaults(
  defineProps<{
    item: ContentArchiveItem;
    compact?: boolean;
    showWarnings?: boolean;
  }>(),
  { compact: false, showWarnings: true }
);

const ArchiveAudioEditor = defineAsyncComponent(() => import("./ArchiveAudioEditor.vue"));
const editorOpen = ref(false);
const slideshowMediaId = ref("");
const visualMedia = computed(() => props.item.media.filter((media) => media.kind !== "audio"));
const soundtracks = computed(() => props.item.media.filter((media) => media.kind === "audio"));
function openSlideshow() {
  const index = visualMedia.value.findIndex((entry) => entry.kind === "image" && !entry.frameSourceMediaId);
  if (index >= 0) {
    pauseSoundtracks();
    videoElement.value?.pause();
    selected.value = index;
    slideshowMediaId.value = visualMedia.value[index].id;
    editorOpen.value = true;
  }
}
function onAudioSaved(updated: ContentArchiveItem) {
  editorOpen.value = false;
  const generated = updated.media
    .filter((media) => media.kind !== "audio")
    .findIndex((entry) => entry.derivedFromImages && !props.item.media.some((existing) => existing.id === entry.id));
  if (generated >= 0) selected.value = generated;
  emit("mediaUpdated", updated);
}
function openCutEditor() {
  if (!media.value) return;
  pauseSoundtracks();
  videoElement.value?.pause();
  emit("editCut", media.value.id);
}
const selected = ref(0);
const requestScope = useRequestScope();
const confirm = useConfirmDialog();
let itemGeneration = 0;
const media = computed(() => visualMedia.value[selected.value] ?? visualMedia.value[0]);
const videoElement = ref<HTMLVideoElement>();
const soundtrackPlayers = ref<HTMLAudioElement[]>([]);
function pauseSoundtracks(exceptId?: string) {
  soundtrackPlayers.value.forEach((player, index) => {
    if (soundtracks.value[index]?.id !== exceptId) player.pause();
  });
}
function onSoundtrackPlay(id: string) {
  videoElement.value?.pause();
  pauseSoundtracks(id);
}
onScopeDispose(() => pauseSoundtracks());
const videoPaused = ref(true);
const videoFrameReady = ref(false);
const savingFrame = ref(false);
const deletingFrame = ref(false);
const rotationDirection = ref<"left" | "right">();
const frameMessage = ref("");
// 只缓存已经解码的微缩画面；切换为 preload=none 后也能显示，不预加载整组视频。
const videoThumbnails = ref(new Map<string, string | undefined>());
const canCaptureFrame = computed(
  () =>
    isVideoMedia(media.value) &&
    videoPaused.value &&
    videoFrameReady.value &&
    !savingFrame.value &&
    !deletingFrame.value &&
    !rotationDirection.value &&
    Boolean(videoElement.value?.videoWidth && videoElement.value.videoHeight)
);
const frameHint = computed(() => {
  if (!videoPaused.value) return "请先暂停视频，再保存当前画面";
  return videoFrameReady.value ? "暂停到目标画面后保存 PNG" : "等待视频画面加载后即可保存";
});
const emit = defineEmits<{
  frameSaved: [item: ContentArchiveItem];
  mediaUpdated: [item: ContentArchiveItem];
  editWatermark: [mediaId: string];
  editAudio: [mediaId: string];
  editCut: [mediaId: string];
}>();

watch(
  () => props.item.id,
  () => {
    itemGeneration++;
    pauseSoundtracks();
    selected.value = 0;
    frameMessage.value = "";
  },
  { flush: "sync" }
);

watch(
  () => (media.value ? thumbnailKey(media.value) : undefined),
  () => {
    videoPaused.value = true;
    videoFrameReady.value = false;
    frameMessage.value = "";
  }
);

watch(
  () => props.item.media.map(thumbnailKey),
  (keys) => {
    const current = new Set(keys);
    for (const key of videoThumbnails.value.keys()) {
      if (!current.has(key)) videoThumbnails.value.delete(key);
    }
  }
);

async function rotateCurrentMedia(direction: "left" | "right") {
  const source = media.value;
  if (!source || rotationDirection.value || savingFrame.value || deletingFrame.value) return;
  const generation = itemGeneration,
    itemId = props.item.id;
  const current = () => itemGeneration === generation && props.item.id === itemId && !requestScope.aborted;
  rotationDirection.value = direction;
  try {
    videoElement.value?.pause();
    pauseSoundtracks();
    const accepted = await confirm(
      `将当前素材${direction === "left" ? "向左" : "向右"}旋转 90°并保存到归档？预览、下载与封面将同步更新。` +
        (source.audioEdit ? " 已有剪辑、水印和配乐会作为完整成品旋转；后续编辑以旋转后的成品为起点。" : ""),
      { title: "旋转归档素材", positiveText: "旋转并保存" }
    );
    if (!accepted || !current() || media.value?.checksum !== source.checksum) return;
    frameMessage.value = "正在旋转并保存，请稍候…";
    const updated = await contentArchiveApi.rotateMedia(
      itemId,
      source.id,
      { direction, checksum: source.checksum },
      requestScope.signal
    );
    if (!current()) return;
    emit("mediaUpdated", updated);
    await nextTick();
    if (current()) frameMessage.value = "旋转已保存，封面与下载素材已同步更新";
  } catch (error) {
    if (current() && !isApiErrorCancelled(error)) frameMessage.value = formatApiError(error, "旋转归档素材失败");
  } finally {
    rotationDirection.value = undefined;
  }
}
function mediaUrl(url: string) {
  return resolveBackendUrl(url);
}

function thumbnailKey(entry: ContentArchiveItem["media"][number]) {
  return JSON.stringify([props.item.id, entry.id, entry.checksum, entry.previewUrl]);
}
function videoPoster(entry: ContentArchiveItem["media"][number]) {
  const decoded = videoThumbnails.value.get(thumbnailKey(entry));
  if (decoded) return decoded;
  // Generated slideshows start with their first source image. Reuse it immediately without fetching every video.
  const first = entry.derivedFromImages?.[0];
  const image =
    first &&
    props.item.media.find(
      (candidate) =>
        candidate.id === first.id &&
        candidate.checksum === first.checksum &&
        candidate.kind === "image" &&
        !candidate.frameSourceMediaId
    );
  if (image) return mediaUrl(image.previewUrl);
  if (entry.derivedFromImages || props.item.type !== "video" || entry.kind !== "video") return undefined;
  const primaryVideo = props.item.media.find((candidate) => candidate.kind === "video" && !candidate.derivedFromImages);
  if (entry.id !== primaryVideo?.id) return undefined;
  // 单条视频的归档封面可直接作为 poster，切到封面时也无需重新加载视频缩略图。
  const cover =
    props.item.media.find(
      (candidate) =>
        candidate.id === props.item.coverMediaId &&
        (candidate.kind === "image" || candidate.kind === "cover") &&
        !candidate.frameSourceMediaId
    ) ?? props.item.media.find((candidate) => candidate.kind === "cover");
  return cover ? mediaUrl(cover.previewUrl) : undefined;
}

function rememberVideoThumbnail(entry: ContentArchiveItem["media"][number], event: Event) {
  const video = event.currentTarget as HTMLVideoElement;
  const key = thumbnailKey(entry);
  if (
    video.readyState < 2 ||
    (video !== videoElement.value && !video.closest(".media-thumbs")) ||
    video.seeking ||
    !video.videoWidth ||
    !video.videoHeight ||
    video.getAttribute("src") !== mediaUrl(entry.previewUrl) ||
    !props.item.media.some((current) => thumbnailKey(current) === key)
  )
    return;

  let poster = videoThumbnails.value.get(key);
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 160 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext("2d");
    if (context) {
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const image = canvas.toDataURL("image/jpeg", 0.75);
      if (image.startsWith("data:image/jpeg")) poster = image;
    }
  } catch {
    // 无法导出缩略图时仍保留视频已解码的画面，不覆盖占位，也不影响原有 PNG 截帧功能。
  }
  if (poster || video.closest(".media-thumbs")) videoThumbnails.value.set(key, poster);
}

function showFirstVideoFrame(event: Event) {
  // 实况图集可能包含数十个视频；只预加载所选缩略图，避免首屏并发 Range 请求触发限流。
  const video = event.currentTarget as HTMLVideoElement;
  if (video.currentTime > 0) return;
  const target = Number.isFinite(video.duration) && video.duration > 0 ? Math.min(0.1, video.duration / 2) : 0.1;
  video.currentTime = target;
}

function isVideoMedia(
  value: ContentArchiveItem["media"][number] | undefined
): value is ContentArchiveItem["media"][number] {
  return value?.kind === "video" || value?.kind === "live-photo";
}

function isCapturedVideoFrame(value: ContentArchiveItem["media"][number] | undefined) {
  return value?.frameSourceMediaId !== undefined && value.frameTimestampMs !== undefined;
}

function onVideoPlay() {
  pauseSoundtracks();
  videoPaused.value = false;
}

function onVideoSeeking() {
  videoFrameReady.value = false;
}

function onVideoPause() {
  videoPaused.value = true;
  const video = videoElement.value;
  videoFrameReady.value = Boolean(video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0);
}

function onVideoFrameReady(event: Event) {
  const video = event.currentTarget as HTMLVideoElement;
  if (video !== videoElement.value) return;
  videoFrameReady.value = Boolean(video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0);
  if (videoFrameReady.value && media.value && !videoThumbnails.value.has(thumbnailKey(media.value)))
    rememberVideoThumbnail(media.value, event);
}

async function removeCurrentFrame() {
  const frame = media.value;
  if (!frame || !isCapturedVideoFrame(frame) || deletingFrame.value || savingFrame.value) return;
  const itemId = props.item.id;
  const generation = itemGeneration;
  const current = () => !requestScope.aborted && itemGeneration === generation && props.item.id === itemId;
  deletingFrame.value = true;
  frameMessage.value = "";
  try {
    const accepted = await confirm("将永久删除当前截帧图片，原视频、其他媒体和截帧均保留。此操作无法撤销。", {
      title: "删除截帧",
      positiveText: "确认删除"
    });
    if (!accepted || !current() || media.value?.id !== frame.id || media.value.checksum !== frame.checksum) return;
    const updated = await contentArchiveApi.removeFrame(itemId, frame.id, requestScope.signal);
    if (!current()) return;
    const visuals = updated.media.filter((entry) => entry.kind !== "audio");
    const retained = visuals.findIndex((entry) => entry.id === media.value?.id);
    selected.value =
      retained >= 0
        ? retained
        : Math.max(
            0,
            visuals.findIndex((entry) => entry.id === frame.frameSourceMediaId)
          );
    emit("mediaUpdated", updated);
    frameMessage.value = "截帧已删除";
  } catch (error) {
    if (current() && !isApiErrorCancelled(error)) frameMessage.value = formatApiError(error, "删除视频截帧失败");
  } finally {
    deletingFrame.value = false;
  }
}

async function saveCurrentFrame() {
  const video = videoElement.value;
  const sourceMedia = media.value;
  const itemId = props.item.id;
  if (!video || !isVideoMedia(sourceMedia) || !video.paused || !videoFrameReady.value || !video.videoWidth) return;

  savingFrame.value = true;
  frameMessage.value = "正在保存截帧…";
  const timestampMs = Math.max(0, Math.round(video.currentTime * 1000));
  let uploadStarted = false;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("浏览器无法读取视频画面");
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("无法生成 PNG 截帧"))), "image/png");
    });
    const form = new FormData();
    form.append("sourceMediaId", sourceMedia.id);
    form.append("timestampMs", String(timestampMs));
    form.append("file", png, "video-frame.png");
    // 画布导出期间可能切换归档/媒体；不把旧画面上传到新的笔记。
    if (
      requestScope.aborted ||
      props.item.id !== itemId ||
      media.value?.id !== sourceMedia.id ||
      media.value?.checksum !== sourceMedia.checksum
    )
      return;
    uploadStarted = true;
    const updated = await contentArchiveApi.addFrame(itemId, form, requestScope.signal);
    if (requestScope.aborted || props.item.id !== itemId) return;
    emit("frameSaved", updated);
    frameMessage.value = `已保存 ${formatTimestamp(timestampMs)} 的 PNG 截帧`;
  } catch (error) {
    if (requestScope.aborted || isApiErrorCancelled(error) || props.item.id !== itemId) return;
    frameMessage.value =
      !uploadStarted && error instanceof Error ? error.message : formatApiError(error, "保存视频截帧失败");
  } finally {
    savingFrame.value = false;
  }
}

function formatTimestamp(timestampMs: number) {
  const hours = Math.floor(timestampMs / 3_600_000);
  const minutes = Math.floor((timestampMs % 3_600_000) / 60_000);
  const seconds = Math.floor((timestampMs % 60_000) / 1_000);
  const milliseconds = timestampMs % 1_000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(milliseconds).padStart(3, "0")}`;
}

function changeMedia(direction: -1 | 1) {
  const count = visualMedia.value.length;
  if (count < 2) return;
  selected.value = Math.max(0, Math.min(count - 1, selected.value + direction));
}
</script>

<style scoped>
.media-gallery {
  display: grid;
  min-width: 0;
  justify-items: center;
  gap: 10px;
  margin-bottom: 18px;
}
.archive-soundtrack {
  display: grid;
  gap: 12px;
  width: min(100%, 520px);
  min-width: 0;
  padding: 14px;
  box-sizing: border-box;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  background: var(--color-surface-subtle);
}
.is-compact .archive-soundtrack {
  width: min(100%, 480px);
}
.soundtrack-heading {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.soundtrack-icon {
  display: grid;
  flex: 0 0 36px;
  height: 36px;
  place-items: center;
  color: var(--color-primary-600);
  border-radius: 9px;
  background: var(--color-primary-100, #f0edff);
}
.soundtrack-title {
  display: grid;
  flex: 1;
  min-width: 0;
  gap: 2px;
}
.soundtrack-title span {
  color: var(--color-text-secondary);
  font-size: 12px;
}
.soundtrack-title strong {
  overflow: hidden;
  color: var(--color-text);
  font-size: 14px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.soundtrack-player {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  padding: 6px 12px;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  background: var(--color-surface);
}
.soundtrack-player > span {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 6px;
  color: var(--color-primary-700);
  font-size: 12px;
  font-weight: 500;
}
.soundtrack-player audio {
  display: block;
  flex: 1;
  min-width: 0;
  width: 100%;
  height: 42px;
  border-radius: 10px;
  background: var(--color-surface-subtle);
  accent-color: var(--color-primary-600);
  color-scheme: light;
}
.soundtrack-player audio::-webkit-media-controls-panel {
  background: var(--color-surface-subtle);
}
.soundtrack-player audio::-webkit-media-controls-play-button {
  border-radius: 50%;
  background-color: var(--color-primary-100);
}
.soundtrack-player audio::-webkit-media-controls-current-time-display,
.soundtrack-player audio::-webkit-media-controls-time-remaining-display {
  color: var(--color-text-secondary);
  text-shadow: none;
}
.media-stage {
  --media-padding: 12px;
  position: relative;
  display: flex;
  width: min(100%, 520px);
  height: auto;
  aspect-ratio: 3 / 4;
  min-width: 0;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  box-sizing: border-box;
  padding: var(--media-padding);
  border-radius: 14px;
  background: #101318;
}
.media-nav {
  position: absolute;
  z-index: 2;
  top: 50%;
  display: grid;
  width: 42px;
  height: 42px;
  place-items: center;
  padding: 0;
  color: var(--color-text);
  border: 0;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.9);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.22);
  cursor: pointer;
  transform: translateY(-50%);
  transition:
    background 0.18s ease,
    transform 0.18s ease;
}
.media-nav:hover {
  background: var(--color-surface);
  transform: translateY(-50%) scale(1.06);
}
.media-nav:disabled {
  opacity: 0.32;
  cursor: not-allowed;
}
.media-nav:disabled:hover {
  background: rgba(255, 255, 255, 0.9);
  transform: translateY(-50%);
}
.media-nav:focus-visible {
  outline: 3px solid rgba(37, 99, 235, 0.45);
  outline-offset: 2px;
}
.media-nav-prev {
  left: 14px;
}
.media-nav-next {
  right: 14px;
}
.media-image {
  display: flex;
  width: 100%;
  height: 100%;
  min-width: 0;
  align-items: center;
  justify-content: center;
}
.media-image :deep(img) {
  display: block;
  width: auto !important;
  height: auto !important;
  max-width: 100% !important;
  max-height: 100% !important;
  object-fit: contain;
}
.media-stage > video {
  position: absolute;
  inset: var(--media-padding);
  display: block;
  width: calc(100% - 2 * var(--media-padding)) !important;
  height: calc(100% - 2 * var(--media-padding)) !important;
  object-fit: contain;
}
.is-compact .media-stage {
  --media-padding: 8px;
  width: min(100%, 480px);
  height: auto;
  padding: var(--media-padding);
}
.media-thumbs {
  display: flex;
  width: min(100%, 520px);
  min-width: 0;
  gap: 8px;
  overflow-x: auto;
  padding-bottom: 4px;
}
.media-thumbs button {
  position: relative;
  flex: 0 0 60px;
  height: 80px;
  overflow: hidden;
  padding: 0;
  border: 2px solid transparent;
  border-radius: 9px;
  background: #eef2f7;
  cursor: pointer;
}
.is-compact .media-thumbs button {
  flex-basis: 54px;
  height: 72px;
}
.is-compact .media-thumbs,
.is-compact .media-actions {
  width: min(100%, 480px);
}
.media-thumbs button.active {
  border-color: var(--color-primary-600);
}
.media-thumbs img,
.media-thumbs video {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.media-thumbs video {
  display: block;
  pointer-events: none;
}
.video-thumb-placeholder {
  position: absolute;
  inset: 0;
  gap: 4px;
  color: var(--color-text-secondary);
  background: #eef2f7;
}
.captured-frame-badge,
.captured-frame-thumb-badge {
  position: absolute;
  z-index: 3;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--color-surface);
  background: #e85d04;
  box-shadow: 0 2px 8px rgb(0 0 0 / 32%);
  pointer-events: none;
}
.captured-frame-badge {
  top: 20px;
  right: 20px;
  gap: 5px;
  padding: 6px 10px;
  border: 1px solid rgb(255 255 255 / 32%);
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.02em;
}
.captured-frame-thumb-badge {
  top: 4px;
  right: 4px;
  gap: 2px;
  padding: 3px 4px;
  border-radius: 999px;
  font-size: 9px;
  font-weight: 700;
  line-height: 1;
}
.media-thumbs .captured-frame-thumb-badge {
  height: auto;
  flex-direction: row;
  font-size: 9px;
}
.media-thumbs span {
  display: flex;
  height: 100%;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  font-size: 11px;
}
.media-actions {
  display: flex;
  width: min(100%, 520px);
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.media-actions :deep(.n-button) {
  height: 32px;
  padding: 0 10px;
}
.media-primary-actions,
.media-secondary-actions {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  max-width: 100%;
  flex-wrap: wrap;
  gap: 8px;
}
.media-secondary-actions {
  justify-content: flex-end;
  margin-left: auto;
}
.media-actions :deep(.media-rotate-button) {
  width: 32px;
  min-width: 32px;
  padding: 0;
}
.media-editor-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.frame-capture-feedback {
  margin: 0;
  font-size: 12px;
  line-height: 18px;
}
.frame-feedback {
  width: min(100%, 520px);
  color: var(--color-text-secondary);
}
.is-compact .frame-feedback {
  width: min(100%, 480px);
}
.media-rotation-actions {
  display: flex;
  flex-shrink: 0;
  gap: 8px;
}
.frame-capture-actions {
  display: flex;
  flex-shrink: 0;
}
.media-empty {
  display: grid;
  min-height: 160px;
  place-items: center;
  color: var(--color-text-secondary);
  border-radius: 14px;
  background: #f3f5f8;
}

@media (max-width: 640px) {
  .media-stage {
    --media-padding: 8px;
    width: min(100%, 420px);
    height: auto;
    padding: var(--media-padding);
  }
  .is-compact .media-stage {
    width: min(100%, 400px);
    height: auto;
  }
  .media-thumbs,
  .media-actions,
  .archive-soundtrack {
    width: min(100%, 420px);
  }
  .is-compact .media-thumbs,
  .is-compact .media-actions,
  .is-compact .archive-soundtrack {
    width: min(100%, 400px);
  }
  .media-nav {
    width: 36px;
    height: 36px;
  }
  .media-nav-prev {
    left: 8px;
  }
  .media-nav-next {
    right: 8px;
  }
}
@media (max-width: 360px) {
  .soundtrack-player {
    gap: 6px;
    padding: 6px;
  }
  .soundtrack-player > span {
    font-size: 0;
  }
}
@media (max-width: 420px) {
  .media-secondary-actions {
    flex-basis: 100%;
    margin-left: 0;
    justify-content: flex-start;
  }
}
@media (max-width: 600px), (pointer: coarse) {
  .media-actions :deep(.n-button) {
    height: 44px;
  }
  .media-actions :deep(.media-rotate-button) {
    width: 44px;
    min-width: 44px;
  }
}
</style>
