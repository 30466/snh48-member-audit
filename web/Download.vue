<script setup lang="ts">
import { computed, ref, shallowRef } from "vue";
import type { Photo } from "./model";
import { collect, links } from "./download";
const dialog = ref<HTMLDialogElement>(),
  photos = shallowRef<Photo[]>([]),
  name = ref(""),
  done = ref(0),
  failed = ref(false);
const urls = computed(() =>
  photos.value.flatMap((p) => (p.url ? [p.url] : [])),
);
const task = shallowRef<AbortController>();
const result = shallowRef<Awaited<ReturnType<typeof collect>>>();
function open(title: string, items: Photo[]) {
  name.value = title.replace(/[^\p{L}\p{N} _-]/gu, "_");
  photos.value = items;
  result.value = undefined;
  failed.value = false;
  dialog.value?.showModal();
}
defineExpose({ open });
async function start() {
  if (task.value) return;
  const ctrl = new AbortController();
  task.value = ctrl;
  try {
    result.value = await collect(
      photos.value,
      name.value,
      ctrl.signal,
      (n) => (done.value = n),
    );
  } catch {
    if (!ctrl.signal.aborted) failed.value = true;
  } finally {
    task.value = undefined;
  }
}
</script>
<template>
  <dialog ref="dialog" id="prompt" @close="task?.abort()">
    <div class="spread">
      <h2>下载{{ name }}的照片</h2>
      <button @click="dialog?.close()">{{ task ? "取消" : "关闭" }}</button>
    </div>
    <p v-if="urls.length">
      从来源站直接下载
      {{
        urls.length
      }}
      张。部分来源不允许浏览器打包，可将原图链接清单导入下载工具。
    </p>
    <p v-if="photos.length > urls.length">
      含 {{ photos.length - urls.length }} 张本站存档。每个 IP 每小时限 100
      张，取消前已下载的仍计入额度。
    </p>
    <div role="status">
      <p v-if="task">正在读取第 {{ done }} / {{ photos.length }} 张…</p>
      <template v-else-if="result">
        <p>已下载 {{ result.saved }} / {{ photos.length }} 张</p>
        <p v-if="result.limited">
          本站存档已达每小时 100 张限额，请稍后再试。来源站图片不受影响。
        </p>
        <p v-if="result.localFailed">{{ result.localFailed }} 张存档未下载。</p>
        <p v-if="result.missed.length">
          {{ result.missed.length }} 张来源站原图未能读取。
          <a
            class="full"
            href="https://github.com/30466/snh48-member-audit/blob/main/WEBSITE.md#原站禁止跨站打包时"
            target="_blank"
            rel="noreferrer"
            >如何补下载 ↗</a
          >
        </p>
      </template>
      <p v-else-if="failed">打包失败，请重试或下载链接清单。</p>
    </div>
    <div class="actions">
      <button v-if="!task && !result" class="pill primary" @click="start">
        {{ photos.length > 1 ? "打包下载 ZIP" : "下载" }}
      </button>
      <button
        v-if="result?.missed.length"
        class="pill"
        @click="links(result.missed, name + '-未下载')"
      >
        保存未下载链接
      </button>
      <button v-else-if="urls.length" class="pill" @click="links(urls, name)">
        保存原图链接
      </button>
    </div>
  </dialog>
</template>
