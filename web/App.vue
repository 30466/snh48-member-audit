<script setup lang="ts">
import { computed, ref, nextTick } from "vue";
import About from "./About.vue";
import Album from "./Album.vue";
import Gallery from "./Gallery.vue";
import Download from "./Download.vue";
import { modes, type Mode } from "./model";
function currentRoute() {
  return location.pathname + location.search;
}
const route = ref(currentRoute());
const mode = ref<Mode>(
  new URLSearchParams(location.search).get("mode") === "archive"
    ? "archive"
    : "live",
);
const batch = ref<InstanceType<typeof Download>>();
const about = computed(() => route.value.split("?")[0] === "/about");
const album = computed(() => route.value.startsWith("/member/"));
let scroll = 0;
history.scrollRestoration = "manual";
async function sync() {
  const next = currentRoute();
  if (next === route.value) return;
  if (!album.value && !about.value) scroll = window.scrollY;
  route.value = next;
  document.title = "成员影像库 · SNH48 GROUP";
  await nextTick();
  window.scrollTo(0, about.value || album.value ? 0 : scroll);
}
function navigate(path: string) {
  if (path === route.value) return;
  history.pushState(null, "", path);
  void sync();
}
window.addEventListener("popstate", sync);
document.addEventListener("click", (event) => {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  const a =
    event.target instanceof Element
      ? event.target.closest("a[data-route]")
      : null;
  if (!(a instanceof HTMLAnchorElement) || a.origin !== location.origin) return;
  event.preventDefault();
  navigate(a.pathname + a.search);
});
function switchMode(k: Mode) {
  if (mode.value !== k) scroll = 0;
  mode.value = k;
  navigate("/");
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
        <button :aria-pressed="about" @click="navigate('/about')">关于</button>
      </nav>
    </div>
  </header>

  <About v-if="about" />
  <Album
    v-else-if="album"
    :key="route"
    :route="route"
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
