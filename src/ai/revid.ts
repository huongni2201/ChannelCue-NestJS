import fs from "node:fs";
import path from "node:path";
import { ROOT, getDb } from "../core/store.js";
import { id } from "../core/util.js";
import { http } from "../core/http.js";

/**
 * RevidAPI client. Hai cổng, đo bằng API thật ngày 2026-11-17:
 *
 *  1. `https://revidapi.com/v1` — CỔNG BÁN (mặc định, key hiện tại mở được):
 *     GET /models · /chat/models · /video/models · /account
 *     POST /chat/completions · /images/generations · /video/generate · /upload/media
 *     GET  /images/jobs/{id} · /video/jobs/{id}
 *
 *  2. `https://ai.revidapi.com/v1` — cổng NGUỒN (upstream). Cùng đường dẫn sinh
 *     nội dung nhưng đòi key KHÁC định dạng: mọi lời gọi trả
 *     `401 {"detail":"Invalid API key format"}` với key bán. Vì vậy cổng này chỉ
 *     dùng khi khách có key nguồn, qua biến môi trường `REVIDAPI_AI_BASE`
 *     (+ `REVIDAPI_AI_KEY` nếu key nguồn khác key bán).
 *
 * Sinh nội dung là BẤT ĐỒNG BỘ: gửi một lần → job_id → poll /jobs/{id}.
 * Lệnh gửi KHÔNG bao giờ thử lại, nên mạng chập chờn không thể tính tiền hai lần.
 */
export const MEDIA_DIR = path.join(ROOT, "data", "media");

export const BASE = "https://revidapi.com/v1";
export const AI_BASE_DEFAULT = "https://ai.revidapi.com/v1";

function readKeyFile() {
  try { return fs.readFileSync(path.join(process.env.HOME || "", ".revidapi", "khoa"), "utf8").trim(); } catch { return ""; }
}

/**
 * Hai cổng dùng ĐƯỜNG DẪN KHÁC NHAU cho cùng một việc. Đo bằng API thật
 * (401 = có đường dẫn nhưng sai key, 404 = không có đường dẫn):
 *
 *   việc        | cổng bán revidapi.com/v1      | cổng nguồn ai.revidapi.com/v1
 *   ------------|--------------------------------|-------------------------------
 *   tạo ảnh     | POST /images/generations       | POST /image/generate
 *   tạo video   | POST /video/generate           | POST /video/generate
 *   poll job    | GET  /images|video/jobs/{id}   | GET  /jobs/{id}
 *   chat        | POST /chat/completions         | POST /chat/completions
 *   danh mục    | GET  /models, /chat/models     | GET  /models
 *   số dư       | GET  /account                  | (không có)
 */
export const PATHS = {
  sale: {
    image: "/images/generations",
    video: "/video/generate",
    job: (kind, jid) => `/${kind === "image" ? "images" : "video"}/jobs/${encodeURIComponent(jid)}`,
    chat: "/chat/completions",
    models: "/models",
    account: "/account",
  },
  ai: {
    image: "/image/generate",
    video: "/video/generate",
    job: (_kind, jid) => `/jobs/${encodeURIComponent(jid)}`,
    chat: "/chat/completions",
    models: "/models",
    account: null,
  },
};

/**
 * Đường dẫn cho cổng đang thực sự dùng (không đụng `path` của node:path).
 *
 * `mediaKind` ("image" | "video") chỉ có ý nghĩa khi `kind === "job"`: cổng bán
 * tách hai hàng đợi `/images/jobs/{id}` và `/video/jobs/{id}`. Bỏ sót tham số
 * này thì poll video sẽ gọi nhầm hàng đợi ảnh và job không bao giờ xong.
 */
export function endpointPath(port, kind, jobId, mediaKind = "video") {
  const t = PATHS[port] || PATHS.sale;
  if (kind === "job") return t.job(mediaKind, jobId);
  return t[kind] ?? null;
}

