// Gộp Kênh Chat và Dựng video vào cùng cổng của ChannelCue: /kenh-chat/... và /dung-video/...
// Hai app giữ nguyên mã, chỉ không tự mở cổng (REVID_GOP=1); Social chuyển request vào server của chúng.
import fs from "node:fs";
import { Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "./core/store.js";

type AppName = "kenh-chat" | "dung-video";
type EmbeddedApp = {
  files: string[];   // file đầu tiên là điểm vào, các file sau chỉ để kiểm tra build đủ chưa
  server?: Server;
  loading?: Promise<Server | undefined>;
};
const APPS: Record<AppName, EmbeddedApp> = {
  "kenh-chat": { files: ["dist/server.mjs", "quan-tri.html", "dist/client/web-widget.js"] },
  "dung-video": { files: ["dist/server.mjs", "dist/http.mjs", "dist/make-video.mjs", "dist/client/trang.js", "trang/web.html", "trang/web.js", "trang/web.css", "trang/trang.css"] },
};
process.env.REVID_GOP = "1";
// Đường hầm webhook của Kênh Chat phải trỏ vào cổng chung.
process.env.CONG = String(process.env.PORT || 8788);
// Giữ dữ liệu Kênh Chat ở chỗ cũ nếu máy đã từng cài bản riêng.
const legacyDataDir = path.join(os.homedir(), ".revidapi", "kenh-chat", "data");
if (!process.env.KENH_DATA && fs.existsSync(legacyDataDir)) process.env.KENH_DATA = legacyDataDir;
if (!process.env.KENH_BANG_DIR) { const dir = path.join(os.homedir(), ".revidapi", "ung-dung-ban-hang"); if (fs.existsSync(dir)) process.env.KENH_BANG_DIR = dir; }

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
    const entry = path.join(ROOT, "apps", name, app.files[0]);
    // Kiểm tra trước khi import để có thể nạp lại ngay khi bổ sung file build.
    if (!(await isReadableFile(entry))) return;
    const { server } = await import(pathToFileURL(entry).href);
    if (!(server instanceof Server)) throw new Error("Thiếu HTTP server.");
    app.server = server;
    return server;
  })().catch((e) => {
    console.error(`[gop] không nạp được ${name}:`, e.message);
    return undefined;
  }).finally(() => { app.loading = undefined; });
  return app.loading;
}

export const loadAll = () => Promise.all([load("kenh-chat"), load("dung-video")]);

export async function status() {
  void loadAll();
  const entries = await Promise.all(Object.entries(APPS).map(async ([name, app]) => {
    const present = await Promise.all(app.files.map((p) => isReadableFile(path.join(ROOT, "apps", name, p))));
    return [name, { ok: !!app.server && present.every(Boolean) }] as const;
  }));
  return Object.fromEntries(entries);
}

// Trang HTML của app con gọi đường tuyệt đối (/api/...): gắn tiền tố cho fetch/XHR/EventSource và href/src.
const shimJs = (prefix) => `(()=>{const P=${JSON.stringify(prefix)},x=u=>{if(u instanceof URL)u=u.href;if(typeof u!=="string")return u;u=u.replace(/^http:\\/\\/(127\\.0\\.0\\.1|localhost):(8790|8791)/,"");return u[0]==="/"&&u[1]!=="/"&&!u.startsWith(P+"/")?P+u:u},f=fetch;window.fetch=(u,o)=>f(x(u),o);const O=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u,...a){return O.call(this,m,x(u),...a)};const E=window.EventSource;if(E)window.EventSource=function(u,o){return new E(x(u),o)};})()`;
const shim = (prefix) => `<script src="${prefix}/__gop.js"></script>`;

// Bọc res của app con: thêm tiền tố vào Location và href/src/action trong HTML, chèn shim vào <head>.
function wrapResponse(res, prefix) {
  const writeHead = res.writeHead.bind(res), end = res.end.bind(res), write = res.write.bind(res);
  let html = false, chunks = [];
  res.writeHead = (code, a, b) => {
    const h = typeof a === "object" ? a : b || {};
    for (const k of Object.keys(h)) if (/^location$/i.test(k) && String(h[k])[0] === "/" && !String(h[k]).startsWith(prefix + "/")) h[k] = prefix + h[k];
    const ct = h["Content-Type"] || h["content-type"] || res.getHeader("content-type") || "";
    html = /text\/html/.test(ct);
    if (html) { delete h["Content-Length"]; delete h["content-length"]; res.removeHeader("content-length"); }
    return typeof a === "object" ? writeHead(code, h) : writeHead(code, a, h);
  };
  res.write = (c, ...r) => (html ? (chunks.push(Buffer.from(c)), true) : write(c, ...r));
  res.end = (c, ...r) => {
    if (!html) return end(c, ...r);
    if (c && typeof c !== "function") chunks.push(Buffer.from(c));
    let body = Buffer.concat(chunks).toString("utf8");
    body = body.replace(/(\s(?:href|src|action)=["'])\/(?!\/)/g, `$1${prefix}/`).replace(/<head[^>]*>/i, (m) => m + shim(prefix));
    return end(body);
  };
}

/** Trả true nếu request thuộc app con và đã được chuyển đi. */
export async function forward(req, res) {
  const u = req.url;
  let name: AppName, prefix = "", rest = u;
  const m = u.match(/^\/(kenh-chat|dung-video)(\/.*|$)/);
  if (m) { name = m[1] as AppName; prefix = "/" + name; rest = m[2] || "/"; }
  // Đường công khai của Kênh Chat (webhook, xác minh tên miền, bảng bán hàng) giữ nguyên địa chỉ.
  else if (/^\/(webhook\/|\.well-known\/kenh-chat|bang\/|bang$|web-widget\.js|zalo_verifier)/.test(u)) name = "kenh-chat";
  else return false;
  const srv = await load(name);
  if (!srv) return respondNotReady(req, res, name);
  if (prefix && rest === "/__gop.js") { res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" }); res.end(shimJs(prefix)); return true; }
  if (prefix) { if (rest === "/" && !u.endsWith("/") && req.method === "GET") { res.writeHead(302, { Location: prefix + "/" }); res.end(); return true; } req.url = rest; wrapResponse(res, prefix); }
  srv.emit("request", req, res);
  return true;
}

function respondNotReady(req, res, name: AppName) {
  const label = name === "kenh-chat" ? "Kênh Chat đa nền tảng" : "Dựng video";
  if (req.method !== "GET" || !req.headers.accept?.includes("text/html")) {
    res.writeHead(503, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ loi: `${label} chưa sẵn sàng.` }));
    return true;
  }
  const alternatives =
    name === "kenh-chat"
      ? [
          ["Hộp thư", "Tin nhắn Zalo và bình luận Facebook về chung một chỗ, có gợi ý trả lời bằng AI.", "#inbox"],
          ["Tài khoản", "Thêm Zalo / Facebook / TikTok, đồng bộ cookie từ extension.", "#accounts"],
          ["Chăm khách", "Soạn và gửi tin nhắn riêng cho từng khách tiềm năng.", "#chamkhach"],
        ]
      : [
          ["Studio", "Tạo ảnh và video bằng RevidAPI (nano-banana, muse-video…).", "#jv-write"],
          ["Nghiên cứu", "Dựng kịch bản video remake từ nội dung có sẵn.", "#lab-video"],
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
