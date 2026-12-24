import { safeJson } from "../../../infrastructure/util.js";

/* ═════════════════════════════ 3. Cookie / phiên ═════════════════════════════ */

// user_id TikTok có 19 chữ số — lớn hơn 2^53 nên JSON.parse đã làm tròn mất vài
// chữ số cuối. Vì vậy đọc lại nguyên văn từ chuỗi JSON gốc để giữ đúng từng số.
const ID_KEYS = ["user_id", "userId", "uid"];
const ID_RE = /^\d{5,25}$/;

function exactIdFromRaw(raw: string) {
  if (typeof raw !== "string" || !raw) return "";
  for (const key of ID_KEYS) {
    const m = raw.match(new RegExp(`"${key}"\\s*:\\s*"?(\\d{5,25})"?`));
    if (m) return m[1];
  }
  return "";
}

/**
 * Kiểm tra body của `https://www.tiktok.com/passport/web/account/info/?aid=1459`.
 *
 *   {"message":"success","data":{"user_id":6812345678901234567,"username":"abc",...}}
 *
 * Chỉ coi là hợp lệ khi `message === "success"` VÀ có user id dạng số. Mọi field
 * khác đều có thể vắng ở một số phiên, nên đọc phòng thủ từng cái.
 *
 * Nên truyền NGUYÊN VĂN chuỗi JSON (input dạng string) như body HTTP trả về: id 19
 * chữ số vượt Number.MAX_SAFE_INTEGER, nếu đưa object đã parse sẵn thì vài chữ số
 * cuối đã bị làm tròn và userId trả về sẽ lệch.
 */
export function isValidSession(input: unknown) {
  const rawText = typeof input === "string" ? input : "";
  const body = (typeof input === "string" ? safeJson(input, null) : input) as Record<string, any> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, userId: "", username: "", reason: "phản hồi không phải JSON object (có thể bị chặn hoặc hết phiên)" };
  }
  const data = body.data && typeof body.data === "object" ? body.data : {};
  const message = String(body.message ?? body.msg ?? "").trim();

  const pickId = () => {
    const exact = exactIdFromRaw(rawText);
    if (exact) return exact;
    for (const v of [data.user_id, data.userId, data.uid, body.user_id, body.userId]) {
      if (v === undefined || v === null) continue;
      const s = String(v).trim();
      if (ID_RE.test(s)) return s;
    }
    return "";
  };
  const pickName = () => {
    for (const v of [data.username, data.unique_id, data.uniqueId, data.handle, data.nickname]) {
      if (typeof v !== "string") continue;
      const s = v.trim();
      if (s) return s;
    }
    return "";
  };

  const userId = pickId();
  const username = pickName();

  if (message.toLowerCase() !== "success") {
    return {
      ok: false,
      userId,
      username,
      reason: message
        ? `TikTok trả message="${message}" — phiên không dùng được (hết hạn hoặc chưa đăng nhập)`
        : "phản hồi không có message, không kết luận được là còn phiên",
    };
  }
  if (!userId) {
    return { ok: false, userId: "", username, reason: 'message="success" nhưng thiếu data.user_id — không coi là phiên hợp lệ' };
  }
  return { ok: true, userId, username, reason: "phiên còn hiệu lực" };
}

/* ═══════════════════════════════ 4. URL / handle ═══════════════════════════════ */

// Handle TikTok: 2–24 ký tự, chữ/số/chấm/gạch dưới. Không có dấu cách, không "/".
const HANDLE_RE = /^[A-Za-z0-9._]{2,24}$/;
const VIDEO_ID_RE = /^\d{6,25}$/;

/**
 * Chuẩn hoá handle: nhận "@name", "name", hoặc link đầy đủ
 * ("https://www.tiktok.com/@name?lang=vi") → "name".
 * Trả "" cho mọi thứ không phải handle (link video, domain khác, chuỗi rỗng…).
 */