/** Cổng sẽ dùng cho lời gọi sinh nội dung: "ai" khi có cấu hình, ngược lại "sale". */
export function port() {
  return aiBase() ? "ai" : "sale";
}

/** Cổng AI đang cấu hình. Rỗng = dùng chung cổng bán (một cổng, một key). */
export function aiBase() {
  const raw = (process.env.REVIDAPI_AI_BASE || "").trim().replace(/\/+$/, "");
  return raw && raw !== BASE ? raw : "";
}

export function creds() {
  const s = getDb().settings;
  const key = (s.revidapiKey || readKeyFile() || process.env.REVIDAPI_KEY || "").trim();
  const ai = aiBase();
  return {
    key,
    base: BASE,
    aiBase: ai,
    // Key nguồn riêng nếu có; thiếu thì dùng chung key bán.
    aiKey: (process.env.REVIDAPI_AI_KEY || "").trim() || key,
    keySource: s.revidapiKey ? "cài đặt" : readKeyFile() ? "~/.revidapi/khoa" : process.env.REVIDAPI_KEY ? "biến môi trường" : "",
  };
}

/**
 * Cảnh báo một lần cho mỗi cổng khi cổng AI cấu hình sai key, để log không ngập.
 */
const warned = new Set();
function warnOnce(tag, msg) {
  if (warned.has(tag)) return;
  warned.add(tag);
  console.warn(`[revid] ${msg}`);
}

async function req(method, p, body, { timeout = 60_000, retry = method === "GET", port = "sale" } = {}) {
  const c = creds();
  if (!c.key) throw new Error("chưa có RevidAPI key (vào Cài đặt để nhập)");
  // Cổng AI chỉ dùng khi có cấu hình; ngược lại mọi thứ đi cổng bán.
  const useAi = port === "ai" && !!c.aiBase;
  const base = useAi ? c.aiBase : c.base;
  const key = useAi ? c.aiKey : c.key;
  for (let attempt = 0; ; attempt++) {
        try {
      const r = await http.request({
        url: base + p, method, timeout, responseType: "text",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
        data: body ? JSON.stringify(body) : undefined,
      });
      const text: string = r.data;
      // Cổng AI cấu hình mà key không đúng định dạng nguồn → tự quay về cổng bán
      // thay vì làm hỏng cả luồng sinh nội dung. Chỉ một lần, có cảnh báo.
      if (useAi && r.status === 401 && /invalid api key/i.test(text) && attempt === 0) {
        warnOnce("ai401", `cổng AI ${c.aiBase} từ chối key (401 Invalid API key format) — dùng lại ${c.base}. `
          + "Đặt REVIDAPI_AI_KEY bằng key nguồn nếu muốn dùng cổng AI.");
        return req(method, p, body, { timeout, retry, port: "sale" });
      }
      // 402 KHÔNG chỉ là "hết tiền". Đo thật 2026-11-17: tài khoản còn 2.755
      // credit nhưng vẫn 402 vì hết 10 lượt hỏi MIỄN PHÍ. Phải đọc thân lỗi của
      // server để người vận hành biết sửa gì, thay vì báo sai là hết số dư.
      if (r.status === 402) {
        let msg = "hết số dư RevidAPI (402)";
        let freeTier = false;
        try {
          const j = JSON.parse(text || "{}");
          const m = j.error?.message || j.message || j.detail;
          if (m) msg = m;
          freeTier = /free_tier|miễn phí|lượt hỏi/i.test(String(m || "") + " " + String(j.error?.type || ""));
        } catch { /* thân lỗi không phải JSON: giữ câu mặc định */ }
        throw Object.assign(new Error(msg), { fatal: true, status: 402, freeTier });
      }
      if (r.status >= 400) {
        if (retry && attempt < 3 && (r.status === 429 || r.status >= 500)) { await new Promise((s) => setTimeout(s, 2000 * (attempt + 1))); continue; }
        throw new Error(`RevidAPI ${r.status} ${p}: ${text.slice(0, 300)}`);
      }
      return text ? JSON.parse(text) : {};
    } catch (err) {
      if (retry && attempt < 3 && err.name !== "Error") { await new Promise((s) => setTimeout(s, 2000 * (attempt + 1))); continue; }
      throw err;
    }
  }
}

