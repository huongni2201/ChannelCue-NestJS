// Gộp Kênh Chat và Dựng video vào cùng cổng của ChannelCue: /kenh-chat/... và /dung-video/...
// Hai app giữ nguyên mã, chỉ không tự mở cổng (REVID_GOP=1); Social chuyển request vào server của chúng.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "./store.js";

const APPS = path.join(ROOT, "apps");
process.env.REVID_GOP = "1";
// Đường hầm webhook của Kênh Chat phải trỏ vào cổng chung.
process.env.CONG = String(process.env.PORT || 8788);
// Giữ dữ liệu Kênh Chat ở chỗ cũ nếu máy đã từng cài bản riêng.
const cu = path.join(os.homedir(), ".revidapi", "kenh-chat", "data");
if (!process.env.KENH_DATA && fs.existsSync(cu)) process.env.KENH_DATA = cu;
if (!process.env.KENH_BANG_DIR) { const b = path.join(os.homedir(), ".revidapi", "ung-dung-ban-hang"); if (fs.existsSync(b)) process.env.KENH_BANG_DIR = b; }

const APP = {};
async function nap(ten, tep) {
  if (APP[ten] !== undefined) return APP[ten];
  try { APP[ten] = (await import(pathToFileURL(path.join(APPS, ten, "dist", tep)).href)).server; }
  catch (e) { console.error(`[gop] không nạp được ${ten}:`, e.message); APP[ten] = null; }
  return APP[ten];
}
export const napHet = () => Promise.all([nap("kenh-chat", "server.mjs"), nap("dung-video", "may-chu.mjs")]);

// Trang HTML của app con gọi đường tuyệt đối (/api/...): gắn tiền tố cho fetch/XHR/EventSource và href/src.
const shimJs = (P) => `(()=>{const P=${JSON.stringify(P)},x=u=>{if(u instanceof URL)u=u.href;if(typeof u!=="string")return u;u=u.replace(/^http:\\/\\/(127\\.0\\.0\\.1|localhost):(8790|8791)/,"");return u[0]==="/"&&u[1]!=="/"&&!u.startsWith(P+"/")?P+u:u},f=fetch;window.fetch=(u,o)=>f(x(u),o);const O=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u,...a){return O.call(this,m,x(u),...a)};const E=window.EventSource;if(E)window.EventSource=function(u,o){return new E(x(u),o)};})()`;
const shim = (P) => `<script src="${P}/__gop.js"></script>`;

function boc(res, P) {
  const wh = res.writeHead.bind(res), end = res.end.bind(res), write = res.write.bind(res);
  let html = false, buf = [];
  res.writeHead = (code, a, b) => {
    const h = typeof a === "object" ? a : b || {};
    for (const k of Object.keys(h)) if (/^location$/i.test(k) && String(h[k])[0] === "/" && !String(h[k]).startsWith(P + "/")) h[k] = P + h[k];
    const ct = h["Content-Type"] || h["content-type"] || res.getHeader("content-type") || "";
    html = /text\/html/.test(ct);
    if (html) { delete h["Content-Length"]; delete h["content-length"]; res.removeHeader("content-length"); }
    return typeof a === "object" ? wh(code, h) : wh(code, a, h);
  };
  res.write = (c, ...r) => (html ? (buf.push(Buffer.from(c)), true) : write(c, ...r));
  res.end = (c, ...r) => {
    if (!html) return end(c, ...r);
    if (c && typeof c !== "function") buf.push(Buffer.from(c));
    let s = Buffer.concat(buf).toString("utf8");
    s = s.replace(/(\s(?:href|src|action)=["'])\/(?!\/)/g, `$1${P}/`).replace(/<head[^>]*>/i, (m) => m + shim(P));
    return end(s);
  };
}

/** Trả true nếu request thuộc app con và đã được chuyển đi. */
export async function chuyen(req, res) {
  const u = req.url;
  let ten, P = "", rest = u;
  const m = u.match(/^\/(kenh-chat|dung-video)(\/.*|$)/);
  if (m) { ten = m[1]; P = "/" + ten; rest = m[2] || "/"; }
  // Đường công khai của Kênh Chat (webhook, xác minh tên miền, bảng bán hàng) giữ nguyên địa chỉ.
  else if (/^\/(webhook\/|\.well-known\/kenh-chat|bang\/|bang$|web-widget\.js|zalo_verifier)/.test(u)) ten = "kenh-chat";
  else return false;
  const srv = await nap(ten, ten === "kenh-chat" ? "server.mjs" : "may-chu.mjs");
  if (!srv) return thongBaoThieu(res, ten);
  if (P && rest === "/__gop.js") { res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" }); res.end(shimJs(P)); return true; }
  if (P) { if (rest === "/" && !u.endsWith("/") && req.method === "GET") { res.writeHead(302, { Location: P + "/" }); res.end(); return true; } req.url = rest; boc(res, P); }
  srv.emit("request", req, res);
  return true;
}

/**
 * App con chưa được cài (thư mục `apps/` không tồn tại).
 *
 * Trước đây nhánh này trả 503 kèm một dòng chữ, nên iframe trong tab hiện trang
 * trắng và người dùng tưởng app hỏng. Nay trả 200 + trang giải thích tiếng Việt,
 * chỉ rõ phần nào đã có sẵn trong app này và bấm đi đâu để dùng.
 */
function thongBaoThieu(res, ten) {
  const nhan = ten === "kenh-chat" ? "Kênh Chat đa nền tảng" : "Dựng video";
  const thayThe =
    ten === "kenh-chat"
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
<title>ChannelCue · ${nhan} chưa cài</title>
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
  <h1>${nhan} chưa được cài trong bản này</h1>
  <p class="lead">Đây là một ứng dụng riêng, không nằm trong gói ChannelCue hiện tại.</p>
  <div class="note">Máy chủ tìm thấy đường dẫn <code>apps/${ten}</code> nhưng thư mục đó không có.
  Để dùng phần này, chép ứng dụng vào <code>apps/${ten}</code> rồi tải lại trang.
  Trong lúc đó, các phần tương đương dưới đây đã chạy được ngay:</div>
  <h2>Dùng thay thế</h2>
  <ul>${thayThe.map(([t, d, href]) => `<li><a href="${href}">${t}<span class="d">${d}</span></a></li>`).join("")}</ul>
</div></body></html>`;
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(html);
  return true;
}
