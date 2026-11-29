<template>
  <n-button
    size="small"
    type="primary"
    secondary
    title="将本机视频批量加入归档，继续配乐、添加水印或下载"
    @click="opened = true"
    >批量上传视频</n-button
  >
  <n-modal
    :show="opened"
    preset="card"
    class="local-video-upload ui-v2"
    style="width: min(1320px, calc(100vw - 32px))"
    content-class="local-video-upload-content"
    data-tour="archive-upload-dialog"
    v-bind="guideDialogBinding('archive-upload', opened)"
    :mask-closable="false"
    aria-labelledby="local-video-upload-title"
    @update:show="close"
  >
    <template #header>
      <div class="upload-heading">
        <h2 id="local-video-upload-title">批量上传视频归档</h2>
        <p>导入本地视频，统一设置分组，逐条保存为独立归档。</p>
      </div>
    </template>
    <template #header-extra>
      <n-button size="small" quaternary @click="requestGuideDirectory('archive-upload')">
        <template #icon><CircleHelp :size="16" aria-hidden="true" /></template>新手引导
      </n-button>
    </template>
    <section class="upload-summary" aria-label="批量归档进度">
      <div class="upload-summary-heading">
        <strong>{{ running ? "正在归档" : rows.length ? "上传概况" : "准备上传" }}</strong>
        <span
          >已处理 {{ counts.completed + counts.failed }} / {{ rows.length }} 项 · 共 {{ formatBytes(totalBytes) }}</span
        >
      </div>
      <div class="upload-progress-line">
        <n-progress type="line" :percentage="totalProgress" :show-indicator="false" aria-label="批量归档总进度" />
        <span class="upload-percent">{{ totalProgress }}%</span>
      </div>
      <div class="upload-summary-counts" role="status" aria-live="polite">
        <span class="is-success"
          >成功 <b>{{ counts.completed }}</b></span
        >
        <span :class="{ 'is-error': counts.failed > 0 }"
          >失败 <b>{{ counts.failed }}</b></span
        >
        <span
          >已停止 <b>{{ counts.cancelled }}</b></span
        >
        <span
          class="upload-current"
          v-if="activeRow"
          :title="`${activeRow.file.name} · ${labels[activeRow.status]} · ${activeRow.message}`"
        >
          当前第 {{ activeIndex + 1 }} 项：{{ activeRow.file.name }} · {{ labels[activeRow.status]
          }}<template v-if="activeRow.status === 'waiting'"> · {{ activeRow.message }}</template>
        </span>
      </div>
    </section>
    <div class="upload-body" tabindex="0" role="region" aria-label="上传配置与文件队列">
      <div class="upload-setup">
        <div class="local-upload-surface" data-tour="archive-upload-files">
          <label
            class="file-upload-area"
            data-upload-area
            tabindex="0"
            :aria-disabled="running || rows.length >= LOCAL_ARCHIVE_UPLOAD_MAX_FILES"
            @keydown.enter.prevent="!running && rows.length < LOCAL_ARCHIVE_UPLOAD_MAX_FILES && fileInput?.click()"
            @keydown.space.prevent="!running && rows.length < LOCAL_ARCHIVE_UPLOAD_MAX_FILES && fileInput?.click()"
          >
            <UploadCloud :size="28" aria-hidden="true" /><strong>点击选择视频，可多选</strong>
            <span>MP4 / MOV / WebM · 最多 {{ LOCAL_ARCHIVE_UPLOAD_MAX_FILES }} 个 · 单个最大 500 MiB</span>
            <input
              ref="fileInput"
              type="file"
              hidden
              multiple
              :disabled="running || rows.length >= LOCAL_ARCHIVE_UPLOAD_MAX_FILES"
              accept=".mp4,.mov,.webm"
              aria-label="选择本地视频"
              @change="choose"
            />
          </label>
        </div>
        <div class="upload-group" data-tour="archive-upload-group">
          <label>归档分组</label>
          <n-cascader
            :to="true"
            :menu-props="groupMenuProps"
            :filter-menu-props="groupMenuProps"
            :filter="filterArchiveGroups"
            v-model:value="groupId"
            :options="groupOptions"
            :disabled="running"
            filterable
            clearable
            placeholder="未分组（新视频）"
            aria-label="上传视频归档分组"
          />
          <p>本轮新视频加入所选分组，重复视频保留原分组。可在主页面新建或刷新分组后重新选择。</p>
        </div>
      </div>
      <p class="upload-requirements" data-tour="archive-upload-requirements">
        每批最多 {{ LOCAL_ARCHIVE_UPLOAD_MAX_FILES }} 个视频，单个最长 2 小时，受主机配额限制。
        原文件不重新编码；部分编码的浏览器播放支持取决于设备。上传需 FFmpeg 媒体运行时。
      </p>
      <n-alert v-if="error" type="error" class="upload-error">{{ error }}</n-alert>
      <section class="local-upload-table" data-tour="archive-upload-queue" aria-label="上传队列">
        <div class="upload-list-heading">
          <h3>上传队列</h3>
          <span>{{ rows.length }} 个视频</span>
        </div>
        <table v-if="rows.length">
          <caption class="upload-visually-hidden">
            待上传视频的归档标题、进度和结果操作
          </caption>
          <colgroup>
            <col class="upload-file-col" />
            <col class="upload-progress-col" />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">视频与归档标题</th>
              <th scope="col">上传进度</th>
              <th scope="col">结果与操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in visibleRows" :key="row.id" :class="{ 'is-active': row.id === activeId }">
              <td data-label="视频与归档标题">
                <div class="upload-file-heading">
                  <FileVideo :size="20" aria-hidden="true" />
                  <div>
                    <strong :title="row.file.name">{{ row.file.name }}</strong
                    ><small>{{ formatBytes(row.file.size) }}</small>
                  </div>
                </div>
                <p v-if="row.status === 'completed'" class="upload-saved-title" :title="row.title">{{ row.title }}</p>
                <n-input
                  v-else
                  v-model:value="row.title"
                  :disabled="running"
                  :maxlength="500"
                  placeholder="归档标题（默认文件名）"
                  :aria-label="`${row.file.name} 的归档标题`"
                />
              </td>
              <td data-label="上传进度">
                <div class="upload-progress-line">
                  <n-progress
                    type="line"
                    :percentage="row.progress"
                    :show-indicator="false"
                    :status="row.status === 'failed' ? 'error' : row.status === 'completed' ? 'success' : 'default'"
                    :aria-label="`${row.file.name} 上传进度`"
                  />
                  <span class="upload-percent">{{ row.progress }}%</span>
                </div>
                <n-tag
                  size="small"
                  :bordered="false"
                  :type="
                    row.status === 'completed'
                      ? 'success'
                      : row.status === 'failed'
                        ? 'error'
                        : row.status === 'waiting' || row.status === 'cancelled'
                          ? 'warning'
                          : 'default'
                  "
                  >{{ labels[row.status] }}</n-tag
                >
              </td>
              <td data-label="结果与操作">
                <p class="upload-row-message">
                  {{ row.message || (row.status === "pending" ? "准备就绪，等待开始归档" : labels[row.status]) }}
                </p>
                <div class="upload-row-actions">
                  <n-button v-if="row.archiveId" size="small" secondary :disabled="running" @click="view(row.archiveId)"
                    >查看归档</n-button
                  >
                  <n-button v-if="retryable(row)" size="small" secondary :disabled="running" @click="retry(row.id)"
                    >重试此项</n-button
                  >
                  <n-button
                    v-if="row.status !== 'completed'"
                    size="small"
                    quaternary
                    :disabled="running"
                    @click="remove(row.id)"
                    >移除此项</n-button
                  >
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else class="upload-empty">
          <FileVideo :size="32" aria-hidden="true" /><strong>尚未添加视频</strong>
          <p>点击上方上传区选择文件，每个视频将保存为独立归档。</p>
        </div>
      </section>
    </div>
    <template #action>
      <div class="upload-footer">
        <div class="upload-footer-top">
          <p>相同内容自动复用已有归档，失败项可单独重试。</p>
          <n-pagination
            v-if="rows.length > pageSize"
            v-model:page="page"
            :page-size="pageSize"
            :item-count="rows.length"
            :page-slot="5"
            class="upload-pagination pagination-with-total"
            aria-label="上传队列分页"
          >
            <template #prefix>共 {{ rows.length }} 条</template>
          </n-pagination>
        </div>
        <div class="upload-actions" data-tour="archive-upload-actions">
          <div class="upload-secondary-actions">
            <n-button :disabled="running || rows.length >= LOCAL_ARCHIVE_UPLOAD_MAX_FILES" @click="fileInput?.click()"
              >选择多个视频</n-button
            >
            <n-button :disabled="running || !rows.some(retryable)" @click="retry()">重试失败/已停止项</n-button>
            <n-button
              :disabled="running || !rows.length"
              title="仅清空当前上传列表，不删除归档作品、表格批次或 TikTok 主页历史"
              @click="clear"
              >清空上传列表</n-button
            >
          </div>
          <n-button v-if="running" secondary @click="stop">停止剩余上传</n-button>
          <n-button v-else type="primary" :disabled="!rows.some((row) => row.status === 'pending')" @click="start"
            >开始批量归档</n-button
          >
        </div>
        <p class="upload-leave-note">请保持页面打开，关闭或离开时会提示停止未完成上传；已归档内容保留。</p>
      </div>
    </template>
  </n-modal>
