/**
 * Việc chạy trong trình duyệt của app: gửi Messenger, quét bài/bình luận/nhóm, úp bài, quét tự động.
 * Sổ việc nằm ở platforms/bridge.ts; việc của cùng một tài khoản chạy tuần tự.
 */
import { getDb, saveDb } from "../../../infrastructure/store.js";
import { nowIso } from "../../../infrastructure/util.js";
import { startActivity } from "../../../infrastructure/activity.js";
import { asError } from "../../../infrastructure/errors.js";
import { allPhones, intentScore } from "../../../../shared/lead-text.js";
import * as bridge from "../platforms/bridge.js";
import { getPacks } from "../platforms/ops.js";
import { getAccount } from "../accounts/accounts.js";
import { hasProfile } from "../accounts/profiles.js";
import { automationBlock, assertAutomation, assertDailyCap, addDailyUse, checkAccount, recordAction, noteFailure } from "../accounts/guard.js";
import { openSession, assertLoggedIn, jitter, type BrowserAccount } from "./browser-session.js";
import { readGroupFeed, readPostComments, scrollJoinedGroups, bumpPost, spin } from "./browser.js";
import { sendDm } from "./messenger.js";
import { headless, queueOnce } from "./marketing-shared.js";
import { ingestLeads, matches } from "./leads.js";
import * as outreach from "./outreach.js";
import { getSettings } from "./outreach-settings.js";
import { registerTicker } from "../queue/tasks.js";

type Task = Record<string, any>;

/** Phần chạm trình duyệt, tách ra để test thay bằng hàm giả (không bao giờ mở Facebook thật). */
export const io = { sendDm, readGroupFeed, readPostComments, scrollJoinedGroups, bumpPost, gap: () => jitter(10_000, 30_000) };

/** Tài khoản Facebook duy nhất (nếu có đúng một) để khỏi bắt người dùng chọn. */
function onlyFacebookAccountId() {
  const fbs = (getDb().accounts || []).filter((a) => a.platform === "facebook" && !a.extra?.pendingLogin);
  return fbs.length === 1 ? fbs[0].id : null;
}

export function runBrowserTask(task: { id: string; accountId?: string | null }) {
  return queueOnce(`browser:${task.id}`, () => executeBrowserTask(task.id), task.accountId || undefined);
}

export async function executeBrowserTask(taskId: string) {
  const task = bridge.startTask(taskId);
  if (!task) return null;
  const isDm = task.kind === "dm";
  const item = isDm ? (getDb().outreach?.items || []).find((x: { id: string }) => x.id === task.dm?.ref) : null;
  // Tin đã bị huỷ/trả về hàng chờ trong lúc xếp hàng thì không gửi nữa (chống gửi trùng).
  if (isDm && (item?.status !== "sending" || item.taskId !== task.id)) return bridge.completeTask(task.id, { ok: false, sent: false, error: "tin đã đổi trạng thái, bỏ lượt gửi" });

  let result: Task;
  // Tiêu đề và lỗi vào nhật ký lưu trên đĩa: không để tên hay id khách ở đây, chi tiết nằm ở bản ghi tin.
  const activity = startActivity("browser-task", { ref: task.id, title: isDm ? "Nhắn tin Messenger" : `Việc Facebook: ${task.action}`, total: 1 });
  activity.step(isDm ? "Đang gửi" : "Đang chạy trong trình duyệt", 1);
  try {
    const account = task.accountId ? getAccount(task.accountId) : null;
    if (!account) throw Object.assign(new Error("chọn tài khoản Facebook để chạy việc này"), { limit: true });
    assertAutomation(account.id);
    result = await RUN[isDm ? "dm" : task.action](task, account as BrowserAccount);
  } catch (caught) {
    const err = asError(caught);
    result = { ok: false, sent: false, error: err.message };
    activity.fail(isDm ? "xem lỗi ở tin trong tab Chăm khách" : err.message);
    if (task.accountId) noteFailure(task.accountId, err);
    // Bị chính app chặn (hạn mức, dừng khẩn cấp, hồ sơ bận) thì chưa gõ gì: trả tin về "đã duyệt".
    if (isDm && (err as { limit?: boolean }).limit) {
      outreach.abortSend(task.dm.ref, err.message);
      return bridge.completeTask(task.id, result);
    }
  } finally {
    activity.end();
  }
  const done = bridge.completeTask(task.id, result);
  if (isDm) outreach.applyDmResult(task.dm.ref, result, task.dm.text);
  await io.gap();
  return done;
}