export function normHandle(value: unknown) {
  let s = String(value ?? "").trim();
  if (!s) return "";

  const looksLikeUrl = /:\/\//.test(s) || /(^|\.)tiktok\.com(\/|$)/i.test(s) || s.startsWith("//");
  if (looksLikeUrl) {
    let url;
    try {
      url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s.replace(/^\/+/, "")}`);
    } catch {
      return "";
    }
    const host = url.hostname.toLowerCase();
    if (host !== "tiktok.com" && !host.endsWith(".tiktok.com")) return "";
    const seg = url.pathname.split("/").filter(Boolean).find((p) => p.startsWith("@"));
    if (!seg) return "";
    s = seg.slice(1);
    try {
      s = decodeURIComponent(s);
    } catch {
      return "";
    }
  } else {
    // Không phải URL: chỉ nhận chuỗi thuần, không nhận đường dẫn/truy vấn.
    if (/[/\\?#:\s]/.test(s)) return "";
  }

  s = s.replace(/^@+/, "").trim();
  if (!HANDLE_RE.test(s)) return "";
  // Toàn dấu chấm/gạch dưới thì không phải handle thật.
  if (!/[A-Za-z0-9]/.test(s)) return "";
  return s;
}

/** URL hồ sơ chuẩn; "" nếu handle không hợp lệ. */
export function profileUrl(handle: string) {
  const h = normHandle(handle);
  return h ? `https://www.tiktok.com/@${h}` : "";
}

/** URL video chuẩn; "" nếu handle hoặc video id không hợp lệ. */
export function videoUrl(username: string, videoId: string) {
  const h = normHandle(username);
  const vid = String(videoId ?? "").trim();
  if (!h || !VIDEO_ID_RE.test(vid)) return "";
  return `https://www.tiktok.com/@${h}/video/${vid}`;
}

/* ═══════════════════════════ 5. Bóc dữ liệu trang ═══════════════════════════ */

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};
const str = (v: unknown) => (typeof v === "string" ? v.trim() : v === undefined || v === null ? "" : String(v).trim());

/** 12.345 — định dạng số kiểu Việt Nam (tự làm, không phụ thuộc ICU/locale). */
export function formatCount(v: unknown) {
  const n = Number(v);
  if (!Number.isFinite(n)) return "0";
  return Math.floor(n).toLocaleString("en-US").replace(/,/g, ".");
}

