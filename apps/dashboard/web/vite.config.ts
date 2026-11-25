import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import path from "node:path";

// Hai bản build từ cùng một mã nguồn, mỗi bản ghi một tệp HTML (JS + CSS nhúng sẵn) mà server đọc như tệp tĩnh:
//   mặc định     → ../index.html           (dashboard, chỉ mở trên máy này)
//   --mode staff → ../../chat-hub/admin.html (đăng nhập + Hộp thư/cấu hình Kênh Chat; nhân viên và /chat-hub/admin dùng)
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  publicDir: false,
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  build: mode === "staff"
    ? { outDir: "../../chat-hub", emptyOutDir: false, rollupOptions: { input: "admin.html" } }
    : { outDir: "..", emptyOutDir: false, rollupOptions: { input: "index.html" } },
  // `npm run dev`: giao diện ở :5173, gọi API của ChannelCue đang chạy ở :8788.
  server: { proxy: Object.fromEntries(["/api/", "/channelcue-extension.zip", "/video-studio/", "/chat-hub/"].map((prefix) => [prefix, "http://127.0.0.1:8788"])) },
}));
