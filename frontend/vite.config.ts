import { defineConfig, type UserConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import path from "node:path";

// Toàn bộ giao diện web của ChannelCue (React + Tailwind), ba bản build ghi vào frontend/build (đã commit nên bộ cài
// không cần build giao diện; backend chỉ đọc thư mục đó). Chạy từ thư mục gốc: `npm run build:frontend`.
//   mặc định       → build/index.html          dashboard, chỉ mở trên máy này
//   --mode staff   → build/admin.html          trang Kênh Chat riêng (/chat-hub/admin)
//   --mode studio  → build/studio.{html,js,css}  Dựng video (/video-studio/)
// Hai bản đầu là một tệp HTML nhúng sẵn JS + CSS.
const alias = { "@": path.resolve(import.meta.dirname, "src"), "@shared": path.resolve(import.meta.dirname, "../shared") };
const proxyTo = (target: string, ...prefixes: string[]) => Object.fromEntries(prefixes.map((prefix) => [prefix, target]));
// Cho dev server đọc shared/ và assets nằm ngoài thư mục frontend.
const server = { fs: { allow: [path.resolve(import.meta.dirname, "..")] } };

export default defineConfig(({ mode }): UserConfig => {
  if (mode === "studio") return {
    plugins: [react()],
    resolve: { alias },
    // base "./": chạy được cả ở "/" lẫn "/video-studio/".
    base: "./",
    publicDir: false,
    build: {
      outDir: "build",
      emptyOutDir: false,
      cssCodeSplit: false,
      rollupOptions: {
        input: "studio.html",
        output: { entryFileNames: "studio.js", chunkFileNames: "studio-[name].js", assetFileNames: "studio.[ext]" },
      },
    },
    // `vite --mode studio`: giao diện ở :5173, gọi cầu nối Dựng video đang chạy ở :8791.
    server: { ...server, proxy: { "^/(machine|voices|search|schedule|preview|build|jobs|results|files|create|products)": "http://127.0.0.1:8791" } },
  };
  return {
    plugins: [react(), tailwindcss(), viteSingleFile()],
    publicDir: false,
    resolve: { alias },
    build: { outDir: "build", emptyOutDir: false, rollupOptions: { input: mode === "staff" ? "admin.html" : "index.html" } },
    // `npm run dev:frontend`: giao diện ở :5173, gọi API của ChannelCue đang chạy ở :8788.
    server: { ...server, proxy: proxyTo("http://127.0.0.1:8788", "/api/", "/channelcue-extension.zip", "/video-studio/", "/chat-hub/") },
  };
});
