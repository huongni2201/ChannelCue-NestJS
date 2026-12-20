/* ═══════════════════════════ 6. Nhịp nghỉ (pacing) ═══════════════════════════ */

/**
 * Bảng nhịp an toàn cho kênh TikTok.
 *
 * TikTok phạt BURST nặng hơn phạt tổng số lượng: một người thật không bấm 10 lượt
 * trong 20 giây. Vì vậy mỗi loại việc có khoảng cách tối thiểu + jitter (để nhịp
 * không đều như máy), và một trần cứng mỗi ngày thấp hơn nhiều so với hạn mức
 * TikTok công bố — thà chậm còn hơn mất kênh.
 *
 *   read    : chỉ đọc (kiểm tra phiên, tải trang hồ sơ) — 20–27 giây/lượt, 240/ngày
 *   write   : tương tác ghi (thích, bình luận, follow, DM) — 35–45 giây/lượt, 60/ngày
 *   publish : đăng video — 45–60 giây/lượt, 6/ngày (và tốn thêm thời gian upload)
 */
export const RATE_LIMITS = {
  read: { kind: "read", label: "đọc dữ liệu", minGapMs: 20_000, jitterMs: 7_000, dailyCap: 240, overheadMs: 0 },
  write: { kind: "write", label: "tương tác ghi", minGapMs: 35_000, jitterMs: 10_000, dailyCap: 60, overheadMs: 0 },
  publish: { kind: "publish", label: "đăng video", minGapMs: 45_000, jitterMs: 15_000, dailyCap: 6, overheadMs: 120_000 },
};

const PUBLISH_ACTIONS = new Set(["video.publish"]);
const WRITE_ACTIONS = new Set([
  "video.comment",
  "video.like",
  "video.favorite",
  "video.delete",
  "user.follow",
  "user.unfollow",
  "message.send",
]);

/** Thao tác này thuộc nhóm nhịp nào ("read" | "write" | "publish"). */
export function kindOfAction(action: string) {
  const id = String(action || "").trim();
  if (PUBLISH_ACTIONS.has(id)) return "publish";
  if (WRITE_ACTIONS.has(id)) return "write";
  return "read";
}

/**
 * Trạng thái nhịp nằm TRONG BỘ NHỚ (Map theo accountId) — không ghi vào db.json.
 * Lý do: store.js không lưu bộ đếm tần suất nào (chỉ accounts/jobs/logs/settings),
 * còn guard.js đã có bảng `actionLog` nhưng đó là hạn mức giờ/ngày của chiến dịch
 * Facebook và bị `checkAccount`/`noteFailure` dùng để đặt cờ blockedUntil 24 giờ.
 * Ghi chung vào đó sẽ khiến một lượt đọc TikTok bị tính như một hành động Facebook.
 * Đổi lại: restart server là mất bộ đếm (chấp nhận được — coi như "nghỉ đủ lâu").
 */
const rateState = new Map();

/** Xoá toàn bộ trạng thái nhịp (dùng cho test và khi xoá tài khoản). */
export function resetRateState() {
  rateState.clear();
}

const isoOf = (ms: number) => new Date(ms).toISOString();
const dayKeyOf = (now: number) => new Date(now).toISOString().slice(0, 10);
const MS_DAY = 86_400_000;
const nextDayMs = (now: number) => Math.ceil((Math.floor(now / MS_DAY) + 1) * MS_DAY - now);

function stateFor(accountId: string, now: number) {
  const key = String(accountId || "");
  let s = rateState.get(key);
  if (!s) {
    s = { lastAt: 0, day: dayKeyOf(now), counts: {}, lastAction: null };
    rateState.set(key, s);
  }
  if (s.day !== dayKeyOf(now)) {
    s.day = dayKeyOf(now);
    s.counts = {};
  }
  return s;
}

/** Jitter tất định theo (account, action, lần hoạt động trước) — để test không phụ
 *  thuộc Math.random mà nhịp vẫn không đều nhau giữa các lượt. */
