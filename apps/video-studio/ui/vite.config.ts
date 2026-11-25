import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Ghi studio.html + studio.js + studio.css vào ../web. Đường dẫn tương đối (base "./") để chạy được cả ở "/" lẫn "/video-studio/".
export default defineConfig({
  plugins: [react()],
  base: "./",
  publicDir: false,
  build: {
    outDir: "../web",
    emptyOutDir: false,
    cssCodeSplit: false,
    rollupOptions: {
      input: "studio.html",
      output: { entryFileNames: "studio.js", chunkFileNames: "studio-[name].js", assetFileNames: "studio.[ext]" },
    },
  },
  // `npm run dev`: giao diện ở :5173, gọi cầu nối đang chạy ở :8791.
  server: { proxy: { "^/(machine|voices|search|schedule|preview|build|jobs|results|files|create|products)": "http://127.0.0.1:8791" } },
});