/** Gọi thẳng một endpoint /v1 (search, crawl, download…). */
export const api = (method, p, body, opts) => req(method, p, body, opts);

export const balance = async () => Number((await req("GET", "/account")).credits ?? NaN);
export const chatModels = async () => (await req("GET", "/chat/models")).data || [];

let modelsCache = null;
export async function models() {
  if (modelsCache && Date.now() - modelsCache.at < 10 * 60_000) return modelsCache.list;
  const j = await req("GET", "/models"); const list = j.models || j.data || [];
  modelsCache = { at: Date.now(), list };
  return list;
}

/** OpenAI-style chat. Returns { text, credits }. (The API rejects extra fields like tools/max_tokens.) */
export async function chat(messages, model) {
  // Không truyền model thì tự chọn theo danh mục live (rẻ nhất / miễn phí).
  // Trước đây hàm này gửi thẳng `undefined` và server trả 404 "Không bán model
  // None" — người gọi buộc phải tự resolve, dễ quên.
  if (!model) model = await (await import("./models.js")).matchChat(null);
  try {
    return await chatOnce(messages, model);
  } catch (err) {
    // Hết lượt miễn phí mà vẫn còn credit → tự dùng model trả phí RẺ NHẤT.
    // Không âm thầm: trả về `switchedFrom` để UI/agent nói rõ đã đổi model.
    if (!err.freeTier) throw err;
    const M = await import("./models.js");
    M.noteFreeTierExhausted();
    const fallback = await M.cheapestPaidChat();
    if (!fallback || fallback === model) throw err;
    const r = await chatOnce(messages, fallback);
    return { ...r, switchedFrom: model, switchReason: err.message };
  }
}

async function chatOnce(messages, model) {
  const j = await req("POST", endpointPath(port(), "chat"), { model, messages }, { timeout: 180_000, retry: false, port: port() });
  return { text: j.choices?.[0]?.message?.content || "", credits: Number(j.x_credits_charged || 0), balance: j.x_remaining_balance, model };
}

function resultUrl(job) {
  const d = job.data;
  if (Array.isArray(d) && d[0]?.url) return d[0].url;
  const r = job.result;
  if (typeof r === "string") return r;
  if (Array.isArray(r) && r.length) return typeof r[0] === "string" ? r[0] : r[0].url;
  if (r && typeof r === "object") return r.url || r.video_url || r.image_url || r.audio_url;
  return job.url || job.video_url || job.image_url || null;
}

async function poll(jobId, { maxMs, onTick, shouldStop, kind = "video" }) {
  const end = Date.now() + maxMs;
  while (Date.now() < end) {
    if (shouldStop?.()) throw new Error("đã dừng");
    const pg = port();
    const j = await req("GET", endpointPath(pg, "job", jobId, kind), null, { port: pg });
    const st = String(j.status || "").toLowerCase();
    onTick?.(st, j.progress);
    if (["completed", "succeeded", "success", "done"].includes(st)) return j;
    if (["failed", "error", "cancelled", "canceled"].includes(st)) throw new Error(`job ${jobId} lỗi: ${JSON.stringify(j.error || j).slice(0, 300)}`);
    await new Promise((s) => setTimeout(s, 5000));
  }
  throw new Error(`job ${jobId} quá ${Math.round(maxMs / 60000)} phút chưa xong`);
}

