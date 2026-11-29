<template>
  <n-modal
    :show="show"
    preset="card"
    class="archive-download-dialog ui-v2"
    style="
      width: min(1320px, calc(100vw - 32px));
      height: min(820px, calc(100dvh - var(--shell-overlay-top, 0px) - 32px));
    "
    content-class="archive-download-content"
    aria-labelledby="archive-download-title"
    :mask-closable="!preparing"
    @update:show="show = $event"
  >
    <template #header>
      <div class="download-heading">
        <h2 id="archive-download-title">下载所选素材</h2>
        <p>确认下载内容后生成一个 ZIP，原归档和列表勾选保持不变。</p>
      </div>
    </template>
    <div class="download-options">
      <n-checkbox v-model:checked="onlyVideos" :disabled="loading || preparing">仅下载视频</n-checkbox>
      <p>
        {{
          onlyVideos
            ? "排除封面、图片、配乐及文案；所有视频统一放入“视频”文件夹。"
            : "下载全部素材及文案，每条归档保存在独立文件夹中。"
        }}
      </p>
    </div>
    <div class="download-summary" role="status">
      <span
        >已选 <strong>{{ preview?.archiveCount ?? itemIds.length }}</strong> 条归档</span
      >
      <span
        >将下载 <strong>{{ entries.length }}</strong> 个文件 · {{ formatBytes(totalBytes) }}</span
      >
      <span v-if="onlyVideos && preview">已排除 {{ preview.entries.length - entries.length }} 个非视频文件</span>
      <n-button size="small" quaternary :disabled="loading || preparing" @click="load">刷新预览</n-button>
    </div>
    <n-alert v-if="error" class="download-error" type="error" :bordered="false">{{ error }}</n-alert>
    <div class="download-preview" tabindex="0" role="region" aria-label="待下载素材卡片" :aria-busy="loading">
      <div v-if="loading" class="download-state">
        <n-spin size="small" />
        <p>正在读取所选归档素材…</p>
      </div>
      <n-empty
        v-else-if="!entries.length"
        class="download-state"
        :description="
          error
            ? '下载预览暂不可用，请刷新后重试'
            : onlyVideos
              ? '所选归档中没有视频，取消勾选可查看其他素材'
              : '没有可下载的素材'
        "
      />
      <div v-else class="download-grid">
        <article v-for="entry in visibleEntries" :key="entry.id" class="download-card">
          <div class="download-card-cover">
            <ArchiveDownloadThumbnail
              :image-url="entry.thumbnailUrl ? resolveBackendUrl(entry.thumbnailUrl) : undefined"
              :video-url="entry.previewUrl ? resolveBackendUrl(entry.previewUrl) : undefined"
              :label="entry.title"
              :kind="entry.kind"
            />
            <span class="download-kind">{{ labels[entry.kind] }}</span>
            <span v-if="entry.kind === 'video'" class="download-video-mark"
              ><Play :size="20" aria-hidden="true"
            /></span>
          </div>
          <div class="download-card-info">
            <h3 :title="filePath(entry)">{{ filePath(entry).split("/").pop() }}</h3>
            <p :title="entry.title">{{ entry.title }}</p>
            <span>{{ formatBytes(entry.size) }}</span>
          </div>
        </article>
      </div>
    </div>
    <template #action>
      <div class="download-footer">
        <n-pagination
          v-if="entries.length > pageSize"
          v-model:page="page"
          :page-size="pageSize"
          :item-count="entries.length"
          :page-slot="5"
          aria-label="下载预览分页"
        >
          <template #prefix>共 {{ entries.length }} 个文件</template>
        </n-pagination>
        <div class="download-footer-actions">
          <n-button @click="show = false">{{ preparing ? "取消准备" : "取消" }}</n-button>
          <n-button
            type="primary"
            :loading="preparing"
            :disabled="loading || preparing || !!error || !entries.length"
            @click="download"
            ><template #icon><Download :size="16" aria-hidden="true" /></template> 下载 {{ entries.length }} 个文件
          </n-button>
        </div>
      </div>
    </template>
  </n-modal>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { NAlert, NButton, NCheckbox, NEmpty, NModal, NPagination, NSpin, useMessage } from "naive-ui";
import { Download, Play } from "lucide-vue-next";
import ArchiveDownloadThumbnail from "./ArchiveDownloadThumbnail.vue";
import type { ArchiveBatchDownloadPreview } from "@toolbox/shared/archive";
import { contentArchiveApi } from "./content-api";
import { resolveBackendUrl } from "../../shared/config/runtime";
import { formatBytesThroughGb as formatBytes } from "../../shared/utils/format-bytes";
import { useRequestScope } from "../../shared/composables/useRequestScope";
import { formatApiError, isApiErrorCancelled } from "../../shared/http/http";

const props = defineProps<{ itemIds: string[] }>();
const show = defineModel<boolean>("show", { required: true });
const scope = useRequestScope(),
  message = useMessage();
const preview = ref<ArchiveBatchDownloadPreview>();
const loading = ref(false),
  preparing = ref(false),
  onlyVideos = ref(false),
  error = ref("");
const page = ref(1),
  pageSize = 48;
