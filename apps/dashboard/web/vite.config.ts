import { defineConfig, type UserConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import path from "node:path";

// Một project web, ba bản build từ cùng mã nguồn (npm run build chạy cả ba):
//   mặc định       → ../index.html                        dashboard, chỉ mở trên máy này
//   --mode staff   → ../../chat-hub/admin.html            trang Kênh Chat riêng (/chat-hub/admin)
//   --mode studio  → ../../video-studio/web/studio.*      Dựng video (/video-studio/)
// Hai bản đầu là một tệp HTML nhúng sẵn JS + CSS; server đọc như tệp tĩnh.
const alias = { "@": path.resolve(import.meta.dirname, "src") };
const proxyTo = (target: string, ...prefixes: string[]) => Object.fromEntries(prefixes.map((prefix) => [prefix, target]));

export default defineConfig(({ mode }): UserConfig => {
  if (mode === "studio") return {
    plugins: [react()],
    resolve: { alias },
    // base "./": chạy được cả ở "/" lẫn "/video-studio/".
    base: "./",
    publicDir: false,
    build: {
      outDir: "../../video-studio/web",
      emptyOutDir: false,
      cssCodeSplit: false,
      rollupOptions: {
        input: "studio.html",
        output: { entryFileNames: "studio.js", chunkFileNames: "studio-[name].js", assetFileNames: "studio.[ext]" },
      },
    },
    // `vite --mode studio`: giao diện ở :5173, gọi cầu nối Dựng video đang chạy ở :8791.
    server: { proxy: { "^/(machine|voices|search|schedule|preview|build|jobs|results|files|create|products)": "http://127.0.0.1:8791" } },
  };
  return {
    plugins: [react(), tailwindcss(), viteSingleFile()],
    publicDir: false,
    resolve: { alias },
    build: mode === "staff"
      ? { outDir: "../../chat-hub", emptyOutDir: false, rollupOptions: { input: "admin.html" } }
      : { outDir: "..", emptyOutDir: false, rollupOptions: { input: "index.html" } },
    // `npm run dev`: giao diện ở :5173, gọi API của ChannelCue đang chạy ở :8788.
    server: { proxy: proxyTo("http://127.0.0.1:8788", "/api/", "/channelcue-extension.zip", "/video-studio/", "/chat-hub/") },
  };
});
