type QuotaOptions = { hourly?: number; daily?: number; kind?: string };
import { getDb, saveDb } from "../../../infrastructure/store.js";
import { nowIso } from "../../../infrastructure/util.js";

/**
 * Per-account safety limits shared by campaigns, bulk engagement and the agent.
 * - caps per account per hour / per day (settings.accountHourlyCap / accountDailyCap)
 * - cool-down after Facebook shows a block/checkpoint (account.blockedUntil)
 * - one comment per post across every campaign and job (d.commentedUrls)
 */
export const DEFAULT_HOURLY = 6;
export const DEFAULT_DAILY = 25;
// Trả lời người đã nhắn mình khác với chủ động đăng/nhắn: đếm riêng (kind "reply"), trần rộng hơn.
export const REPLY_HOURLY = 20;
export const REPLY_DAILY = 100;
const COOLDOWN_MS = 24 * 3600_000;
const KEEP_MS = 30 * 86400_000;

function state() {
  const d = getDb();
  d.actionLog ||= [];
  d.commentedUrls ||= {};
  return d;
}

export function caps(kind: string | null = null) {
  const s = getDb().settings;
  const n = (v: unknown, def: number) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : def);
  if (kind === "reply") return { hourly: n(s.accountReplyHourlyCap, REPLY_HOURLY), daily: n(s.accountReplyDailyCap, REPLY_DAILY) };
  return { hourly: n(s.accountHourlyCap, DEFAULT_HOURLY), daily: n(s.accountDailyCap, DEFAULT_DAILY) };
}

export function postKey(url: string) {
  const u = String(url || "");
  const m = u.match(/\/(?:posts|permalink)\/(\d+)/) || u.match(/[?&](?:story_fbid|fbid)=(\d+)/);
  return m ? m[1] : u.split("?")[0].replace(/\/+$/, "");
}

/**
 * Còn bao nhiêu lượt được làm? Khác checkAccount (chỉ ném lỗi khi ĐÃ chạm trần),
 * hàm này cho biết TRƯỚC khi làm còn dư bao nhiêu — để cắt một lượt chạy dài
 * đúng bằng phần còn lại thay vì vượt trần rồi mới báo lỗi.
 */
export function quota(accountId: string, opts: QuotaOptions = {}, now = Date.now()) {
  const base = caps(opts.kind);
  const hourly = Math.max(1, Math.floor(Number(opts.hourly) || base.hourly));
  const daily = Math.max(1, Math.floor(Number(opts.daily) || base.daily));
  const kind = opts.kind || null;
  const mine = state().actionLog.filter((x: { accountId: string; kind: string }) => x.accountId === accountId && (kind ? x.kind === kind : x.kind !== "reply"));
  const usedHour = mine.filter((x: { at: string }) => now - Date.parse(x.at) < 3600_000).length;
  const usedDay = mine.filter((x: { at: string }) => now - Date.parse(x.at) < 86400_000).length;
  const leftHour = Math.max(0, hourly - usedHour);
  const leftDay = Math.max(0, daily - usedDay);
  return { usedHour, usedDay, leftHour, leftDay, left: Math.min(leftHour, leftDay), hourly, daily };
}

/** Throws (with .limit=true) when the account may not act right now.
 *
 * opts.kind    chỉ đếm những lượt cùng loại (vd "dm" cho nhắn tin, "join" cho
 *              vào nhóm). Bỏ trống = đếm tất cả (hành vi cũ, giữ nguyên).
 * opts.hourly / opts.daily  hạn mức riêng cho loại này (mặc định lấy settings).
 */
export function checkAccount(accountId: string, now = Date.now(), opts: QuotaOptions = {}) {
  const d = state();
  const acc = d.accounts.find((a) => a.id === accountId);
  if (acc?.blockedUntil && Date.parse(acc.blockedUntil) > now) {
    throw Object.assign(new Error(`tài khoản đang tạm nghỉ tới ${new Date(acc.blockedUntil).toLocaleString("vi-VN")} vì Facebook vừa chặn`), { limit: true, blocked: true });
  }
  const base = caps(opts.kind);
  const hourly = Math.max(1, Math.floor(Number(opts.hourly) || base.hourly));
  const daily = Math.max(1, Math.floor(Number(opts.daily) || base.daily));
  const kind = opts.kind || null;
  const mine = d.actionLog.filter((x: { accountId: string; kind: string }) => x.accountId === accountId && (kind ? x.kind === kind : x.kind !== "reply"));
  const lastHour = mine.filter((x: { at: string }) => now - Date.parse(x.at) < 3600_000).length;
  const lastDay = mine.filter((x: { at: string }) => now - Date.parse(x.at) < 86400_000).length;
  const label = kind ? `${kind} ` : "";
  if (lastDay >= daily) throw Object.assign(new Error(`tài khoản đã đủ ${daily} lượt ${label}trong 24 giờ`), { limit: true });
  if (lastHour >= hourly) throw Object.assign(new Error(`tài khoản đã đủ ${hourly} lượt ${label}trong 1 giờ`), { limit: true });
  return { lastHour, lastDay, hourly, daily };
}

export function alreadyCommented(url: string) {
  return !!state().commentedUrls[postKey(url)];
}

export function recordAction(accountId: string, url: string, { comment = false, kind = "action" } = {}) {
  const d = state();
  const now = Date.now();
  d.actionLog.push({ accountId, url: String(url || ""), at: nowIso(), kind });
  d.actionLog = d.actionLog.filter((x: { at: string }) => now - Date.parse(x.at) < 2 * 86400_000);
  if (comment) d.commentedUrls[postKey(url)] = nowIso();
  for (const [k, at] of Object.entries(d.commentedUrls)) if (now - Date.parse(String(at)) > KEEP_MS) delete d.commentedUrls[k];
  saveDb();
}

const BLOCK_RE = /checkpoint|tạm thời bị chặn|bị chặn|temporarily blocked|you can't use this feature|bạn không thể dùng tính năng|giới hạn tần suất|rate limit|spam/i;
export function isBlockError(err: unknown) {
  return BLOCK_RE.test(String((err instanceof Error ? err.message : err) || ""));
}

/** Put the account to rest after a block. Returns true if it was a block. */
export function noteFailure(accountId: string, err: unknown) {
  if (!isBlockError(err)) return false;
  const acc = getDb().accounts.find((a) => a.id === accountId);
  if (acc) { acc.blockedUntil = new Date(Date.now() + COOLDOWN_MS).toISOString(); saveDb(); }
  return true;
}

export function clearBlock(accountId: string) {
  const acc = getDb().accounts.find((a) => a.id === accountId);
  if (acc) { delete acc.blockedUntil; saveDb(); }
  return { ok: true };
}
