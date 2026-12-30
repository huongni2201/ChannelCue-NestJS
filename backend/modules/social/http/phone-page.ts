// Trang mở trên điện thoại qua mã QR: phần duy nhất của Social trả lời request từ Internet.
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { asError } from "../../../infrastructure/errors.js";
import { sendFile } from "../../../infrastructure/send-file.js";
import { flushDb } from "../../../infrastructure/store.js";
import { CHANNEL_LABELS } from "../../../../shared/post-content.js";
import { phoneFile, postOfPhoneLink } from "../social/phone-links.js";
import { markPosted, type Post } from "../social/posts.js";
import { readJson, send } from "./router.js";

/** Đường dẫn được qua cổng chặn Internet. Không ghi đường dẫn này vào log: mã nằm trong đó. */
export const PHONE_PATH = /^\/phone\/([\w-]{32})(?:\/(posted)|\/file\/(\d{1,2}))?$/;
const PRIVATE = { "cache-control": "private, no-store", "referrer-policy": "no-referrer", "x-robots-tag": "noindex", "x-content-type-options": "nosniff" };
const MAX_BODY = 1024;

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function servePhonePage(req: IncomingMessage, res: ServerResponse, pathname: string): boolean {
  const match = PHONE_PATH.exec(pathname);
  if (!match) return false;
  const [, token, posted, index] = match;
  const post = postOfPhoneLink(token);
  if (posted) {
    if (req.method !== "POST") send(res, 405, { error: "không hỗ trợ" }, PRIVATE);
    else if (!post) send(res, 404, { error: "Mã đã hết hạn. Tạo mã mới trên máy tính." }, PRIVATE);
    else void confirmPosted(req, res, post.id);
    return true;
  }
  if (req.method !== "GET") { send(res, 405, "không hỗ trợ", PRIVATE); return true; }
  if (!post) { sendPage(res, 404, "<h1>Mã đã hết hạn</h1><p>Trên máy tính, mở Chờ duyệt và bấm “Gửi sang điện thoại” để lấy mã mới.</p>"); return true; }
  if (index === undefined) { sendPage(res, 200, body(post, token), SCRIPT); return true; }
  const found = phoneFile(post, Number(index));
  if (!found) send(res, 404, "không có tệp", PRIVATE);
  else sendFile(res, found.file, { ...PRIVATE, "content-type": found.type });
  return true;
}

async function confirmPosted(req: IncomingMessage, res: ServerResponse, postId: string) {
  try {
    const { channel } = await readJson(req, MAX_BODY);
    markPosted(postId, channel);
    await flushDb();
    send(res, 200, { ok: true }, PRIVATE);
  } catch (caught) {
    send(res, 400, { error: asError(caught).message }, PRIVATE);
  }
}

function body(post: Post, token: string): string {
  const files = (post.media ?? []).map((_, i) => phoneFile(post, i)).flatMap((file, i) => (file ? [{ ...file, url: `/phone/${token}/file/${i}` }] : []));
  const media = files.map((f, i) => `<figure>${f.type.startsWith("video/")
    ? `<video src="${f.url}" controls playsinline preload="metadata"></video>`
    : `<img src="${f.url}" alt="Ảnh ${i + 1} của bài">`}<a class="button" href="${f.url}" download="${escapeHtml(f.name)}" data-file data-type="${escapeHtml(f.type)}">Tải về</a></figure>`).join("");
  const channels = (post.manual ?? []).map((m) => m.doneAt
    ? `<p class="done">Đã đăng ${CHANNEL_LABELS[m.channel]}</p>`
    : `<button data-posted="${m.channel}" data-label="${CHANNEL_LABELS[m.channel]}">Đã đăng ${CHANNEL_LABELS[m.channel]}</button>`).join("");
  return `<h1>Đăng bài bằng điện thoại</h1>
<h2>1. Nội dung</h2><textarea id="caption" readonly rows="6" aria-label="Nội dung bài">${escapeHtml(post.content ?? "")}</textarea><button id="copy">Chép nội dung</button>
<h2>2. ${files.length > 1 ? "Ảnh" : files[0]?.type.startsWith("video/") ? "Video" : "Ảnh"}</h2><button id="share" class="main" hidden disabled></button><p id="hint">Không thấy nút chia sẻ thì bấm Tải về.</p><div class="files">${media}</div>
<h2>3. Đăng xong</h2><p>Chỉ bấm sau khi bài đã lên.</p>${channels}<p id="status" role="status"></p>`;
}

