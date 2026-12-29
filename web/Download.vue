<script setup lang="ts">
import { ref } from "vue";
import type { Photo } from "./model";
import { archive } from "./download";
const dialog = ref<HTMLDialogElement>(),
  name = ref(""),
  key = ref(""),
  message = ref(""),
  busy = ref(false);
let task: AbortController | undefined;
function open(title: string, items: Photo[]) {
  const p = items[0];
  if (!p?.key || p.url) return;
  name.value = title;
  key.value = p.key;
  message.value = "";
  dialog.value?.showModal();
}
defineExpose({ open });
async function start() {
  if (busy.value) return;
  busy.value = true;
  const ctrl = (task = new AbortController());
  try {
    if (await archive(key.value, name.value, ctrl.signal))
      dialog.value?.close();
    else message.value = "已达到每小时 500 张的限额，请稍后再试。";
  } catch {
    if (!ctrl.signal.aborted) message.value = "下载失败，请重试。";
  } finally {
    busy.value = false;
    task = undefined;
  }
}
</script>
<template>
  <dialog ref="dialog" id="prompt" @close="task?.abort()">
    <div class="spread">
      <h2>下载{{ name }}的存档原图</h2>
      <button class="dismiss" aria-label="关闭" @click="dialog?.close()">
        ×
      </button>
    </div>
    <p>每个 IP 每小时可下载 500 张存档原图。</p>
    <p role="status">{{ message }}</p>
    <button class="pill primary" :disabled="busy" @click="start">
      {{ busy ? "下载中…" : "下载存档" }}
    </button>
  </dialog>
</template>
