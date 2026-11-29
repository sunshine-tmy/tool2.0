<!-- 中文模块说明：小红书归档前端模块，负责列表、详情、媒体和原文交互 -->
<template>
  <div class="archive-copy-content" :class="{ compact }">
    <section class="archive-copy-title-block">
      <div class="archive-copy-section-head">
        <span class="archive-copy-label">标题</span>
        <n-button
          size="tiny"
          quaternary
          type="primary"
          :disabled="!archiveDisplayTitle(item).trim()"
          @click="emit('copy', archiveDisplayTitle(item), '标题')"
        >
          <template #icon><Copy :size="12" /></template>复制标题
        </n-button>
      </div>
      <h3>{{ archiveDisplayTitle(item) }}</h3>
    </section>
    <section v-if="body" class="archive-copy-body-block">
      <div class="archive-copy-section-head">
        <span class="archive-copy-label">正文</span>
        <n-button size="tiny" quaternary type="primary" :disabled="!body.trim()" @click="emit('copy', body, '正文')">
          <template #icon><Copy :size="12" /></template>复制正文
        </n-button>
      </div>
      <p class="source-body">{{ body }}</p>
    </section>
    <section v-if="topics.length" class="archive-copy-topics">
      <div class="archive-copy-section-head">
        <span class="archive-copy-label">话题</span>
        <n-button size="tiny" quaternary type="primary" @click="emit('copy', topicText, '话题')">
          <template #icon><Copy :size="12" /></template>复制话题
        </n-button>
      </div>
      <div v-for="topic in topics" :key="topic.id" class="topic-row">
        <span class="topic-source">#{{ topic.source }}</span>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { NButton } from "naive-ui";
import { computed } from "vue";

import { Copy } from "lucide-vue-next";
import { type ContentArchiveItem } from "@toolbox/shared";
import { archiveDisplayText, archiveDisplayTitle } from "./presentation";

const props = defineProps<{ item: ContentArchiveItem; compact?: boolean }>();
const emit = defineEmits<{ copy: [text: string, label: string] }>();
const parsed = computed(() => archiveDisplayText(props.item));
const body = computed(() => parsed.value.body);
const topics = computed(() => parsed.value.topics);
const topicText = computed(() => topics.value.map((topic) => `#${topic.source}`).join(" "));
</script>

<style scoped>
.archive-copy-content {
  display: grid;
  min-width: 0;
  gap: 18px;
  color: #29364d;
}
.archive-copy-title-block,
.archive-copy-body-block,
.archive-copy-topics {
  display: grid;
  min-width: 0;
  gap: 8px;
}
.archive-copy-label {
  color: var(--color-primary-600);
  font-size: 12px;
  font-weight: 700;
}
.archive-copy-section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
h3,
p {
  margin: 0;
  overflow-wrap: anywhere;
}
h3 {
  font-size: 21px;
  line-height: 1.45;
  font-weight: 760;
}
.source-body {
  white-space: pre-wrap;
  line-height: 1.8;
}
.topic-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: baseline;
}
.topic-source {
  color: var(--color-primary-600);
  font-weight: 650;
  overflow-wrap: anywhere;
}
.compact {
  gap: 14px;
}
.compact h3 {
  font-size: 18px;
}
</style>