/** Việc ghi (gửi tin, úp bài) chỉ chạy bằng hồ sơ đã đăng nhập trong app, không dùng cookie chép ra. */
function requireProfile(account: BrowserAccount) {
  const profileId = account.extra?.profileId;
  if (!profileId || !hasProfile(profileId)) {
    throw Object.assign(new Error('tài khoản này chưa đăng nhập trong app: vào Thiết lập → Tài khoản, bấm "Đăng nhập" ở dòng đó một lần rồi chạy lại'), { limit: true });
  }
}

const RUN: Record<string, (task: Task, account: BrowserAccount) => Promise<Task>> = {
  async dm(task, account) {
    requireProfile(account);
    const s = getSettings();
    checkAccount(account.id, Date.now(), { kind: "dm", hourly: s.hourly, daily: s.daily });
    return io.sendDm(account, { userId: task.dm.userId, text: task.dm.text, author: task.dm.author }, { headless: headless() });
  },

  async feed({ options: o }, account) {
    assertDailyCap(account.id, "readPosts");
    const posts = await io.readGroupFeed(account, o.groupId, { limit: o.maxPosts, rounds: o.scrollRounds, headless: headless() });
    addDailyUse(account.id, "readPosts", posts.length);
    let kept = posts
      .map((p) => ({ author: p.author, authorUrl: p.authorUrl, text: p.text, postUrl: p.url, phones: allPhones(p.text), intent: intentScore(p.text).kind, accountId: account.id }))
      .filter((p) => matches(p, o.keywords));
    if (o.requirePhone) kept = kept.filter((p) => p.phones.length);
    const stats = { scanned: posts.length, kept: kept.length, withPhone: kept.filter((p) => p.phones.length).length };
    const pushed = kept.length ? ingestLeads({ source: "desktop-feed", groupId: o.groupId, leads: kept, stats }) : null;
    return { ok: true, ...stats, count: kept.length, leads: kept, pushed };
  },

  async comments({ options: o }, account) {
    assertDailyCap(account.id, "readComments");
    const post = { text: "" };
    const comments = await io.readPostComments(account, o.url, { limit: o.maxComments, expand: o.expand, post, headless: headless() });
    addDailyUse(account.id, "readComments", Math.max(1, comments.length));
    const lead = (author: string, text: string, inComments: boolean, authorUrl = "") => ({ author, authorUrl, text, postUrl: o.url, phones: allPhones(text), inComments, accountId: account.id });
    const leads = [lead("", post.text, false), ...comments.map((c) => lead(c.author, c.text, true, c.authorUrl))].filter((l) => l.phones.length);
    const pushed = leads.length ? ingestLeads({ source: "desktop-comments", leads, stats: { scanned: comments.length } }) : null;
    return { ok: true, count: comments.length, leads, pushed };
  },

  async groups({ options: o }, account) {
    const groups = await io.scrollJoinedGroups(account, { limit: o.max, headless: headless() });
    mergeScannedGroups(account.id, { ok: true, groups });
    return { ok: true, count: groups.length, groups };
  },

  async bump({ options: o }, account) {
    requireProfile(account);
    checkAccount(account.id);
    assertDailyCap(account.id, "bumps");
    const count = () => { recordAction(account.id, o.url); addDailyUse(account.id, "bumps", 1); };
    const out = await io.bumpPost(account, o.url, { text: spin(o.message), headless: headless() })
      .catch((err) => { if (err?.unsure) count(); throw err; });   // có thể đã lên: vẫn tính lượt
    count();
    return { ok: true, sent: out.commented };
  },
};

