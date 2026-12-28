<script setup lang="ts">
import { ref, onUnmounted } from "vue";
import {
  labels,
  states,
  albumQuery,
  albumLink,
  type Member,
  type DownloadEvent,
} from "./model";
const props = defineProps<{ route: string }>();
const emit = defineEmits<DownloadEvent>();
const query = albumQuery(props.route);
const member = ref<Member>(),
  error = ref(""),
  category = ref("全部"),
  share = ref("");
const archive = query?.get("mode") === "archive";
const controller = new AbortController();
onUnmounted(() => controller.abort());
function byTab(tab: string) {
  return (
    member.value?.photos.filter(
      (p) =>
        tab === "全部" ||
        labels[p.kind] === tab ||
        (tab === "头像" && p.kind === "portrait_history"),
    ) ?? []
  );
}
async function load() {
  if (!query) {
    error.value = "相册链接无效";
    return;
  }
  error.value = "";
  try {
    const res = await fetch("/api/gallery?" + query, {
      signal: controller.signal,
    });
    if (!res.ok) throw Error();
    const result = await res.json();
    if (controller.signal.aborted) return;
    member.value = result.items[0];
    if (!member.value) error.value = "该成员暂无符合条件的照片";
    else document.title = member.value.name + "的相册 · 成员影像库";
  } catch {
    error.value = "相册加载失败，请重试";
  }
}
const copied = ref(0);
let attempt = 0;
let timer: number | undefined;
onUnmounted(() => window.clearTimeout(timer));
async function copy() {
  const id = ++attempt;
  share.value = "";
  try {
    await navigator.clipboard.writeText(location.href);
    if (id !== attempt || controller.signal.aborted) return;
    window.clearTimeout(timer);
    copied.value = id;
    timer = window.setTimeout(() => {
      copied.value = 0;
    }, 3000);
  } catch {
    if (id !== attempt || controller.signal.aborted) return;
    copied.value = 0;
    share.value = location.href;
  }
}
load();
</script>
<template>
  <main id="detail">
    <a class="back" data-route href="/"
      >← 返回{{ archive ? "失效存档" : "成员相册" }}</a
    >
    <template v-if="member">
      <div class="spread intro">
        <div>
          <div class="kicker">MEMBER　/　{{ member.id }}</div>
          <h1>
            {{ member.name }} <small>{{ member.group }}</small>
          </h1>
        </div>
        <div class="actions">
          <button class="pill" @click="copy">复制链接</button>
          <button
            class="pill primary"
            @click="emit('download', member.name, member.photos)"
          >
            {{ query && query.size > 2 ? "下载筛选结果" : "下载全部" }} ·
            {{ member.photos.length }} 张
          </button>
        </div>
      </div>
      <div role="status" aria-live="polite">
        <span class="copy-toast" v-if="copied" :key="copied"
          >✓　链接已复制</span
        >
        <p v-if="share" class="share">
          未能自动复制，请手动复制<br />{{ share }}
        </p>
      </div>
      <a
        v-if="archive || (query && query.size > 2)"
        class="full"
        data-route
        :href="albumLink(member.id, 'live', {})"
        >查看完整相册 →</a
      >
      <div class="tabs">
        <button
          v-for="tab in ['全部', '头像', '历年公式照', '队服照']"
          :class="{ active: category === tab }"
          @click="category = tab"
        >
          {{ tab }} {{ byTab(tab).length }}
        </button>
      </div>
      <div class="grid">
        <component
          v-for="p in byTab(category)"
          :key="p.url || p.key"
          :is="p.url ? 'a' : 'button'"
          class="card"
          :href="p.url || undefined"
          target="_blank"
          rel="noreferrer"
          @click="!p.url && emit('download', member.name, [p])"
          ><div class="tile">
            <img
              :alt="member.name"
              :src="p.url || p.preview"
              loading="lazy"
            /><em>{{ p.url ? p.source || "原库收录" : states[p.state] }}</em>
          </div>
          <div class="spread">
            <b
              >{{ p.year || "" }}
              {{
                category === "头像" && p.kind === "portrait_history"
                  ? "历史头像"
                  : labels[p.kind]
              }}</b
            ><small>{{ p.url ? "查看原图 ↗" : "下载存档" }}</small>
          </div></component
        >
      </div>
      <p v-if="!byTab(category).length">该分类暂无照片</p>
    </template>
    <div v-else id="notice">
      <h2>{{ error || "正在加载相册…" }}</h2>
      <button v-if="query && error" class="pill" @click="load">重新加载</button>
      <a
        class="full"
        v-if="query && error && (archive || query.size > 2)"
        data-route
        :href="albumLink(query.get('id')!, 'live', {})"
        >查看完整相册 →</a
      >
    </div>
  </main>
</template>
