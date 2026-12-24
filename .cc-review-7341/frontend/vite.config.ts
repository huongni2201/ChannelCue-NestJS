import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import path from "node:path";

// Toàn bộ giao diện web của ChannelCue (React + Tailwind, gồm cả Dựng video) là MỘT trang: frontend/build/index.html,
// một tệp HTML nhúng sẵn JS + CSS (đã commit nên bộ cài không cần build giao diện; backend chỉ đọc thư mục đó).
// Chạy từ thư mục gốc: `npm run build:frontend`.
const alias = { "@": path.resolve(import.meta.dirname, "src"), "@shared": path.resolve(import.meta.dirname, "../shared") };
const proxyTo = (target: string, ...prefixes: string[]) => Object.fromEntries(prefixes.map((prefix) => [prefix, target]));
// Cho dev server đọc shared/ và assets nằm ngoài thư mục frontend.
const server = { fs: { allow: [path.resolve(import.meta.dirname, "..")] } };

export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  publicDir: false,
  resolve: { alias },
  build: { outDir: "build", emptyOutDir: false, rollupOptions: { input: "index.html" } },
  // `npm run dev:frontend`: giao diện ở :5173, gọi API của ChannelCue đang chạy ở :8788.
  server: { ...server, proxy: proxyTo("http://127.0.0.1:8788", "/api/", "/channelcue-extension.zip", "/video-studio/", "/chat-hub/") },
});