</template>
<script setup lang="ts">
import { guideDialogBinding, requestGuideDirectory, useGuideDialog } from "../../shared/onboarding/contexts";
import { NCascader } from "naive-ui";
import { archiveGroupTree, groupMenuProps, filterArchiveGroups } from "./archive-group-tree";
import { CircleHelp, FileVideo, UploadCloud } from "lucide-vue-next";
import { computed, markRaw, onScopeDispose, ref, watch } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import { NAlert, NButton, NInput, NModal, NPagination, NProgress, NTag } from "naive-ui";
import {
  LOCAL_ARCHIVE_UPLOAD_MAX_BYTES,
  LOCAL_ARCHIVE_UPLOAD_MAX_FILES,
  type ContentArchiveItem,
  type ArchiveGroup
} from "@toolbox/shared/archive";
import { uploadLocalArchiveVideo } from "./content-api";
import { useRequestScope } from "../../shared/composables/useRequestScope";
import { useConfirmDialog } from "../../shared/composables/useConfirmDialog";
import { formatBytesThroughGb as formatBytes } from "../../shared/utils/format-bytes";
import { ApiRequestError, formatApiError, isApiErrorCancelled } from "../../shared/http/http";
type Row = {
  id: number;
  file: File;
  title: string;
  progress: number;
  status: "pending" | "uploading" | "processing" | "waiting" | "completed" | "failed" | "cancelled";
  message: string;
  archiveId?: string;
};
const emit = defineEmits<{
  archived: [ContentArchiveItem];
  finished: [ContentArchiveItem | undefined];
  openArchive: [string];
}>();
const props = defineProps<{ groups?: ArchiveGroup[] }>();
const scope = useRequestScope(),
  confirm = useConfirmDialog();