/** Nhóm quét được → gộp vào danh sách nhóm đã tham gia của tài khoản. */
function mergeScannedGroups(accountId: string, result: Record<string, any>) {
  const account = getDb().accounts?.find((a) => a.id === accountId);
  const got = Array.isArray(result?.groups) ? result.groups : [];
  if (!account || !result?.ok || !got.length) return 0;
  const cache = account.groupsCache || { groups: [], hasMore: false, at: null };
  const byId = new Map<string, Record<string, any>>((cache.groups || []).map((g: { id: string }) => [String(g.id), g]));
  for (const g of got) {
    const gid = String(g.groupId || g.id || "").trim();
    if (!/^[\w.-]{2,}$/.test(gid)) continue;
    byId.set(gid, { ...byId.get(gid), id: gid, name: String(g.name || byId.get(gid)?.name || gid).slice(0, 200), url: g.url || `https://www.facebook.com/groups/${gid}` });
  }
  account.groupsCache = { ...cache, groups: [...byId.values()], at: nowIso(), source: "desktop" };
  saveDb();
  return got.length;
}

/* ------------------------------ việc giao tay ------------------------------ */

const FB_URL = /^https:\/\/(www\.|m\.|web\.)?facebook\.com\/.+/;

export function cleanScanRequest(body: {action?: string; options?: Record<string, unknown>; accountId?: string} = {}) {
  const action = String(body.action || "");
  const o = body.options || {};
  const accountId = body.accountId ? String(body.accountId) : onlyFacebookAccountId();
  if (!accountId) throw new Error("hãy chọn tài khoản Facebook để chạy");
  if (getAccount(accountId)?.platform !== "facebook") throw new Error("tài khoản Facebook không tồn tại");
  if (action === "feed") {
    const groupId = groupIdOf(o.groupId);
    if (!groupId) throw new Error("hãy chọn nhóm hoặc dán link nhóm cần quét");
    return { action, accountId, options: { groupId, keywords: listOf(o.keywords, 30), maxPosts: clamp(o.maxPosts, 30, 5, 100), scrollRounds: clamp(o.scrollRounds, 3, 1, 10), requirePhone: !!o.requirePhone } };
  }
  if (action === "comments") {
    const url = String(o.url || "").trim();
    if (!FB_URL.test(url)) throw new Error("hãy dán link bài viết Facebook cần quét bình luận");
    return { action, accountId, options: { url, maxComments: clamp(o.maxComments, 60, 10, 300), expand: clamp(o.expand, 2, 0, 6) } };
  }
  if (action === "groups") return { action, accountId, options: { max: clamp(o.max, 1000, 10, 2000) } };
  if (action === "bump") {
    const url = String(o.url || "").trim();
    if (!FB_URL.test(url)) throw new Error("hãy dán link bài viết Facebook cần úp");
    const message = String(o.message || "").trim();
    if (!message) throw new Error("hãy nhập nội dung bình luận úp bài (có thể dùng {a|b} để đổi chữ)");
    return { action, accountId, options: { url, message: message.slice(0, 2000) } };
  }
  throw new Error("việc không hợp lệ");
}

