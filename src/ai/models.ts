import { getDb } from "../core/store.js";
import * as revid from "./revid.js";

/**
 * Danh mục model + giá — MỘT nguồn duy nhất cho toàn app.
 *
 * Không hard-code tên model, không hard-code giá. Mọi thứ đọc live từ
 * https://revidapi.com/v1 (/models, /video/models, /chat/models, /account).
 * Cache 10 phút; nếu API lỗi thì dùng snapshot lần cuối đã lưu (data/models.json)
 * để app vẫn chạy được, và đánh dấu `stale: true` để UI cảnh báo.
 */

const TTL_MS = 10 * 60_000;
const SNAP_MS = 60_000; // thử lại API sau 1 phút nếu đang chạy bằng snapshot

let cache = null;      // { at, v, stale, error }
let inflight = null;

const kindOf = (m) => String(m.kind || m.type || "").toLowerCase();
const num = (v, d = null) => (Number.isFinite(Number(v)) ? Number(v) : d);

async function get(p) {
  try { return await revid.api("GET", p); } catch (e) { return { __error: e.message }; }
}

/** Đọc cả 4 endpoint một lượt. */
async function load() {
  const [m, v, c, a] = await Promise.all([get("/models"), get("/video/models"), get("/chat/models"), get("/account")]);

  const all = Array.isArray(m.data) ? m.data : Array.isArray(m.models) ? m.models : [];

  // ── chat ──────────────────────────────────────────────────────────────
  const chatList = Array.isArray(c.data) ? c.data : all.filter((x) => kindOf(x) === "chat");
  const chat = chatList.map((x) => ({
    id: x.id,
    name: x.label || x.display_name || x.id,
    vendor: x.vendor || String(x.id).split(/[-/]/)[0],
    note: x.note || "",
    free: !!x.free || (num(x.credits_in_per_m, 1) === 0 && num(x.credits_out_per_m, 1) === 0),
    inPerM: num(x.credits_in_per_m, 0),
    outPerM: num(x.credits_out_per_m, 0),
    cachePerM: num(x.credits_cache_per_m, 0),
    turnCredits: num(x.credits_typical_turn, 0),
    available: x.available !== false,
  }));

  // ── ảnh ───────────────────────────────────────────────────────────────
  const image = all.filter((x) => kindOf(x) === "image").map((x) => ({
    id: x.id,
    name: x.display_name || x.label || x.id,
    credits: num(x.credits, null),          // giá rẻ nhất
    creditsMax: num(x.credits_max, null),   // giá cao nhất (nếu có nhiều cỡ)
    vnd: num(x.price_vnd, null),
    available: x.available !== false,
    reason: x.unavailable_reason || "",
    refs: num(x.max_reference_images, 0),
    sizes: Array.isArray(x.pricing) ? x.pricing.map((p) => ({ size: p.size || p.quality || "1k", credits: num(p.credits, null) })) : [],
    aspects: Array.isArray(x.aspect_ratios) ? x.aspect_ratios : [],
    defaultSize: x.default_size || "",
  }));

  // ── video ─────────────────────────────────────────────────────────────
  const video = (Array.isArray(v.data) ? v.data : []).map((x) => {
    const opts = (x.pricing || []).map((p) => ({
      key: p.key,
      credits: num(p.credits, null),
      resolution: p.resolution || "",
      duration: num(p.duration, null),
      audio: !!p.audio,
    }));
    return {
      id: x.model || x.id,
      name: x.name || x.model,
      options: opts,
      minCredits: opts.length ? Math.min(...opts.map((o) => o.credits ?? Infinity)) : null,
      durations: [...new Set(opts.map((o) => o.duration).filter((d) => d != null))].sort((p, q) => p - q),
      resolutions: [...new Set(opts.map((o) => o.resolution).filter(Boolean))],
      hasAudio: opts.some((o) => o.audio),
    };
  });

  // ── tài khoản / tỷ giá ────────────────────────────────────────────────
  const vndPerCredit = num(c.vnd_per_credit, null) ?? num(a.vnd_per_credit, null);
  const credits = num(a.credits, null);

  const v2 = {
    chat, image, video,
    vndPerCredit,
    minCredits: num(c.min_credits, null),
    freeTotal: num(c.free_total, null),
    balance: credits,
    balanceVnd: num(a.value_vnd, null),
    limits: {
      maxReferenceImages: num(a.max_reference_images, null),
      ratePerMinute: num(a.rate_per_minute, null),
      rateConcurrent: num(a.rate_concurrent, null),
    },
    fetchedAt: new Date().toISOString(),
    errors: [m, v, c, a].filter((x) => x.__error).map((x) => x.__error),
  };
  return v2;
}