const opened = ref(false),
  running = ref(false),
  error = ref(""),
  rows = ref<Row[]>([]),
  groupId = ref<string | null>(null),
  page = ref(1),
  activeId = ref<number>(),
  fileInput = ref<HTMLInputElement>();
const groupOptions = computed(() => {
  const options = archiveGroupTree(props.groups ?? []);
  if (groupId.value && !props.groups?.some((group) => group.id === groupId.value))
    options.push({ label: "所选分组已删除，请停止后重选", value: groupId.value, disabled: true });
  return options;
});
watch([() => props.groups?.map((group) => group.id), running], () => {
  if (!running.value && groupId.value && !props.groups?.some((group) => group.id === groupId.value)) {
    groupId.value = null;
    error.value = "所选归档分组已删除，请重新选择分组";
  }
});
const pageSize = 20;
const visibleRows = computed(() => rows.value.slice((page.value - 1) * pageSize, page.value * pageSize));
const activeIndex = computed(() => rows.value.findIndex((row) => row.id === activeId.value));
const activeRow = computed(() => rows.value[activeIndex.value]);
const labels = {
  pending: "待上传",
  uploading: "正在上传",
  processing: "校验视频并生成封面",
  waiting: "等待服务额度",
  completed: "已归档",
  failed: "失败",
  cancelled: "已停止"
};
const counts = computed(() => {
  const result = { completed: 0, failed: 0, cancelled: 0 };
  for (const row of rows.value)
    if (row.status === "completed" || row.status === "failed" || row.status === "cancelled") result[row.status]++;
  return result;
});
const totalBytes = computed(() => rows.value.reduce((sum, row) => sum + row.file.size, 0));
const totalProgress = computed(() => {
  if (!rows.value.length) return 0;
  const done = counts.value.completed + counts.value.failed;
  const progress =
    activeRow.value && ["uploading", "processing"].includes(activeRow.value.status) ? activeRow.value.progress : 0;
  return done === rows.value.length
    ? 100
    : Math.min(99, Math.floor(((done + progress / 100) * 100) / rows.value.length));
});
let sequence = 0,
  stopRequested = false,
  controller: AbortController | undefined,
  pending: Promise<void> | undefined;
