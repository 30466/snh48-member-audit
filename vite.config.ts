import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
export default defineConfig({
  plugins: [vue()],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    emptyOutDir: false,
    lib: {
      entry: "web/main.ts",
      formats: ["es"],
      fileName: () => "web.js",
      cssFileName: "web",
    },
  },
});
