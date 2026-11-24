// Ảnh và link trong tin nhắn — chạy trên máy khách, không qua máy chủ RevidAPI.
// - Link khách gửi: tải trang ngay ở đây, lấy tiêu đề, mô tả, giá (nếu có) và ~800 chữ đầu,
//   ghép vào tin để AI trả lời được ("cái này còn không shop" + link Shopee).
// - Ảnh khách gửi: tải về thành data URI (≤ 1,5 MB) để AI nhìn được; link Telegram chứa token
//   bot nên luôn tải ở đây chứ không đưa link đi.
// - Ảnh bot gửi: link ảnh (.jpg/.png/.webp) mà AI chép từ tài liệu được tách ra gửi thành ảnh.
import dns from "node:dns/promises";
import net from "node:net";

const LINK_PATTERN = /https?:\/\/[^\s<>"')\]]+/gi;
const IMAGE_EXTENSIONS = /\.(?:jpe?g|png|webp|gif)(?:\?[^\s]*)?$/i;
const MAX_IMAGE_BYTES = 1_500_000;

// Không cho khách dùng bot để gọi vào mạng nội bộ của máy/VPS (127.0.0.1, 192.168.x, 10.x…).
export function isInternalIp(ip) {
  if (net.isIPv6(ip)) return /^(::1?|fc|fd|fe80|::ffff:(127|10|192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))\.)/i.test(ip);
  const [a, b] = ip.split(".").map(Number);
  return a === 127 || a === 10 || a === 0 || (a === 169 && b === 254) || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127);
}

export async function isSafeUrl(url) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return false;
    const addresses = await dns.lookup(u.hostname, { all: true });
    return addresses.length > 0 && !addresses.some((a) => isInternalIp(a.address));
  } catch { return false; }
}

// Tải tối đa `maxBytes` byte; quá thì cắt (trang HTML) hoặc bỏ (ảnh).
async function fetchLimited(url, { maxBytes, timeoutMs = 8000, headers = {} } = {}) {
  let target = url;
  for (let i = 0; i < 4; i++) {   // tự theo chuyển hướng để kiểm từng chặng
    if (!(await isSafeUrl(target))) throw new Error("địa chỉ không hợp lệ");
    const r = await fetch(target, {
      redirect: "manual", signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": "Mozilla/5.0 (ChannelCue)", "Accept-Language": "vi,en;q=0.8", ...headers },
    });
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { target = new URL(r.headers.get("location"), target).href; continue; }
    if (!r.ok) throw new Error("HTTP " + r.status);
    const reader = r.body.getReader();
    const parts = []; let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); size += value.length;
      if (size > maxBytes) { await reader.cancel().catch(() => {}); return { buf: Buffer.concat(parts), contentType: r.headers.get("content-type") || "", truncated: true, url: target }; }
    }
    return { buf: Buffer.concat(parts), contentType: r.headers.get("content-type") || "", truncated: false, url: target };
  }
  throw new Error("chuyển hướng quá nhiều");
}

