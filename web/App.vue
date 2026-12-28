<script setup lang="ts">
import { ref, computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { resetListPosition } from "./router";
import Download from "./Download.vue";
import { modes, type Mode, type Photo } from "./model";
const route = useRoute();
const router = useRouter();
const about = computed(() => route.name === "about");
const mode = ref<Mode>(route.query.mode === "archive" ? "archive" : "live");
const batch = ref<InstanceType<typeof Download>>();
function download(name: string, photos: Photo[]) {
  batch.value?.open(name, photos);
}
function switchMode(k: Mode) {
  if (mode.value !== k) {
    resetListPosition();
    mode.value = k;
  }
  if (route.name !== "gallery") void router.push("/");
}
</script>
<template>
  <header>
    <div>
      <div class="brand"><b>成员影像库</b></div>
      <nav>
        <button
          v-for="(label, k) in modes"
          :aria-pressed="!about && mode === k"
          @click="switchMode(k)"
        >
          {{ label }}
        </button>
        <button :aria-pressed="about" @click="router.push('/about')">
          关于
        </button>
      </nav>
    </div>
  </header>

  <RouterView v-slot="{ Component }">
    <KeepAlive include="Gallery">
      <component
        :is="Component"
        :key="route.fullPath"
        v-bind="route.name === 'gallery' ? { mode } : {}"
        @download="download"
      />
    </KeepAlive>
  </RouterView>
  <Download ref="batch" />
</template>
