import { route, readJson } from "../router.js";
import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { id } from "../../../../infrastructure/util.js";
import * as studio from "../../ai/studio.js";
import { MEDIA_DIR } from "../../../../infrastructure/media.js";

// Routes /api: studio. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
route("POST", /^\/api\/media\/upload$/, async (req) => {
  const { dataUrl } = await readJson(req);
  const m = /^data:(?:image|video)\/(png|jpe?g|webp|mp4);base64,(.+)$/.exec(dataUrl || "");
  if (!m) throw new Error("chỉ nhận ảnh PNG, JPG, WEBP hoặc video MP4");
  const buf = Buffer.from(m[2], "base64");
  if (m[1] === "mp4" ? buf.length > 45e6 : buf.length > 15e6) throw new Error(m[1] === "mp4" ? "video quá 45MB" : "ảnh quá 15MB");
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  const name = `${id("up")}.${m[1] === "jpeg" ? "jpg" : m[1]}`;
  fs.writeFileSync(path.join(MEDIA_DIR, name), buf);
  return { url: `/media/${name}` };
});

const FILE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };
const MAX_FILE_BYTES = 500 * 1024 * 1024;

// Tệp thô ghi thẳng xuống đĩa: video dài không qua JSON base64. Tên `post-` để bài thôi dùng thì tệp được dọn.
route("POST", /^\/api\/media\/file$/, async (req) => {
  const type = String(req.headers["content-type"] || "").split(";")[0].trim();
  const ext = Object.hasOwn(FILE_TYPES, type) ? FILE_TYPES[type] : "";
  if (!ext) throw new Error("chỉ nhận ảnh PNG, JPG, WEBP hoặc video MP4, MOV, WEBM");
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  const name = `${id("post-up")}.${ext}`;
  const file = path.join(MEDIA_DIR, name);
  let size = 0;
  try {
    await pipeline(req, async function* (chunks: AsyncIterable<Buffer>) {
      for await (const chunk of chunks) {
        size += chunk.length;
        if (size > MAX_FILE_BYTES) throw new Error("tệp quá 500MB");
        yield chunk;
      }
      if (!size) throw new Error("tệp đang trống");
    }, fs.createWriteStream(file));
  } catch (caught) {
    fs.rmSync(file, { force: true });
    throw caught;
  }
  return { url: `/media/${name}`, type };
});

route("GET", /^\/api\/studio$/, async () => studio.list());
route("POST", /^\/api\/studio$/, async (req) => studio.create(await readJson(req)));
route("DELETE", /^\/api\/studio\/([\w-]+)$/, async (_r, [x]) => studio.remove(x));
route("GET", /^\/api\/hooks$/, async () => ({ events: studio.EVENTS, hooks: studio.hooks() }));
route("POST", /^\/api\/hooks$/, async (req) => studio.saveHook(await readJson(req)));
route("POST", /^\/api\/hooks\/([\w-]+)\/test$/, async (_r, [x]) => studio.testHook(x));
route("DELETE", /^\/api\/hooks\/([\w-]+)$/, async (_r, [x]) => studio.deleteHook(x));
