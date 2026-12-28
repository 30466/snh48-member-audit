import { createRouter, createWebHistory } from "vue-router";
import About from "./About.vue";
import Album from "./Album.vue";
import Gallery from "./Gallery.vue";

let listTop = 0;
export function resetListPosition() {
  listTop = 0;
}

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { name: "gallery", path: "/", component: Gallery },
    {
      name: "album",
      path: "/member/:id",
      component: Album,
      props: (route) => ({ route: route.fullPath }),
    },
    { name: "about", path: "/about", component: About },
  ],
  scrollBehavior(to, _from, saved) {
    return saved ?? { top: to.name === "gallery" ? listTop : 0 };
  },
});

router.beforeEach((_to, from) => {
  if (from.name === "gallery") listTop = window.scrollY;
});
router.afterEach(() => {
  document.title = "成员影像库 · SNH48 GROUP";
});
