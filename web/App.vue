<script setup lang="ts">
import { computed, ref, nextTick } from "vue";
import About from "./About.vue";
import Album from "./Album.vue";
import Gallery from "./Gallery.vue";
import Download from "./Download.vue";
import { modes, type Mode } from "./model";
const hash = ref(location.hash);
const mode = ref<Mode>(
  hash.value.includes("mode=archive") ? "archive" : "live",
);
const batch = ref<InstanceType<typeof Download>>();
const about = computed(() => hash.value === "#about");
const album = computed(() => hash.value.startsWith("#/member/"));
let scroll = 0;
history.scrollRestoration = "manual";
window.addEventListener("hashchange", async () => {
  if (!album.value && !about.value) scroll = window.scrollY;
  hash.value = location.hash;
  document.title = "成员影像库 · SNH48 GROUP";
  await nextTick();
  window.scrollTo(0, about.value || album.value ? 0 : scroll);
});
function locationAbout() {
  location.hash = "about";
}
function switchMode(k: Mode) {
  if (mode.value !== k) scroll = 0;
  mode.value = k;
  if (location.hash) location.hash = "";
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
        <button :aria-pressed="about" @click="locationAbout">关于</button>
      </nav>
    </div>
  </header>

  <About v-if="about" />
  <Album
    v-else-if="album"
    :key="hash"
    :hash="hash"
    @download="(name, photos) => batch?.open(name, photos)"
  />
  <Gallery
    v-show="!about && !album"
    :active="!about && !album"
    :mode="mode"
    @download="(name, photos) => batch?.open(name, photos)"
  />
  <Download ref="batch" />
</template>