function fileIssue(file: File) {
  return !/\.(mp4|mov|webm)$/i.test(file.name) || !file.size || file.size > LOCAL_ARCHIVE_UPLOAD_MAX_BYTES
    ? "文件为空、格式不支持或超过 500 MiB"
    : "";
}
function retryable(row: Row) {
  return ["failed", "cancelled"].includes(row.status) && !fileIssue(row.file);
}
function choose(event: Event) {
  const input = event.target as HTMLInputElement,
    files = [...(input.files ?? [])];
  input.value = "";
  if (running.value || !files.length) return;
  error.value = "";
  if (rows.value.length + files.length > LOCAL_ARCHIVE_UPLOAD_MAX_FILES) {
    error.value = `每批最多 ${LOCAL_ARCHIVE_UPLOAD_MAX_FILES} 个视频，请分批选择`;
    return;
  }
  for (const file of files) {
    const issue = fileIssue(file);
    rows.value.push({
      id: ++sequence,
      file: markRaw(file),
      title: file.name.replace(/\.[^.]+$/, "").slice(0, 500),
      progress: 0,
      status: issue ? "failed" : "pending",
      message: issue
    });
  }
}
async function process() {
  running.value = true;
  stopRequested = false;
  const targetGroupId = groupId.value ?? undefined;
  const targetGroupName = props.groups?.find((group) => group.id === targetGroupId)?.name;
  let lastArchived: ContentArchiveItem | undefined;
  try {
    for (const row of rows.value) {
      if (stopRequested || scope.aborted) break;
      if (row.status !== "pending") continue;
      activeId.value = row.id;
      controller = new AbortController();
      try {
        const result = await upload(row, AbortSignal.any([scope.signal, controller.signal]), targetGroupId);
        if (scope.aborted) return;
        row.status = "completed";
        row.progress = 100;
        row.archiveId = result.item.id;
        row.message = result.duplicate
          ? "复用已存在的归档，保留其当前版本和原分组"
          : targetGroupName
            ? `已归档至“${targetGroupName}”`
            : "已归档至未分组";
        lastArchived = result.item;
        emit("archived", result.item);
      } catch (e) {
        if (scope.aborted) return;
        row.status = stopRequested || isApiErrorCancelled(e) ? "cancelled" : "failed";
        row.message =
          row.status === "cancelled" ? "已停止；提交阶段可能已完成，重试会自动去重" : formatApiError(e, "视频归档失败");
      } finally {
        controller = undefined;
      }
    }
  } finally {
    if (stopRequested)
      rows.value.forEach((row) => {
        if (row.status === "pending") row.status = "cancelled";
      });
    running.value = false;
    activeId.value = undefined;
    if (!scope.aborted) emit("finished", lastArchived);
  }
}
async function upload(row: Row, signal: AbortSignal, targetGroupId?: string) {
  for (let retries = 0; ; retries++) {
    signal.throwIfAborted();
    row.status = "uploading";
    row.progress = 0;
    row.message = "";
    let acceptsProgress = true;
    try {
      return await uploadLocalArchiveVideo(
        row.file,
        row.title,
        signal,
        (percent) => {
          if (!acceptsProgress || signal.aborted || scope.aborted || stopRequested) return;
          row.progress = Math.min(95, Math.round(percent * 0.95));
          if (percent >= 100) row.status = "processing";
        },
        targetGroupId
      );
    } catch (error) {
      acceptsProgress = false;
      // A 429 rejects admission before archive processing. Other failures require an explicit retry.
      if (!(error instanceof ApiRequestError) || error.status !== 429 || retries >= 5 || signal.aborted) throw error;
      row.status = "waiting";
      row.progress = 0;
      await waitForAdmission(row, retries + 1, signal);
    } finally {
      acceptsProgress = false;
    }
  }
}
function waitForAdmission(row: Row, attempt: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const deadline = Date.now() + 60000;
    const message = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      row.message = `服务繁忙或请求限流，${remaining} 秒后自动重试（${attempt}/5）`;
    };
    message();
    const finish = () => {
      clearTimeout(timer);
      clearInterval(ticker);
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      finish();
      reject(new DOMException("上传已停止", "AbortError"));
    };
    const timer = setTimeout(() => {
      finish();
      resolve();
    }, 60000);
    const ticker = setInterval(message, 1000);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
}
function clear() {
  if (running.value) return;
  rows.value = [];
  page.value = 1;
  error.value = "";
}
function remove(id: number) {
  if (running.value) return;
  rows.value = rows.value.filter((row) => row.id !== id);
  page.value = Math.max(1, Math.min(page.value, Math.ceil(rows.value.length / pageSize)));
}
function start() {
  if (groupId.value && !props.groups?.some((group) => group.id === groupId.value)) {
    error.value = "请选择有效的归档分组";
    return;
  }
  if (!running.value) {
    pending = process();
    void pending;
  }
}
function stop() {
  stopRequested = true;
  controller?.abort();
}
function retry(id?: number) {
  if (running.value) return;
  rows.value.forEach((row) => {
    if ((!id || row.id === id) && retryable(row)) {
      row.status = "pending";
      row.progress = 0;
    }
  });
  start();
}
async function canLeave() {
  if (!running.value) return true;
  if (
    !(await confirm("视频尚未全部上传。停止未完成的上传并离开？已成功归档的内容会保留。", {
      title: "停止批量上传",
      positiveText: "停止并离开"
    }))
  )
    return false;
  stop();
  await pending;
  return true;
}
async function close() {
  if (await canLeave()) opened.value = false;
}
function view(id: string) {
  if (!running.value) {
    opened.value = false;
    emit("openArchive", id);
  }
}
function beforeUnload(event: BeforeUnloadEvent) {
  if (running.value) {
    event.preventDefault();
    event.returnValue = "";
  }
}
window.addEventListener("beforeunload", beforeUnload);
onScopeDispose(() => {
  stop();
  window.removeEventListener("beforeunload", beforeUnload);
});
onBeforeRouteLeave(canLeave);