/** Download a result into data/media so posts can attach it. Returns { mediaId, file, url, type }. */
async function save(url, ext) {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  const r = await http.get(url, { timeout: 300_000, responseType: "arraybuffer" });
  if (r.status >= 400) throw new Error(`tải kết quả lỗi ${r.status}`);
  const buf = Buffer.from(r.data);
  const ct = r.headers["content-type"] || "";
  const e = /png/.test(ct) ? "png" : /jpe?g/.test(ct) ? "jpg" : /webp/.test(ct) ? "webp" : /mp4|video/.test(ct) ? "mp4" : ext;
  const name = `${id("m")}.${e}`;
  fs.writeFileSync(path.join(MEDIA_DIR, name), buf);
  return { mediaId: name, url: `/media/${name}`, sourceUrl: url, type: e === "mp4" ? "video/mp4" : `image/${e === "jpg" ? "jpeg" : e}`, bytes: buf.length };
}

/**
 * Model mặc định KHÔNG hard-code — luôn lấy từ danh mục live (src/ai/models.js).
 * Import động để tránh vòng lặp import models.js ↔ revid.js.
 */
async function resolveModel(kind, model) {
  const M = await import("./models.js");
  const id = kind === "image" ? await M.matchImage(model) : await M.matchVideo(model);
  if (!id) throw new Error(`chưa xác định được model ${kind} (danh mục trống?)`);
  return id;
}

export async function generateImage({ prompt, model, aspect_ratio = "1:1", img_url }, opts = {}) {
  model = await resolveModel("image", model);
  const M = await import("./models.js");
  const price = await M.priceImage(model);
  if (price?.credits != null) await M.assertAffordable(price.credits, `ảnh ${model}`);
  const body = { prompt, model, aspect_ratio };
  if (img_url) body.img_url = img_url;
  const j = await req("POST", endpointPath(port(), "image"), body, { timeout: 120_000, retry: false, port: port() });
  const jobId = j.job_id || j.id;
  const done = resultUrl(j) ? j : jobId ? await poll(jobId, { maxMs: 6 * 60_000, kind: "image", ...opts }) : j;
  const url = resultUrl(done);
  if (!url) throw new Error("không lấy được link ảnh từ kết quả");
  return { jobId, model, credits: price?.credits ?? null, ...(await save(url, "png")) };
}

export async function generateVideo({ prompt, model, duration, aspect_ratio = "9:16", img_url, audio }, opts = {}) {
  model = await resolveModel("video", model);
  // Thời lượng phải là giá trị CÓ THẬT trong bảng giá — không làm tròn im lặng.
  const M = await import("./models.js");
  const price = await M.priceVideo(model, { duration, audio: !!audio });
  const dur = price?.duration ?? duration;
  const body = { prompt, model };
  if (dur != null) body.duration = Number(dur);
  if (aspect_ratio) body.aspect_ratio = aspect_ratio;
  if (img_url) body.img_url = img_url;
  if (audio !== undefined) body.audio = !!audio;
  // Chặn trước khi tiêu tiền: ước tính giá đã biết thì phải đủ số dư.
  if (price?.credits != null) await M.assertAffordable(price.credits, `video ${model}`).catch((e) => { throw e; });
  const j = await req("POST", endpointPath(port(), "video"), body, { timeout: 120_000, retry: false, port: port() });
  const jobId = j.job_id || j.id;
  const done = await poll(jobId, { maxMs: 20 * 60_000, ...opts });
  const url = resultUrl(done);
  if (!url) throw new Error("không lấy được link video từ kết quả");
  return { jobId, model, duration: dur, credits: price?.credits ?? null, ...(await save(url, "mp4")) };
}

/** Tải file lên revidapi (0 credit), trả URL công khai dùng làm img_url. */
export async function upload(buf, type = "image/png") {
  const { key } = creds();
  const r = await http.post(BASE + "/upload/media", buf, { headers: { Authorization: `Bearer ${key}`, "Content-Type": type }, timeout: 120_000 });
  const j = typeof r.data === "object" && r.data ? r.data : {};
  if (r.status >= 400 || !j.url) throw new Error(`tải lên lỗi ${r.status}: ${j.error?.message || j.message || ""}`);
  return j.url;
}

