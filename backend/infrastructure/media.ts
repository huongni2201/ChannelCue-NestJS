import fs from "node:fs";
import path from "node:path";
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

export function mediaToAttachment(mediaId: string) {
  if (!/^[\w.-]+$/.test(mediaId)) throw new Error(`media_id không hợp lệ: ${mediaId}`);
  const file = path.join(MEDIA_DIR, mediaId);
  if (!fs.existsSync(file)) throw new Error(`không tìm thấy media ${mediaId}`);
  const ext = path.extname(file).slice(1).toLowerCase();
  const type = ext === "mp4" ? "video/mp4" : ext === "webm" ? "video/webm" : `image/${ext === "jpg" ? "jpeg" : ext}`;
  return { name: mediaId, type, dataUrl: `data:${type};base64,${fs.readFileSync(file).toString("base64")}` };
}