function sendPage(res: ServerResponse, status: number, content: string, script = "") {
  const nonce = randomBytes(16).toString("base64");
  send(res, status, `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ChannelCue</title><style nonce="${nonce}">${STYLE}</style></head><body><main>${content}</main>${script && `<script nonce="${nonce}">${script}</script>`}</body></html>`, {
    ...PRIVATE,
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": `default-src 'none'; img-src 'self'; media-src 'self'; connect-src 'self'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  });
}

const STYLE = `[hidden]{display:none!important}body{margin:0;background:#f4f6f5;color:#14201a;font:16px/1.5 system-ui,sans-serif}main{max-width:560px;margin:auto;padding:20px 16px 48px}
h1{font-size:22px;margin:0 0 8px}h2{font-size:16px;margin:24px 0 8px}p{margin:8px 0;color:#53615a}
textarea{box-sizing:border-box;width:100%;padding:12px;border:1px solid #d5dcd8;border-radius:10px;background:#fff;color:inherit;font:inherit}
button,.button{box-sizing:border-box;display:block;width:100%;min-height:48px;margin:8px 0;padding:11px;border:1px solid #c6d0ca;border-radius:10px;background:#fff;color:#14201a;font:600 16px/1.5 system-ui,sans-serif;text-align:center;text-decoration:none}
.main{border-color:#15803d;background:#15803d;color:#fff}button:disabled{opacity:.6}button:focus-visible,.button:focus-visible{outline:3px solid #15803d;outline-offset:2px}
figure{margin:0 0 12px}video,img{display:block;width:100%;max-height:60vh;object-fit:contain;border-radius:10px;background:#000}.done{color:#15803d;font-weight:600}`;

// Safari chỉ cho chia sẻ ngay trong cú chạm, nên tệp phải tải xong trước khi nút bật.
const SCRIPT = `
const status = document.getElementById("status"), share = document.getElementById("share"), caption = document.getElementById("caption");
const say = (text) => { status.textContent = text; };
document.getElementById("copy").onclick = async (event) => {
  const button = event.currentTarget;
  try { await navigator.clipboard.writeText(caption.value); button.textContent = "Đã chép"; }
  catch { caption.focus(); caption.select(); button.textContent = "Chưa chép được, giữ vào chữ để chép"; }
};
for (const button of document.querySelectorAll("[data-posted]")) button.onclick = async () => {
  if (!confirm("Bài đã lên " + button.dataset.label + "?")) return;
  button.disabled = true;
  try {
    const res = await fetch(location.pathname + "/posted", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ channel: button.dataset.posted }) });
    if (!res.ok) throw new Error((await res.json()).error);
    const done = document.createElement("p");
    done.className = "done"; done.textContent = "Đã đăng " + button.dataset.label;
    button.replaceWith(done); say("Đã báo về máy tính.");
  } catch (error) { button.disabled = false; say(error.message || "Mất mạng, thử lại."); }
};
const MAX_SHARE = 200 * 1024 * 1024; // giữ cả tệp trong bộ nhớ Safari: lớn hơn thì dùng Tải về
(async () => {
  const links = [...document.querySelectorAll("[data-file]")];
  if (!navigator.canShare || !links.length || !navigator.canShare({ files: links.map((a) => new File(["x"], a.download, { type: a.dataset.type })) })) return;
  const what = links[0].dataset.type.startsWith("video/") ? "video" : "ảnh";
  share.hidden = false; share.textContent = "Đang tải " + what + "…";
  try {
    const files = []; let total = 0;
    for (const a of links) {
      const abort = new AbortController(), res = await fetch(a.href, { signal: abort.signal });
      if (!res.ok) throw new Error("tải lỗi");
      total += Number(res.headers.get("content-length"));
      if (total > MAX_SHARE) { abort.abort(); throw new Error("quá lớn"); }
      files.push(new File([await res.blob()], a.download, { type: a.dataset.type }));
    }
    share.textContent = "Chia sẻ " + what; share.disabled = false;
    document.getElementById("hint").textContent = "Chọn TikTok hoặc Instagram. Không thấy thì lưu vào Ảnh, rồi mở app và chọn " + what + ".";
    share.onclick = async () => { try { await navigator.share({ files }); } catch (error) { if (error.name !== "AbortError") say("Không chia sẻ được, hãy bấm Tải về."); } };
  } catch { share.hidden = true; }
})();
`;