const clamp = (v: unknown, d: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(Number(v)) && v !== "" && v != null ? Math.round(Number(v)) : d));
const listOf = (v: unknown, max: number) => (Array.isArray(v) ? v : String(v || "").split(/[,\n]/)).map((x) => String(x).trim()).filter(Boolean).slice(0, max);
function groupIdOf(v: unknown) {
  const g = String(v || "").trim().replace(/^.*\/groups\/([^/?#]+).*$/, "$1");
  return /^[\w.-]{2,}$/.test(g) ? g : "";
}

/* ------------------------------- quét tự động ------------------------------ */

export function autoScanConfig(): Record<string, any> {
  return (getDb().autoScan ||= { enabled: false, accountId: "", groups: [], keywords: [], everyMinutes: 30, maxPosts: 30, requirePhone: false, lastRunAt: null });
}

export function saveAutoScan(body: Record<string, unknown> = {}) {
  const prev = autoScanConfig();
  const next = { ...prev, ...body };
  const conf = {
    enabled: !!next.enabled,
    accountId: String(next.accountId || onlyFacebookAccountId() || ""),
    groups: listOf(next.groups, 20).map(groupIdOf).filter(Boolean),
    keywords: listOf(next.keywords, 30),
    everyMinutes: clamp(next.everyMinutes, 30, 15, 1440),
    maxPosts: clamp(next.maxPosts, 30, 5, 100),
    requirePhone: !!next.requirePhone,
    lastRunAt: prev.lastRunAt,
  };
  if (conf.enabled && (!conf.accountId || !conf.groups.length)) throw new Error("chọn tài khoản và ít nhất một nhóm để bật quét tự động");
  getDb().autoScan = conf;
  saveDb();
  return conf;
}

/** Tới hạn thì xếp một lượt quét cho từng nhóm. Trả số việc đã xếp. */
export function runAutoScan(now = Date.now()) {
  const c = autoScanConfig();
  if (!c.enabled || now - (Date.parse(c.lastRunAt || "") || 0) < c.everyMinutes * 60_000) return 0;
  if (automationBlock(c.accountId)) return 0;
  // Lượt trước chưa xong thì không chồng thêm.
  if (bridge.listScanTasks(30).some((t) => t.status !== "done")) return 0;
  c.lastRunAt = new Date(now).toISOString();
  saveDb();
  for (const groupId of c.groups) {
    const task = bridge.enqueueScanTask({ action: "feed", accountId: c.accountId, options: { groupId, keywords: c.keywords, maxPosts: c.maxPosts, scrollRounds: 3, requirePhone: c.requirePhone } });
    runBrowserTask(task);
  }
  return c.groups.length;
}

/* ------------------------- chạy request trong hồ sơ ------------------------ */

const HOME: Record<string, string> = { facebook: "https://www.facebook.com/", tiktok: "https://www.tiktok.com/", zalo: "https://chat.zalo.me/" };

function platformDomain(platform: string) {
  return String(getPacks({ customOps: getDb().customOps })[platform]?.cookieDomain || `${platform}.com`).replace(/^\./, "");
}

export function onPlatform(url: string, platform: string) {
  try {
    const u = new URL(url);
    const domain = platformDomain(platform);
    return u.protocol === "https:" && (u.hostname === domain || u.hostname.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

/** fetch ngay trong trang đã đăng nhập (giữ cookie, TLS, IP của hồ sơ). Chỉ gọi tới miền của nền tảng. */
type FetchResult = { ok: boolean; status: number; statusText?: string; error?: string; headers?: Record<string, string>; body?: string; durationMs?: number };
export async function fetchInBrowser(account: BrowserAccount, request: { url: string; method: string; headers: Record<string, string>; body: string | null; timeoutMs: number }): Promise<FetchResult> {
  if (!onPlatform(request.url, account.platform)) return { ok: false, status: 0, error: "op này gọi ra ngoài miền của nền tảng, chỉ chạy được ở chế độ server" };
  const started = Date.now();
  try {
    const s = await openSession(account, { headless: headless() });
    try {
      await s.page.goto(HOME[account.platform] || `https://${platformDomain(account.platform)}/`, { waitUntil: "domcontentloaded" });
      await assertLoggedIn(s.page);
      const res = await s.page.evaluate(async (r) => {
        const out = await fetch(r.url, { method: r.method, headers: r.headers, body: /^(GET|HEAD)$/i.test(r.method) ? undefined : r.body, credentials: "include", signal: AbortSignal.timeout(r.timeoutMs) });
        return { ok: out.ok, status: out.status, statusText: out.statusText, headers: Object.fromEntries(out.headers), body: (await out.text()).slice(0, 200_000) };
      }, request);
      return { ...res, durationMs: Date.now() - started };
    } finally {
      await s.close();
    }
  } catch (caught) {
    const err = asError(caught);
    noteFailure(account.id, err);
    return { ok: false, status: 0, error: err.message, durationMs: Date.now() - started };
  }
}

/* --------------------------------- khởi động ------------------------------- */

/** Việc dở dang từ lần chạy trước không tự chạy lại (tránh gửi trùng). */
export function failStaleTasks() {
  for (const t of bridge.liveTasks()) {
    bridge.completeTask(t.id, { ok: false, sent: false, error: "app khởi động lại, hãy giao lại việc này" });
    // Đang gửi dở thì có thể tin đã đi: đánh lỗi để người dùng kiểm tra tay. Chưa chạy thì trả về "đã duyệt".
    if (t.kind === "dm" && t.dm?.ref) outreach.abortSend(t.dm.ref, t.status === "dispatched" ? "app tắt giữa lúc gửi: kiểm tra Messenger trước khi gửi lại" : "app khởi động lại trước khi gửi", { maybeSent: t.status === "dispatched" });
  }
}

export function startBrowserTasks() {
  failStaleTasks();
  registerTicker("auto-scan", 60_000, () => runAutoScan());
}