type Entry = ArchiveBatchDownloadPreview["entries"][number];
const entries = computed(() =>
  (preview.value?.entries ?? []).filter((entry) => !onlyVideos.value || entry.kind === "video")
);
const visibleEntries = computed(() => entries.value.slice((page.value - 1) * pageSize, page.value * pageSize));
const totalBytes = computed(() => entries.value.reduce((sum, entry) => sum + entry.size, 0));
const labels = { video: "视频", image: "图片", cover: "封面", audio: "配乐", document: "文案 / 元数据" };
const filePath = (entry: Entry) => (onlyVideos.value ? entry.videoPath! : entry.path);
watch(onlyVideos, () => {
  page.value = 1;
});
async function load() {
  if (loading.value || preparing.value) return;
  loading.value = true;
  error.value = "";
  preview.value = undefined;
  page.value = 1;
  try {
    const result = await contentArchiveApi.previewBatchDownload(props.itemIds, scope.signal);
    if (!scope.aborted) preview.value = result;
  } catch (reason) {
    if (!scope.aborted && !isApiErrorCancelled(reason)) error.value = formatApiError(reason, "读取下载预览失败");
  } finally {
    loading.value = false;
  }
}
async function download() {
  if (preparing.value || loading.value || !preview.value || !entries.value.length || error.value) return;
  preparing.value = true;
  try {
    const result = await contentArchiveApi.prepareBatchDownload(props.itemIds, scope.signal, {
      onlyVideos: onlyVideos.value,
      snapshot: preview.value.snapshot
    });
    if (scope.aborted) return;
    const anchor = document.createElement("a");
    anchor.href = resolveBackendUrl(result.downloadUrl);
    anchor.download = "";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    message.success(`已提交 ${entries.value.length} 个文件的 ZIP 下载请求`);
    show.value = false;
  } catch (reason) {
    if (!scope.aborted && !isApiErrorCancelled(reason)) error.value = formatApiError(reason, "批量下载失败");
  } finally {
    preparing.value = false;
  }
}
onMounted(load);
</script>

<style scoped>
:global(.archive-download-dialog.n-modal.n-card) {
  --n-border-radius: var(--radius-panel, 16px) !important;
}
:global(.archive-download-dialog.n-modal.n-card > .n-card-header) {
  padding: 24px 24px 16px;
}
:global(.archive-download-dialog.n-modal.n-card > .n-card-content.archive-download-content) {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  padding: 0 24px 20px;
}
:global(.archive-download-dialog.n-modal.n-card > .n-card__action) {
  padding: 16px 24px;
  background: var(--color-surface);
  border-top: 1px solid var(--color-border);
}
.download-heading h2 {
  margin: 0;
  font-size: 20px;
  line-height: 28px;
  font-weight: 600;
}
.download-heading p,
.download-options p {
  margin: 4px 0 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--color-text-secondary);
  font-weight: 400;
}
.download-options {
  border-bottom: 1px solid var(--color-border);
  padding-bottom: 16px;
}
.download-summary {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 20px;
  padding: 12px 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--color-text-secondary);
}
.download-summary strong {
  color: var(--color-text);
  font-weight: 600;
}
.download-summary .n-button {
  margin-left: auto;
}
.download-error {
  margin-bottom: 12px;
}
.download-preview {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  padding: 2px 4px 4px 2px;
}
.download-preview:focus-visible {
  outline: 2px solid var(--color-primary-500);
  outline-offset: -2px;
}
.download-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 16px;
  align-content: start;
}
.download-card {
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  background: var(--color-surface);
}
.download-card-cover {
  position: relative;
  display: grid;
  place-items: center;
  aspect-ratio: 3 / 4;
  background: var(--color-surface-subtle);
  color: var(--color-primary-600);
  overflow: hidden;
}
.download-card-cover img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.download-kind {
  position: absolute;
  top: 8px;
  left: 8px;
  padding: 2px 6px;
  font-size: 12px;
  line-height: 18px;
  color: var(--color-text);
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 6px;
}
.download-video-mark {
  position: absolute;
  display: grid;
  place-items: center;
  bottom: 8px;
  right: 8px;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: var(--color-surface);
  color: var(--color-primary-600);
}
.download-card-info {
  display: grid;
  gap: 4px;
  padding: 12px;
}
.download-card-info h3 {
  margin: 0;
  font-size: 14px;
  line-height: 22px;
  font-weight: 600;
}
.download-card-info p {
  margin: 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--color-text-secondary);
}
.download-card-info :is(h3, p) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.download-card-info > span {
  font-size: 12px;
  line-height: 18px;
  color: var(--color-text-secondary);
}
.download-state {
  min-height: 200px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 12px;
  font-size: 13px;
  color: var(--color-text-secondary);
}
.download-footer,
.download-footer-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.download-footer {
  justify-content: space-between;
}
.download-footer-actions {
  margin-left: auto;
}
@media (max-width: 600px) {
  .download-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .download-card-info {
    padding: 8px;
  }
  .download-footer-actions {
    width: 100%;
    justify-content: flex-end;
  }
  .download-summary {
    gap: 8px 12px;
  }
}
@media (max-width: 600px), (pointer: coarse) {
  :global(.archive-download-dialog .n-button) {
    min-height: 44px;
  }
}
</style>
