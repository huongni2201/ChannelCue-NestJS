import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import path from "node:path";

// Build ghi thẳng ../quan-tri.html (một tệp, JS + CSS nhúng sẵn): server và bộ cài giữ nguyên cách đọc cũ.
export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  publicDir: false,
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  build: { outDir: "..", emptyOutDir: false, rollupOptions: { input: "quan-tri.html" } },
  // `npm run dev`: giao diện ở :5173, gọi API của bot đang chạy ở :8790 (cần đăng nhập ở chính :5173).
  server: { proxy: { "/api": "http://127.0.0.1:8790" } },
});
