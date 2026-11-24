import { route, readJson } from "../router.js";
import fs from "node:fs";
import path from "node:path";
import { id } from "../../core/util.js";
import * as studio from "../../ai/studio.js";
import { MEDIA_DIR } from "../../ai/revid.js";

// Routes /api: studio. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
route("GET", /^\/api\/studio\/catalog$/, async () => studio.catalog());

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

route("POST", /^\/api\/studio\/upload$/, async (req) => studio.uploadRef(await readJson(req)));
route("GET", /^\/api\/studio$/, async () => studio.list());
route("POST", /^\/api\/studio$/, async (req) => studio.create(await readJson(req)));
route("DELETE", /^\/api\/studio\/([\w-]+)$/, async (_r, [x]) => studio.remove(x));
route("GET", /^\/api\/hooks$/, async () => ({ events: studio.EVENTS, hooks: studio.hooks() }));
route("POST", /^\/api\/hooks$/, async (req) => studio.saveHook(await readJson(req)));
route("POST", /^\/api\/hooks\/([\w-]+)\/test$/, async (_r, [x]) => studio.testHook(x));
route("DELETE", /^\/api\/hooks\/([\w-]+)$/, async (_r, [x]) => studio.deleteHook(x));