// ── snapshot trên đĩa (để app vẫn chạy khi API sập) ──────────────────────
function snapshotFile() {
  const d = getDb();
  d.modelsSnapshot ||= null;
  return d;
}
function saveSnapshot(v) {
  try { snapshotFile().modelsSnapshot = { at: new Date().toISOString(), v }; } catch { /* bỏ qua */ }
}
function readSnapshot() {
  try { return snapshotFile().modelsSnapshot?.v || null; } catch { return null; }
}

/** Danh mục đầy đủ. `{force:true}` để bỏ cache. */
export async function catalog({ force = false } = {}) {
  if (!force && cache) {
    const ttl = cache.stale ? SNAP_MS : TTL_MS;
    if (Date.now() - cache.at < ttl) return cache.v;
  }
  if (!inflight) {
    inflight = (async () => {
      try {
        const v = await load();
        // Nếu mọi endpoint đều lỗi thì coi như API sập → giữ snapshot
        if (v.errors.length === 4) throw new Error("không gọi được RevidAPI: " + v.errors[0]);
        saveSnapshot(v);
        cache = { at: Date.now(), v, stale: v.errors.length > 0, error: v.errors[0] || null };
      } catch (e) {
        const snap = readSnapshot();
        if (!snap) { cache = { at: Date.now(), v: empty(), stale: true, error: e.message }; }
        else cache = { at: Date.now(), v: snap, stale: true, error: e.message };
      } finally { inflight = null; }
      return cache.v;
    })();
  }
  return inflight;
}

function empty() {
  return { chat: [], image: [], video: [], vndPerCredit: null, minCredits: null, freeTotal: null, balance: null, balanceVnd: null, limits: {}, fetchedAt: null, errors: ["chưa đọc được danh mục"] };
}

export function status() {
  return {
    cached: !!cache,
    ageSec: cache ? Math.round((Date.now() - cache.at) / 1000) : null,
    stale: cache?.stale ?? null,
    error: cache?.error ?? null,
    counts: cache ? { chat: cache.v.chat.length, image: cache.v.image.length, video: cache.v.video.length } : null,
    fetchedAt: cache?.v?.fetchedAt ?? null,
  };
}

// ── gói miễn phí đã hết lượt? ─────────────────────────────────────────
// Server báo 402 "Đã dùng hết N lượt hỏi miễn phí" TRONG KHI tài khoản vẫn
// còn credit (đo thật 2026-11-17: 2.755 credit vẫn 402). Danh mục không nói
// được điều này, nên sau lần 402 đầu tiên ta ghi nhớ và thôi chọn model
// miễn phí — nếu không mọi tính năng AI sẽ chết dù tiền vẫn còn.
const FREE_TIER_TTL = 60 * 60_000; // 1 giờ, sau đó thử lại model miễn phí

/** Ghi nhớ vào db để khởi động lại app vẫn biết (không phải thử lại rồi mới biết). */
export function noteFreeTierExhausted() {
  try { const d = getDb(); (d.settings ||= {}).freeTierExhaustedAt = new Date().toISOString(); } catch { /* db chưa sẵn sàng */ }
}
export function freeTierExhausted() {
  let at = 0;
  try { at = Date.parse(getDb()?.settings?.freeTierExhaustedAt || "") || 0; } catch { at = 0; }
  return at > 0 && Date.now() - at < FREE_TIER_TTL;
}
export function clearFreeTierExhausted() {
  try { delete getDb().settings.freeTierExhaustedAt; } catch { /* bỏ qua */ }
}

