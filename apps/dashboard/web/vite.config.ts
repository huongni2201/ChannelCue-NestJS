import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import path from "node:path";

// Build ghi thẳng ../index.html (một tệp, JS + CSS nhúng sẵn): server và bộ cài đọc như một tệp tĩnh.
export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  publicDir: false,
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  build: { outDir: "..", emptyOutDir: false, rollupOptions: { input: "index.html" } },
  // `npm run dev`: giao diện ở :5173, gọi API của ChannelCue đang chạy ở :8788.
  server: { proxy: Object.fromEntries(["/api/", "/channelcue-extension.zip", "/video-studio/", "/chat-hub/"].map((prefix) => [prefix, "http://127.0.0.1:8788"])) },
});
