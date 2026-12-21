import { defineConfig } from "vite";

// Tauri 固定端口；浏览器开发同样可用（M2 网页版先行）
export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 1600,
  },
});
