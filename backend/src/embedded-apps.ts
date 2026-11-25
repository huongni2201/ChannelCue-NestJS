// Gộp Kênh Chat và Dựng video vào cùng cổng của ChannelCue: /chat-hub/... và /video-studio/...
// Hai app giữ nguyên mã, chỉ không tự mở cổng (REVID_GOP=1); Social chuyển request vào server của chúng.
import fs from "node:fs";
import { Server } from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "./core/store.js";
import { createLogger, errorMeta } from "./core/logger.js";
import { askWebChat, makeWebMedia, webChatStatus, webMediaStatus, webVideoStatus } from "./ai/webchat/run.js";

const gopLog = createLogger("embedded-apps");

type AppName = "chat-hub" | "video-studio";
type EmbeddedApp = {
  files: string[];   // tính từ thư mục gốc repo; file đầu tiên là điểm vào, các file sau chỉ để kiểm tra build đủ chưa
  server?: Server;
  loading?: Promise<Server | undefined>;
};
const APPS: Record<AppName, EmbeddedApp> = {
  "chat-hub": { files: ["backend/chat-hub/dist/server.mjs", "backend/chat-hub/dist/client/web-widget.js", "frontend/build/admin.html"] },
  "video-studio": { files: ["backend/video-studio/dist/server.mjs", "backend/video-studio/dist/app.mjs", "backend/video-studio/dist/controller.mjs", "backend/video-studio/dist/service.mjs", "backend/video-studio/dist/http.mjs", "backend/video-studio/dist/render-storyboard.mjs", "frontend/build/studio.html", "frontend/build/studio.js", "frontend/build/studio.css"] },
};
process.env.REVID_GOP = "1";
// Đường hầm webhook của Kênh Chat phải trỏ vào cổng chung.
process.env.CONG = String(process.env.PORT || 8788);