export function mediaToAttachment(mediaId) {
  if (!/^[\w.-]+$/.test(mediaId)) throw new Error(`media_id không hợp lệ: ${mediaId}`);
  const file = path.join(MEDIA_DIR, mediaId);
  if (!fs.existsSync(file)) throw new Error(`không tìm thấy media ${mediaId}`);
  const ext = path.extname(file).slice(1);
  const type = ext === "mp4" ? "video/mp4" : `image/${ext === "jpg" ? "jpeg" : ext}`;
  return { name: mediaId, type, dataUrl: `data:${type};base64,${fs.readFileSync(file).toString("base64")}` };
}

/**
 * Dò hai cổng bằng key hiện tại và nói rõ cổng nào dùng được.
 * Dùng cho route /api/revid/gateways và cho chính người vận hành.
 * Không tốn credit: chỉ GET /models + /account, và một POST rỗng vào
 * /image/generate (bị từ chối trước khi trừ tiền vì thiếu `model`).
 */
export async function gateways(timeout = 12_000) {
  const c = creds();
  if (!c.key) return { key: false, note: "chưa có key", ports: [] };
  const probes = [
    { port: "sale", label: "Cổng bán", base: c.base, key: c.key },
    { port: "ai", label: "Cổng nguồn (AI)", base: c.aiBase || AI_BASE_DEFAULT, key: c.aiKey },
  ];
  const out = [];
  for (const p of probes) {
    const row = { port: p.port, label: p.label, base: p.base, configured: p.port === "sale" || !!c.aiBase, checks: {} };
    const tbl = PATHS[p.port] || PATHS.sale;
    const list = [["models", tbl.models, {}], ["account", tbl.account, {}],
                  ["image", tbl.image, { method: "POST", body: "{}" }],
                  ["video", tbl.video, { method: "POST", body: "{}" }]];
    for (const [name, rel, init] of list) {
      if (!rel) { row.checks[name] = { status: null, ok: false, message: "cổng này không có đường dẫn" }; continue; }
      try {
        const r = await http.request({
          url: p.base + rel, method: init.method || "GET", timeout, responseType: "text",
          headers: { Authorization: `Bearer ${p.key}`, "Content-Type": "application/json", Accept: "application/json" },
          data: init.body,
        });
        const text: string = r.data;
        // 400 với "Thiếu `model`" nghĩa là đường dẫn CÓ THẬT; 404 là không có.
        const ok = r.status < 400 || (r.status === 400 && /thiếu\s*`?model/i.test(text));
        // KHÔNG trả thân phản hồi khi thành công: /account chứa email + một phần
        // api_key, không được để route chẩn đoán biến thành đường rò rỉ.
        let message = "";
        if (!ok) {
          try { message = String(JSON.parse(text || "{}").error?.message || text || "").slice(0, 160); }
          catch { message = String(text || "").slice(0, 160); }
        }
        row.checks[name] = { status: r.status, ok, message };
      } catch (err) {
        row.checks[name] = { status: 0, ok: false, message: err.message.slice(0, 160) };
      }
    }
    row.usable = !!row.checks.models?.ok;
    out.push(row);
  }
  const sale = out.find((r) => r.port === "sale");
  return {
    key: true,
    keySource: c.keySource,
    aiBaseConfigured: !!c.aiBase,
    aiBase: c.aiBase || AI_BASE_DEFAULT,
    usablePort: sale?.usable ? "sale" : out.find((r) => r.usable)?.port || null,
    note: sale?.usable
      ? "Key hiện tại dùng được cổng bán revidapi.com/v1 (đủ mọi đường dẫn sinh ảnh/video/chat)."
      : "Cổng bán không phản hồi đúng — kiểm tra key và kết nối mạng.",
    ports: out,
  };
}
