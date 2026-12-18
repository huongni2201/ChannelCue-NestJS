import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { id, nowIso } from "../../../infrastructure/util.js";
import { http } from "../../../infrastructure/http.js";
import { saveMediaBuffer } from "../../../infrastructure/media.js";
import { makeWebMedia } from "./webchat/run.js";

/** Studio (ảnh/video AI) + Tích hợp (webhook). Mọi lượt tạo đi qua trình duyệt web chat AI đã chọn trong Cài đặt (webchat/run.ts). */
function db() {
  const d = getDb();
  d.studio ||= [];
  d.hooks ||= [];
  return d;
}

export const list = () => db().studio.slice(0, 40);

export function create({ kind = "image", prompt, aspect_ratio }) {
  prompt = String(prompt || "").trim();
  if (!prompt) throw new Error("hãy nhập mô tả");
  const d = db();
  // Mọi lượt dùng chung một profile trình duyệt đăng nhập, nên chạy từng lượt một.
  if (d.studio.some((x) => (x.status === "running" || x.status === "queued") && Date.now() - Date.parse(x.createdAt) < 15 * 60_000)) throw new Error("đang có lượt tạo khác chạy, đợi xong rồi bấm tiếp");
  const j = { id: id("st"), kind, prompt, aspect_ratio, status: "queued", createdAt: nowIso() };
  d.studio.unshift(j); d.studio.length = Math.min(d.studio.length, 100); saveDb();
  (async () => {
    try {
      j.status = "running";
      const what = kind === "video" ? "video" : "ảnh";
      const r = await makeWebMedia(kind === "video" ? "video" : "image", `Hãy tạo một ${what} theo mô tả sau, tỉ lệ khung hình ${aspect_ratio || "1:1"}. Chỉ tạo ${what}, không cần giải thích.\n\n${prompt}`);
      const saved = saveMediaBuffer(r.buf, r.type);
      Object.assign(j, { status: "done", url: saved.url, mediaId: saved.mediaId, model: r.provider, doneAt: nowIso() });
      emit("studio.done", { kind, prompt, url: j.url }).catch(() => {});
    } catch (e) { Object.assign(j, { status: "error", error: e.message }); log("error", `Studio: ${e.message}`); }
    saveDb();
  })();
  return j;
}
export function remove(sid) { const d = db(); d.studio = d.studio.filter((x) => x.id !== sid || x.status === "running"); saveDb(); return { ok: true }; }

/* ------------------------------- webhook ------------------------------- */
export const EVENTS = ["inbox.new", "remarketing.sent", "studio.done", "competitor.viral"];
export const hooks = () => db().hooks;
export function saveHook({ id: hid, url, events, active = true }) {
  if (!/^https?:\/\//.test(url || "")) throw new Error("URL phải bắt đầu bằng http:// hoặc https://");
  const d = db();
  let h = hid && d.hooks.find((x) => x.id === hid);
  if (!h) { h = { id: id("hk"), createdAt: nowIso() }; d.hooks.push(h); }
  Object.assign(h, { url, events: (events || EVENTS).filter((e) => EVENTS.includes(e)), active });
  saveDb(); return h;
}
export function deleteHook(hid) { const d = db(); d.hooks = d.hooks.filter((x) => x.id !== hid); saveDb(); return { ok: true }; }
export async function emit(event, data) {
  for (const h of db().hooks.filter((h) => h.active && h.events.includes(event))) {
    try {
      const r = await http.post(h.url, { event, at: nowIso(), data }, { timeout: 10_000 });
      Object.assign(h, { lastAt: nowIso(), lastStatus: r.status });
    } catch (e) { Object.assign(h, { lastAt: nowIso(), lastStatus: e.message.slice(0, 80) }); }
    saveDb();
  }
}
export const testHook = async (hid) => {
  const h = db().hooks.find((x) => x.id === hid);
  if (!h) throw new Error("không thấy webhook");
  const r = await http.post(h.url, { event: "test", at: nowIso() }, { timeout: 10_000 }).then((r) => r.status, (e) => e.message);
  Object.assign(h, { lastAt: nowIso(), lastStatus: r }); saveDb(); return h;
};