async function isReadableFile(file: string) {
  try {
    if (!(await fs.promises.stat(file)).isFile()) return false;
    await fs.promises.access(file, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

async function load(name: AppName) {
  const app = APPS[name];
  if (app.server) return app.server;
  app.loading ??= (async () => {
    const entry = path.join(ROOT, app.files[0]);
    // Kiểm tra trước khi import để có thể nạp lại ngay khi bổ sung file build.
    if (!(await isReadableFile(entry))) {
      gopLog.debug(`Bỏ qua nạp ${name}: chưa có file build`, { entry });
      return;
    }
    gopLog.info(`Đang nạp app con ${name}…`);
    const mod = await import(pathToFileURL(entry).href);
    const { server } = mod;
    if (!(server instanceof Server)) throw new Error("Thiếu HTTP server.");
    if (name === "video-studio" && typeof mod.setWebChatBridge === "function") {
      mod.setWebChatBridge({
        ask: askWebChat,
        status: webChatStatus,
        makeMedia: makeWebMedia,
        mediaStatus: webMediaStatus,
        videoStatus: webVideoStatus,
      });
    }
    app.server = server;
    gopLog.info(`Đã nạp app con ${name}`);
    return server;
  })().catch((e) => {
    gopLog.error(`Không nạp được ${name}`, errorMeta(e));
    return undefined;
  }).finally(() => { app.loading = undefined; });
  return app.loading;
}

export const loadAll = () => Promise.all([load("chat-hub"), load("video-studio")]);

export async function status() {
  void loadAll();
  const entries = await Promise.all(Object.entries(APPS).map(async ([name, app]) => {
    const present = await Promise.all(app.files.map((p) => isReadableFile(path.join(ROOT, p))));
    return [name, { ok: !!app.server && present.every(Boolean) }] as const;
  }));
  return Object.fromEntries(entries);
}

// Cả hai app tự đặt tiền tố cho URL của mình (đường dẫn tương đối / baseURL), nên server chỉ phải sửa header Location của redirect.
function prefixRedirects(res, prefix: string) {
  const writeHead = res.writeHead.bind(res);
  res.writeHead = (code, a, b) => {
    const h = typeof a === "object" ? a : b || {};
    for (const k of Object.keys(h)) if (/^location$/i.test(k) && String(h[k])[0] === "/" && !String(h[k]).startsWith(prefix + "/")) h[k] = prefix + h[k];
    return typeof a === "object" ? writeHead(code, h) : writeHead(code, a, h);
  };
}

/** Trả true nếu request thuộc app con và đã được chuyển đi. */
export async function forward(req, res) {
  const u = req.url;
  let name: AppName, prefix = "", rest = u;
  const m = u.match(/^\/(chat-hub|video-studio)(?=[/?]|$)/);
  if (m) { name = m[1] as AppName; prefix = m[0]; rest = u.slice(prefix.length); }
  // Đường công khai của Kênh Chat (webhook, xác minh tên miền, bảng bán hàng) giữ nguyên địa chỉ.
  else if (/^\/(webhook\/|board\/|board$|web-widget\.js|zalo_verifier)/.test(u)) name = "chat-hub";
  else return false;
  const srv = await load(name);
  if (!srv) return respondNotReady(req, res, name);
  if (prefix) {
    if (!rest.startsWith("/")) {
      rest = "/" + rest;
      if (req.method === "GET") { res.writeHead(302, { Location: prefix + rest }); res.end(); return true; }
    }
    req.url = rest;
    prefixRedirects(res, prefix);
  }
  srv.emit("request", req, res);
  return true;
}

function respondNotReady(req, res, name: AppName) {
  const label = name === "chat-hub" ? "Kênh Chat đa nền tảng" : "Dựng video";
  if (req.method !== "GET" || !req.headers.accept?.includes("text/html")) {
    res.writeHead(503, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ loi: `${label} chưa sẵn sàng.` }));
    return true;
  }
  const alternatives =
    name === "chat-hub"
      ? [
          ["Hộp thư", "Tin nhắn Zalo và bình luận Facebook về chung một chỗ, có gợi ý trả lời bằng AI.", "/inbox/message"],
          ["Tài khoản", "Thêm Zalo / Facebook / TikTok, đồng bộ cookie từ extension.", "/setup/accounts"],
          ["Chăm khách", "Soạn và gửi tin nhắn riêng cho từng khách tiềm năng.", "/inbox/care"],
        ]
      : [
          ["Studio", "Tạo ảnh và video bằng AI trình duyệt đã cấu hình trong Cài đặt.", "/post/write"],
          ["Nghiên cứu", "Dựng kịch bản video remake từ nội dung có sẵn.", "/post/video-lab"],
        ];
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>ChannelCue · ${label} chưa sẵn sàng</title>
<style>
  :root{color-scheme:light dark}
  body{margin:0;font:15px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
       background:#0f1115;color:#e6e8ee;display:flex;min-height:100vh;align-items:center;justify-content:center}
  .box{max-width:560px;padding:32px 28px}
  h1{font-size:19px;margin:0 0 6px}
  p.lead{margin:0 0 20px;color:#9aa3b2}
  .note{background:#1a1f2b;border:1px solid #2a3243;border-radius:10px;padding:12px 14px;margin:0 0 22px;font-size:13.5px;color:#b9c1d0}
  code{background:#252c3a;padding:1px 5px;border-radius:4px;font-size:12.5px}
  h2{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:#7d8698;margin:0 0 10px}
  ul{list-style:none;padding:0;margin:0}
  li{padding:11px 0;border-top:1px solid #232a36}
  li:first-child{border-top:0}
  a{color:#6aa8ff;text-decoration:none;font-weight:600}
  a:hover{text-decoration:underline}
  .d{display:block;color:#9aa3b2;font-size:13px;font-weight:400;margin-top:2px}
</style></head><body><div class="box">
  <h1>${label} chưa sẵn sàng</h1>
  <p class="lead">Kiểm tra kết quả build của <code>apps/${name}</code> và nhật ký máy chủ, sau đó tải lại trang.</p>
  <h2>Dùng thay thế</h2>
  <ul>${alternatives.map(([t, d, href]) => `<li><a href="${href}">${t}<span class="d">${d}</span></a></li>`).join("")}</ul>
</div></body></html>`;
  res.writeHead(503, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(html);
  return true;
}