useGuideDialog("archive-upload", opened, () => (running.value ? "上传仍在执行，请等待或停止后再学习本章。" : ""));
</script>
<style scoped>
:global(.local-video-upload.n-modal.n-card) {
  --n-border-radius: var(--radius-panel, 16px) !important;
  max-width: calc(100vw - 32px);
  min-width: 0;
  overflow: hidden;
}
:global(.local-video-upload.n-modal.n-card > .n-card-header) {
  align-items: flex-start;
  gap: 12px;
  padding: 24px 24px 20px;
}
:global(.local-video-upload .n-card-header__main) {
  min-width: 0;
}
:global(.local-video-upload .n-card-header__extra) {
  flex-shrink: 0;
  margin-left: 0;
}
:global(.local-video-upload.n-modal.n-card > .n-card-content.local-video-upload-content) {
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 0 24px;
  overflow: hidden;
}
:global(.local-video-upload.n-modal.n-card > .n-card__action) {
  flex-shrink: 0;
  border-top: 1px solid var(--color-border);
  background: var(--color-surface);
  padding: 16px 24px;
}
.upload-heading h2 {
  margin: 0;
  font-size: 20px;
  line-height: 28px;
  font-weight: 600;
  color: var(--color-text);
}
.upload-heading p,
.upload-group p,
.upload-requirements,
.upload-footer p,
.upload-empty p {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 13px;
  line-height: 20px;
}
.upload-heading p {
  margin-top: 4px;
  font-weight: 400;
}
.upload-summary {
  flex-shrink: 0;
  padding: 16px;
  margin-bottom: 20px;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  background: var(--color-surface-subtle);
}
.upload-summary-heading,
.upload-summary-counts,
.upload-list-heading,
.upload-footer-top,
.upload-actions,
.upload-secondary-actions,
.upload-row-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}
.upload-summary-heading,
.upload-list-heading,
.upload-footer-top,
.upload-actions {
  justify-content: space-between;
}
.upload-summary-heading {
  flex-wrap: wrap;
  gap: 4px 12px;
}
.upload-summary-heading strong {
  font-size: 14px;
  line-height: 22px;
  font-weight: 600;
}
.upload-summary-heading > span,
.upload-summary-counts,
.upload-list-heading > span {
  font-size: 13px;
  line-height: 20px;
  color: var(--color-text-secondary);
}
.upload-summary-counts {
  flex-wrap: wrap;
  gap: 4px 16px;
}
.upload-summary-counts > span:not(.upload-current) {
  white-space: nowrap;
}
.upload-summary-counts b {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.upload-summary-counts .is-success {
  color: var(--color-text);
}
.upload-summary-counts .is-error {
  color: var(--color-error);
}
.upload-current {
  flex: 1 1 240px;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.upload-progress-line {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 44px;
  align-items: center;
  gap: 8px;
  margin: 8px 0;
}
.upload-percent {
  white-space: nowrap;
  text-align: right;
  font-size: 13px;
  line-height: 20px;
  font-variant-numeric: tabular-nums;
  color: var(--color-text-secondary);
}
.upload-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  padding: 0 4px 20px 0;
}
.upload-body:focus-visible {
  outline: 2px solid var(--color-primary-500);
  outline-offset: -2px;
}
.upload-setup {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
  align-items: center;
  gap: 24px;
}
.upload-group {
  display: grid;
  min-width: 0;
  gap: 8px;
}
.upload-group > label {
  font-size: 14px;
  line-height: 22px;
  font-weight: 600;
}
.upload-requirements {
  margin: 12px 0 24px;
}
.upload-error {
  margin-bottom: 16px;
}
.upload-list-heading {
  margin-bottom: 12px;
}
.upload-list-heading h3 {
  margin: 0;
  font-size: 14px;
  line-height: 22px;
  font-weight: 600;
}
table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 14px;
  line-height: 22px;
}
.upload-file-col {
  width: 42%;
}
.upload-progress-col {
  width: 24%;
}
th,
td {
  border-bottom: 1px solid var(--color-border);
  padding: 16px 12px;
  text-align: left;
  vertical-align: middle;
}
th {
  padding-top: 10px;
  padding-bottom: 10px;
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 13px;
  line-height: 20px;
  font-weight: 500;
}
tr.is-active {
  background: var(--color-primary-50);
}
.upload-file-heading {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-bottom: 8px;
}
.upload-file-heading > svg {
  flex-shrink: 0;
  color: var(--color-primary-600);
}
.upload-file-heading > div {
  min-width: 0;
}
.upload-file-heading strong,
.upload-saved-title {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.upload-file-heading strong {
  font-weight: 500;
}
.upload-file-heading small {
  display: block;
  color: var(--color-text-secondary);
  font-size: 12px;
  line-height: 18px;
}
.upload-saved-title {
  margin: 0 0 0 32px;
  color: var(--color-text-secondary);
  font-size: 13px;
  line-height: 20px;
}
.upload-row-message {
  margin: 0;
  overflow-wrap: anywhere;
  color: var(--color-text-secondary);
  font-size: 13px;
  line-height: 20px;
}
.upload-row-actions {
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}
.upload-empty {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 32px 16px;
  border: 1px dashed var(--color-border);
  border-radius: 12px;
  text-align: center;
}
.upload-empty > svg {
  color: var(--color-primary-500);
}
.upload-empty strong {
  font-size: 14px;
  font-weight: 500;
}
.upload-footer {
  display: grid;
  gap: 12px;
}
.upload-footer-top,
.upload-actions,
.upload-secondary-actions {
  flex-wrap: wrap;
}
.upload-secondary-actions {
  gap: 8px;
}
.upload-pagination {
  margin-left: auto;
}
.upload-leave-note {
  font-size: 13px;
  line-height: 20px;
}
.upload-visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
@media (max-width: 700px) {
  .upload-setup {
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
  }
  table,
  tbody,
  tr,
  td {
    display: block;
    width: auto;
  }
  thead,
  colgroup {
    display: none;
  }
  tr {
    border-bottom: 1px solid var(--color-border);
    padding: 16px 12px;
  }
  td {
    border: 0;
    padding: 0;
  }
  td + td {
    margin-top: 12px;
  }
  td::before {
    content: attr(data-label);
    display: block;
    margin-bottom: 8px;
    color: var(--color-text-secondary);
    font-size: 12px;
    line-height: 18px;
  }
}
@media (max-width: 600px), (pointer: coarse) {
  :global(.local-video-upload .n-button) {
    min-height: 44px;
  }
}
</style>