/** Độ dài video: 95 → "1:35". 0/không hợp lệ → "". */
export function clockText(seconds: number) {
  const total = Math.round(Number(seconds) || 0);
  if (total <= 0) return "";
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

const REHYDRATION_ID = "__UNIVERSAL_DATA_FOR_REHYDRATION__";

/** Tìm <script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" …>…</script> — chịu được
 *  thứ tự attribute và cả trường hợp TikTok đặt id sau type. */
function findRehydrationScript(html: string) {
  const src = String(html || "");
  const strict = new RegExp(`<script\\b[^>]*\\bid=["']${REHYDRATION_ID}["'][^>]*>([\\s\\S]*?)</script>`, "i");
  const loose = new RegExp(`<script\\b[^>]*${REHYDRATION_ID}[^>]*>([\\s\\S]*?)</script>`, "i");
  const m = strict.exec(src) || loose.exec(src);
  return m ? m[1] : "";
}

function parseJsonLoose(text: string) {
  const first = safeJson(text, null);
  if (first !== null) return first;
  // Một số bản trang escape HTML trong blob — thử giải mã rồi parse lại.
  const unescaped = String(text)
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
  return unescaped === text ? null : safeJson(unescaped, null);
}

/**
 * Bóc hồ sơ từ HTML trang https://www.tiktok.com/@handle.
 *
 * Blob thật có dạng:
 *   {"__DEFAULT_SCOPE__":{"webapp.user-detail":{"userInfo":{
 *       "user":{"id":"…","uniqueId":"…","nickname":"…","signature":"…",
 *               "stats":{"followerCount":…,"heartCount":…,"videoCount":…}},
 *       "stats":{…}}}}}
 * Nhưng `stats` có bản nằm trong `user`, có bản nằm cạnh `userInfo`, nên đọc cả hai.
 */
export function parseProfileHtml(html: string) {
  const src = String(html || "");
  if (!src.trim()) return { ok: false, reason: "HTML rỗng — chưa tải được trang hồ sơ" };

  const raw = findRehydrationScript(src);
  if (!raw || !raw.trim()) {
    return {
      ok: false,
      reason: `không thấy <script id="${REHYDRATION_ID}"> trong HTML — trang có thể là captcha/xác minh hoặc TikTok đã đổi cấu trúc`,
    };
  }
  const blob = parseJsonLoose(raw);
  if (!blob || typeof blob !== "object") {
    return { ok: false, reason: `JSON trong ${REHYDRATION_ID} không hợp lệ (có thể bị cắt do tải trang lỗi)` };
  }

  const scope = (blob as any).__DEFAULT_SCOPE__ || (blob as any).props?.pageProps || {};
  const detail = scope["webapp.user-detail"] || scope.webapp?.["user-detail"] || null;
  const user = detail?.userInfo?.user || detail?.userInfo || detail?.user || null;
  if (!user || typeof user !== "object") {
    return { ok: false, reason: "blob có nhưng thiếu webapp.user-detail.userInfo — không phải trang hồ sơ người dùng" };
  }

  const stats = user.stats || detail?.userInfo?.stats || detail?.stats || {};
  const userId = str(user.id || user.userId || user.uid);
  const uniqueId = str(user.uniqueId || user.unique_id);
  if (!userId && !uniqueId) {
    return { ok: false, reason: "blob thiếu cả id và uniqueId — không xác định được hồ sơ nào" };
  }

  return {
    ok: true,
    userId,
    uniqueId,
    nickname: str(user.nickname),
    followerCount: num(stats.followerCount ?? user.followerCount),
    followingCount: num(stats.followingCount ?? user.followingCount),
    heartCount: num(stats.heartCount ?? user.heartCount), // tổng lượt tim của kênh
    videoCount: num(stats.videoCount ?? user.videoCount),
    diggCount: num(stats.diggCount ?? user.diggCount),
    signature: str(user.signature), // tiểu sử
    verified: Boolean(user.verified),
    privateAccount: Boolean(user.privateAccount),
    url: uniqueId ? profileUrl(uniqueId) : "",
  };
}

/**
 * Chuẩn hoá danh sách video (itemList) thành mảng phẳng, dễ hiển thị.
 * Nhận object, JSON string, hoặc mảng thô; trả [] với dữ liệu rác.
 */
export function parseVideoList(input: unknown) {
  const body = (typeof input === "string" ? safeJson(input, null) : input) as Record<string, any> | null;
  if (!body) return [];
  const list = Array.isArray(body)
    ? body
    : [body.itemList, body.items, body.data?.itemList, body.data?.items, body.aweme_list, body.item_list].find((v) => Array.isArray(v));
  if (!Array.isArray(list)) return [];

  const out: Record<string, any>[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const id = str(item.id || item.itemId || item.aweme_id);
    if (!VIDEO_ID_RE.test(id)) continue;

    const stats = item.stats || item.statistics || {};
    const author = item.author || item.authorInfo || {};
    const video = item.video || {};
    const uniqueId = str(author.uniqueId || author.unique_id);
    const createTime = num(item.createTime ?? item.create_time);
    const durationSec = num(video.duration ?? item.duration);

    out.push({
      id,
      desc: str(item.desc || item.title),
      createTime,
      createdAt: createTime ? new Date(createTime * 1000).toISOString() : null,
      plays: num(stats.playCount),
      likes: num(stats.diggCount),
      comments: num(stats.commentCount),
      shares: num(stats.shareCount),
      playsText: formatCount(num(stats.playCount)),
      likesText: formatCount(num(stats.diggCount)),
      durationSec,
      durationText: clockText(durationSec),
      author: { uniqueId, nickname: str(author.nickname) },
      url: videoUrl(uniqueId, id),
      cover: str(video.cover || video.originCover || video.dynamicCover),
      isPinned: Boolean(item.isPinnedItem),
    });
  }
  return out;
}