// ── chọn model mặc định: RẺ NHẤT còn dùng được, không đoán tên ──────────
export async function defaults() {
  const c = await catalog();
  const chatPool = c.chat.filter((m) => m.available && !(freeTierExhausted() && m.free));
  const cheapestChat = [...chatPool].sort((a, b) => (a.turnCredits || 0) - (b.turnCredits || 0))[0];
  const freeChat = freeTierExhausted() ? null : c.chat.find((m) => m.free && m.available);
  const cheapestImage = [...c.image].filter((m) => m.available && m.credits != null).sort((a, b) => a.credits - b.credits)[0];
  const cheapestVideo = [...c.video].filter((m) => m.minCredits != null).sort((a, b) => a.minCredits - b.minCredits)[0];
  return {
    chat: freeChat?.id || cheapestChat?.id || null,
    chatFree: !!freeChat,
    image: cheapestImage?.id || null,
    video: cheapestVideo?.id || null,
    videoDuration: cheapestVideo?.durations?.[0] ?? null,
  };
}

// ── chuẩn hoá tên model người dùng gõ → id thật ────────────────────────
function norm(s) {
  return String(s || "").toLowerCase().replace(/[\s_./]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
}
function pick(list, query) {
  if (!query) return null;
  const q = norm(query);
  if (!q) return null;
  return (
    list.find((m) => norm(m.id) === q) ||
    list.find((m) => norm(m.name) === q) ||
    list.find((m) => norm(m.id).includes(q)) ||
    list.find((m) => norm(m.name).includes(q)) ||
    null
  );
}

/**
 * Model chat TRẢ PHÍ rẻ nhất còn dùng được. Dùng khi gói miễn phí đã hết lượt:
 * server trả 402 "Đã dùng hết N lượt hỏi miễn phí" dù tài khoản vẫn còn credit,
 * nên phải có đường nâng cấp thay vì chết cứng.
 */
export async function cheapestPaidChat() {
  const c = await catalog();
  const paid = c.chat
    .filter((m) => m.available && !m.free)
    .sort((a, b) => (a.turnCredits || 0) - (b.turnCredits || 0));
  return paid[0]?.id || null;
}

export async function matchChat(query) {
  const c = await catalog();
  if (!query) return (await defaults()).chat;
  const hit = pick(c.chat, query);
  if (!hit) throw new Error(`không có model chat "${query}". Có: ${c.chat.slice(0, 8).map((m) => m.id).join(", ")}…`);
  if (!hit.available) throw new Error(`model ${hit.id} đang tạm ngưng`);
  return hit.id;
}

export async function matchImage(query) {
  const c = await catalog();
  if (!query) return (await defaults()).image;
  const hit = pick(c.image, query);
  if (!hit) throw new Error(`không có model ảnh "${query}". Có: ${c.image.slice(0, 8).map((m) => m.id).join(", ")}…`);
  if (!hit.available) throw new Error(`model ${hit.id} đang tạm ngưng${hit.reason ? ": " + hit.reason : ""}`);
  return hit.id;
}

export async function matchVideo(query) {
  const c = await catalog();
  if (!query) return (await defaults()).video;
  const hit = pick(c.video, query);
  if (!hit) throw new Error(`không có model video "${query}". Có: ${c.video.map((m) => m.id).join(", ")}`);
  return hit.id;
}

// ── giá: luôn trả số thật, không đoán ──────────────────────────────────
/** Giá 1 ảnh. `size` khớp khoá trong pricing[] nếu model có nhiều cỡ. */
export async function priceImage(modelId, { size } = {}) {
  const c = await catalog();
  const m = c.image.find((x) => x.id === modelId);
  if (!m) return null;
  if (size && m.sizes.length) {
    const s = m.sizes.find((x) => String(x.size).toLowerCase() === String(size).toLowerCase());
    if (!s) throw new Error(`model ${modelId} không có cỡ "${size}". Có: ${m.sizes.map((x) => x.size).join(", ")}`);
    return { credits: s.credits, vnd: vnd(s.credits, c), size: s.size };
  }
  return { credits: m.credits, vnd: m.vnd ?? vnd(m.credits, c), size: m.sizes[0]?.size ?? null };
}

/**
 * Giá 1 video. Trả ĐÚNG một dòng trong bảng giá, không làm tròn im lặng:
 * nếu (resolution, duration, audio) không có thật thì báo lỗi kèm lựa chọn hợp lệ.
 */
export async function priceVideo(modelId, { resolution, duration, audio = false } = {}) {
  const c = await catalog();
  const m = c.video.find((x) => x.id === modelId);
  if (!m) return null;
  if (!m.options.length) return { credits: null, vnd: null, resolution, duration, audio };

  const res = resolution || m.resolutions[0];
  const dur = duration != null ? Number(duration) : m.durations[0];

  const exact = m.options.find((o) => o.resolution === res && o.duration === dur && !!o.audio === !!audio);
  if (exact) return { ...exact, vnd: vnd(exact.credits, c) };

  const opts = m.options
    .filter((o) => o.resolution === res && !!o.audio === !!audio)
    .map((o) => o.duration);
  if (!opts.length) {
    throw new Error(`model ${modelId} không có ${res}${audio ? " +tiếng" : ""}. Có: ${m.resolutions.join(", ")}`);
  }
  throw new Error(`model ${modelId} không hỗ trợ ${dur}s ở ${res}. Chọn: ${[...new Set(opts)].join(", ")}s`);
}

const vnd = (credits, c) => (credits == null || !c.vndPerCredit ? null : Math.round(credits * c.vndPerCredit));

/** Ước lượng credit cho một lượt chat (dùng số liệu thật của model). */
export async function estimateChat(modelId, { inTokens = 1500, outTokens = 600 } = {}) {
  const c = await catalog();
  const m = c.chat.find((x) => x.id === modelId);
  if (!m) return null;
  const credits = (inTokens / 1_000_000) * m.inPerM + (outTokens / 1_000_000) * m.outPerM;
  return { credits: Math.ceil(credits * 10_000) / 10_000, vnd: vnd(Math.ceil(credits), c), model: m.id };
}

/** Kiểm tra đủ tiền trước khi tiêu (ném lỗi 402-style nếu thiếu). */
export async function assertAffordable(credits, what = "tác vụ") {
  const c = await catalog({ force: false });
  if (credits == null || c.balance == null) return { ok: true, unknown: true, balance: c.balance, needed: credits };
  if (credits > c.balance) {
    const e = new Error(`không đủ credit cho ${what}: cần ${credits}, còn ${c.balance} (≈${vnd(credits - c.balance, c)?.toLocaleString("vi-VN")}đ thiếu)`);
    e.fatal = true;
    e.code = "INSUFFICIENT_CREDITS";
    throw e;
  }
  return { ok: true, balance: c.balance, needed: credits, left: c.balance - credits };
}

/** Gợi ý model rẻ nhất cho một loại việc — dùng trong UI và trong agent. */
export async function suggest(kind = "chat", { maxCredits } = {}) {
  const c = await catalog();
  const list = c[kind] || [];
  const pool = list
    .filter((m) => m.available !== false)
    .filter((m) => (maxCredits == null ? true : (m.turnCredits ?? m.credits ?? m.minCredits ?? Infinity) <= maxCredits));
  if (!pool.length) return null;
  const key = (m) => m.turnCredits ?? m.credits ?? m.minCredits ?? Infinity;
  return [...pool].sort((a, b) => key(a) - key(b))[0].id;
}

/** Bảng giá gọn để UI hiển thị (tiếng Việt). */
export async function priceTable(kind = "image") {
  const c = await catalog();
  if (kind === "image") {
    return c.image.filter((m) => m.available && m.credits != null).sort((a, b) => a.credits - b.credits)
      .map((m) => ({ id: m.id, name: m.name, credits: m.credits, maxCredits: m.creditsMax, vnd: m.vnd, label: `${m.credits} credit ≈ ${(m.vnd || 0).toLocaleString("vi-VN")}đ` }));
  }
  if (kind === "video") {
    return c.video.filter((m) => m.minCredits != null).sort((a, b) => a.minCredits - b.minCredits)
      .map((m) => ({ id: m.id, name: m.name, credits: m.minCredits, vnd: vnd(m.minCredits, c), durations: m.durations, resolutions: m.resolutions, label: `từ ${m.minCredits} credit` }));
  }
  return c.chat.filter((m) => m.available).sort((a, b) => (a.turnCredits || 0) - (b.turnCredits || 0))
    .map((m) => ({ id: m.id, name: m.name, credits: m.turnCredits, free: m.free, label: m.free ? "miễn phí" : `~${m.turnCredits} credit/lượt` }));
}

/** Chọn model đang cấu hình, kiểm tra còn tồn tại, nếu chết thì rơi về mặc định. */
export async function resolveChat(preferred) {
  const c = await catalog();
  const want = preferred || getDb().settings?.aiModel;
  if (want) {
    const hit = c.chat.find((m) => m.id === want);
    if (hit?.available) return hit.id;
  }
  return (await defaults()).chat;
}
