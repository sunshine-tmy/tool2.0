<template>
  <div ref="host" class="archive-download-thumbnail">
    <img v-if="image" :src="image" :alt="label" loading="lazy" @error="imageFailed" />
    <div v-else class="thumbnail-fallback">
      <component :is="fallbackIcon" :size="32" aria-hidden="true" />
      <span v-if="kind === 'video'">{{ loading ? "正在加载画面…" : failed ? "无法读取预览" : "等待加载画面" }}</span>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, watch } from "vue";
import { FileImage, FileText, FileVideo, Music2 } from "lucide-vue-next";
import { downloadVideoThumbnail } from "./download-thumbnail";
const props = defineProps<{ imageUrl?: string; videoUrl?: string; label: string; kind: string }>();
const host = ref<HTMLElement>();
const image = ref<string>(),
  visible = ref(false),
  loading = ref(false),
  failed = ref(false);
const fallbackIcon = computed(() =>
  props.kind === "video"
    ? FileVideo
    : props.kind === "audio"
      ? Music2
      : props.kind === "document"
        ? FileText
        : FileImage
);
let observer: IntersectionObserver | undefined, controller: AbortController | undefined;
async function fallback() {
  if (!visible.value || !props.videoUrl || loading.value || failed.value || image.value) return;
  const own = new AbortController();
  controller = own;
  loading.value = true;
  const result = await downloadVideoThumbnail(props.videoUrl, own.signal);
  if (own.signal.aborted) return;
  image.value = result;
  failed.value = !result;
  loading.value = false;
}
function imageFailed() {
  const captured = image.value?.startsWith("data:");
  image.value = undefined;
  if (captured || !props.videoUrl) failed.value = true;
  else void fallback();
}
watch(
  () => [props.imageUrl, props.videoUrl],
  () => {
    controller?.abort();
    image.value = props.imageUrl;
    failed.value = false;
    loading.value = false;
    if (!image.value) void fallback();
  },
  { immediate: true }
);
onMounted(() => {
  observer = new IntersectionObserver(
    ([entry]) => {
      visible.value = entry.isIntersecting;
      if (visible.value && !image.value) void fallback();
      else if (!visible.value && loading.value) {
        controller?.abort();
        loading.value = false;
      }
    },
    { rootMargin: "120px" }
  );
  if (host.value) observer.observe(host.value);
});
onScopeDispose(() => {
  observer?.disconnect();
  controller?.abort();
});
</script>
<style scoped>
.archive-download-thumbnail {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
}
.archive-download-thumbnail img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.thumbnail-fallback {
  display: grid;
  justify-items: center;
  gap: 8px;
}
.thumbnail-fallback span {
  font-size: 12px;
  line-height: 18px;
  color: var(--color-text-secondary);
}
</style>