export function jitterFor(accountId: string, action: string, seed = 0) {
  const spec = RATE_LIMITS[kindOfAction(action)];
  let h = 2166136261;
  const text = `${accountId}|${action}|${seed}`;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % (spec.jitterMs + 1);
}

/**
 * Có được phép làm thao tác này ngay bây giờ không?
 *   checkRate("acc_1", { action: "video.like", now: 1_700_000_000_000 })
 * → { allowed, kind, waitMs, reason, remainingToday, cap, nextAllowedAt }
 */
export function checkRate(accountId: string, { action = "read", now = Date.now() } = {}) {
  const kind = kindOfAction(action);
  const spec = RATE_LIMITS[kind];
  const s = stateFor(accountId, now);
  const used = s.counts[kind] || 0;
  const remainingToday = Math.max(0, spec.dailyCap - used);

  if (used >= spec.dailyCap) {
    const waitMs = nextDayMs(now);
    return {
      allowed: false,
      kind,
      waitMs,
      reason: `đã đủ ${spec.dailyCap} lượt ${spec.label} trong ngày — chờ sang ngày mới (TikTok phạt burst và cả tổng lượt/ngày)`,
      remainingToday: 0,
      cap: spec.dailyCap,
      nextAllowedAt: isoOf(now + waitMs),
    };
  }

  const gap = spec.minGapMs + jitterFor(accountId, action, s.lastAt || 0);
  const waitMs = Math.max(0, (Number(s.lastAt) || 0) + gap - now);
  if (waitMs > 0) {
    return {
      allowed: false,
      kind,
      waitMs,
      reason: `vừa có thao tác ${Math.round((now - s.lastAt) / 1000)} giây trước — nghỉ thêm ${Math.ceil(waitMs / 1000)} giây cho giống người thật`,
      remainingToday,
      cap: spec.dailyCap,
      nextAllowedAt: isoOf(now + waitMs),
    };
  }
  return {
    allowed: true,
    kind,
    waitMs: 0,
    reason: "được phép chạy",
    remainingToday,
    cap: spec.dailyCap,
    nextAllowedAt: isoOf(now),
  };
}

/**
 * Ghi nhận ĐÃ làm một thao tác (sau khi chạy xong, dù thành công hay không).
 * Luôn gọi checkRate() trước; hàm này chỉ ghi sổ.
 */
export function noteAction(accountId: string, { action = "read", now = Date.now() } = {}) {
  const kind = kindOfAction(action);
  const spec = RATE_LIMITS[kind];
  const s = stateFor(accountId, now);
  s.lastAt = now;
  s.lastAction = action;
  s.counts[kind] = (s.counts[kind] || 0) + 1;
  const remainingToday = Math.max(0, spec.dailyCap - s.counts[kind]);
  const gap = spec.minGapMs + jitterFor(accountId, action, now);
  return {
    kind,
    action,
    usedToday: s.counts[kind],
    remainingToday,
    cap: spec.dailyCap,
    waitMs: gap,
    nextAllowedAt: isoOf(now + gap),
  };
}

/** Còn bị chặn tới lúc nào? ISO string, hoặc null nếu được làm ngay. */
export function blockedUntil(accountId: string, { action = "read", now = Date.now() } = {}) {
  const r = checkRate(accountId, { action, now });
  return r.allowed ? null : r.nextAllowedAt;
}

/** Ảnh chụp trạng thái nhịp của một kênh — để UI hiển thị "còn N lượt hôm nay". */
export function rateSnapshot(accountId: string, now = Date.now()) {
  const s = stateFor(accountId, now);
  const out: Record<string, Record<string, unknown>> = {};
  for (const spec of Object.values(RATE_LIMITS)) {
    out[spec.kind] = {
      usedToday: s.counts[spec.kind] || 0,
      cap: spec.dailyCap,
      remainingToday: Math.max(0, spec.dailyCap - (s.counts[spec.kind] || 0)),
      minGapSec: Math.round(spec.minGapMs / 1000),
    };
  }
  return { accountId: String(accountId || ""), lastAt: s.lastAt ? isoOf(s.lastAt) : null, lastAction: s.lastAction, limits: out };
}
