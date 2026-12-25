import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { DATA_DIR } from "./store.js";
import { id } from "./util.js";

/** Thư mục lưu ảnh/video cục bộ dùng chung cho Studio, bài đăng, chiến dịch và Trợ lý AI. */
export const MEDIA_DIR = path.join(DATA_DIR, "media");

/** Đường dẫn tương đối của ảnh chụp để dashboard mở (Windows dùng "\\" nên không cắt chuỗi theo "/data/"). */
export const shotPath = (file: unknown) => (file ? `shots/${path.basename(String(file))}` : "");

export function saveMediaBuffer(buf: Buffer, mimeType: string) {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  const ext = /webm/i.test(mimeType)
    ? "webm"
    : /mp4|video|quicktime|mov/i.test(mimeType)
      ? "mp4"
      : /jpe?g/i.test(mimeType)
        ? "jpg"
        : /webp/i.test(mimeType)
          ? "webp"
          : "png";
  const mediaId = `${id("m")}.${ext}`;
  fs.writeFileSync(path.join(MEDIA_DIR, mediaId), buf);
  return {
    mediaId,
    url: `/media/${mediaId}`,
    type: ext === "mp4" ? "video/mp4" : ext === "webm" ? "video/webm" : `image/${ext === "jpg" ? "jpeg" : ext}`,
    bytes: buf.length,
  };
}

/** Ảnh/video dạng data URL → tệp trong MEDIA_DIR, trả đường dẫn; không phải thì null. Cùng nội dung dùng chung một tệp. */
export function storeDataUrl(dataUrl: string): string | null {
  const head = /^data:(?:image|video)\/([\w.+-]+);base64,/.exec(dataUrl);
  if (!head) return null;
  const buf = Buffer.from(dataUrl.slice(head[0].length), "base64");
  const sub = head[1].toLowerCase();
  const ext = ({ jpeg: "jpg", quicktime: "mov" } as Record<string, string>)[sub] ?? sub.replace(/[^a-z0-9]/g, "");
  const name = `post-${createHash("sha256").update(buf).digest("hex").slice(0, 32)}.${ext}`;
  const file = path.join(MEDIA_DIR, name);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
    // Ghi xong hẳn rồi mới đổi tên: DB sắp bỏ bản base64, tệp dở dang là mất ảnh.
    const fd = fs.openSync(file + ".part", "w");
    try { fs.writeFileSync(fd, buf); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(file + ".part", file);
  }
  return `/media/${name}`;
}

export function mediaToAttachment(mediaId: string) {
  if (!/^[\w.-]+$/.test(mediaId)) throw new Error(`media_id không hợp lệ: ${mediaId}`);
  const file = path.join(MEDIA_DIR, mediaId);
  if (!fs.existsSync(file)) throw new Error(`không tìm thấy media ${mediaId}`);
  const ext = path.extname(file).slice(1).toLowerCase();
  const type = ext === "mp4" ? "video/mp4" : ext === "webm" ? "video/webm" : `image/${ext === "jpg" ? "jpeg" : ext}`;
  return { name: mediaId, type, dataUrl: `data:${type};base64,${fs.readFileSync(file).toString("base64")}` };
}