const decodeEntities = (s) => String(s || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));
const meta = (html, name) => {
  const m = new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${name}["'][^>]*>`, "i").exec(html);
  return m ? decodeEntities(/content=["']([^"']*)["']/i.exec(m[0])?.[1] || "").trim() : "";
};

/** Đọc một link: trả đoạn chữ ngắn mô tả trang, hoặc null nếu không đọc được. */
export async function readLink(url) {
  try {
    const r = await fetchLimited(url, { maxBytes: 600_000 });
    if (/^image\//.test(r.contentType)) return { url, isImage: true };
    if (!/html|text/.test(r.contentType)) return { url, text: `(tệp ${r.contentType.split(";")[0] || "không rõ loại"})` };
    const html = r.buf.toString("utf8");
    const title = meta(html, "og:title") || decodeEntities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || "").trim();
    const description = meta(html, "og:description") || meta(html, "description");
    const price = meta(html, "product:price:amount") || meta(html, "og:price:amount") || meta(html, "price");
    const body = decodeEntities(html.replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ").trim().slice(0, 800);
    const lines = [title && "Tiêu đề: " + title, description && "Mô tả: " + description.slice(0, 400), price && "Giá trên trang: " + price,
                  body && "Nội dung đầu trang: " + body].filter(Boolean);
    return lines.length ? { url: r.url, text: lines.join("\n") } : null;
  } catch { return null; }
}

/** Thêm nội dung các link (tối đa 2) vào tin của khách. Link là ảnh thì trả về để AI nhìn. */
export async function expandLinks(text) {
  const links = [...new Set(String(text || "").match(LINK_PATTERN) || [])].slice(0, 2);
  const extra = []; const images = [];
  for (const page of await Promise.all(links.map(readLink))) {
    if (!page) continue;
    if (page.isImage) { images.push(page.url); continue; }
    extra.push(`[Nội dung link ${page.url}]\n${page.text}`);
  }
  for (const u of links) if (!extra.some((t) => t.includes(u)) && !images.includes(u))
    extra.push(`[Nội dung link ${u}]\n(Không mở được trang này — có thể trang chặn đọc tự động. Hỏi khách tên sản phẩm.)`);
  return { text: extra.length ? text + "\n\n" + extra.join("\n\n") : text, images };
}

/**
 * Tải ảnh thành data URI cho AI. Quá lớn: trả link gốc nếu `keepLink` (CDN công khai của
 * Zalo/Fanpage), còn không thì null. Link có bí mật (Telegram) thì đừng bật `keepLink`.
 */
export async function imageDataUri(url, { headers, keepLink = false } = {}) {
  try {
    const r = await fetchLimited(url, { maxBytes: MAX_IMAGE_BYTES, timeoutMs: 15000, headers });
    if (r.truncated) return keepLink && /^https:/.test(url) ? url : null;
    let kind = r.contentType.split(";")[0].trim();
    if (!/^image\/(png|jpe?g|webp|gif)$/.test(kind)) {
      const head = r.buf;   // CDN Zalo/FB hay trả application/octet-stream — nhận theo chữ ký tệp
      kind = head[0] === 0xff && head[1] === 0xd8 ? "image/jpeg" : head[0] === 0x89 && head[1] === 0x50 ? "image/png"
        : head.slice(8, 12).toString() === "WEBP" ? "image/webp" : head.slice(0, 3).toString() === "GIF" ? "image/gif" : "";
      if (!kind) return null;
    }
    return `data:${kind};base64,${r.buf.toString("base64")}`;
  } catch { return null; }
}

/** Tách link ảnh trong câu trả lời của bot: { text (bỏ các dòng chỉ là link ảnh), images: [url] }. */
export function extractImages(text) {
  const images = [];
  for (const u of String(text || "").match(LINK_PATTERN) || []) if (IMAGE_EXTENSIONS.test(u) && !images.includes(u)) images.push(u);
  if (!images.length) return { text, images };
  // Bỏ link ảnh khỏi chữ; dòng chỉ còn "Ảnh:" / "-" sau khi bỏ thì bỏ cả dòng.
  const cleaned = String(text).split("\n").flatMap((line) => {
    let x = line; for (const u of images) x = x.split(u).join("");
    return x !== line && /^[\s:\-•*]*(?:ảnh|hình)?[\s:\-•*]*$/iu.test(x) ? [] : [x.trimEnd()];
  }).join("\n").trim();
  return { text: cleaned, images: images.slice(0, 4) };
}

/** Tải ảnh để bot gửi đi (≤ 5 MB): { buf, contentType, name } hoặc null. */
export async function downloadImage(url) {
  try {
    const r = await fetchLimited(url, { maxBytes: 5_000_000, timeoutMs: 15000 });
    if (r.truncated || !r.buf.length) return null;
    const extension = (/\.(jpe?g|png|webp|gif)/i.exec(new URL(r.url).pathname)?.[1] || "jpg").toLowerCase();
    return { buf: r.buf, contentType: r.contentType.split(";")[0] || "image/" + extension, name: "anh." + extension };
  } catch { return null; }
}
