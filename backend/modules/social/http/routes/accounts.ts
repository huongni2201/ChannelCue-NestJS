import { route, readJson } from "../router.js";
import { getDb } from "../../../../infrastructure/store.js";
import { listAccounts, createAccount, updateAccount, deleteAccount, checkAccount, bulkImport, accountSecrets, getAccount, listJoinedGroups, listDestinations } from "../../accounts/accounts.js";
import { startLoginSession, listLoginSessions, getLoginSession, cancelLoginSession, openAccountBrowser } from "../../accounts/login.js";
import { profileInfo, removeProfile } from "../../accounts/profiles.js";
import { readGroupFeed, readPostComments } from "../../social/browser.js";
import { healthSummary, checkHealth } from "../../accounts/health.js";

// Routes /api: accounts. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
// Direct login (method 2): a real Chrome window with a dedicated persistent
// profile per channel. The window is opened by the server, the user signs in
// normally, and we capture the resulting cookies into a new account.
route("POST", /^\/api\/login-sessions$/, async (req) => {
  const body = await readJson(req);
  if (!body.platform && !body.accountId) throw new Error("thiếu platform");
  return startLoginSession({ platform: body.platform, label: body.label, proxy: body.proxy, accountId: body.accountId });
});

route("GET", /^\/api\/login-sessions$/, async () => listLoginSessions());

route("GET", /^\/api\/login-sessions\/([\w-]+)$/, async (_req, [sid]) => {
  const s = getLoginSession(sid);
  if (!s) return { status: 404, body: { error: "không tìm thấy phiên" } };
  return s;
});

route("POST", /^\/api\/login-sessions\/([\w-]+)\/cancel$/, async (_req, [sid]) => cancelLoginSession(sid));
route("POST", /^\/api\/accounts\/([\w-]+)\/open-browser$/, async (_req, [accountId]) => openAccountBrowser(accountId));
route("GET", /^\/api\/profiles\/([\w.-]+)$/, async (_req, [pid]) => profileInfo(pid));
route("DELETE", /^\/api\/profiles\/([\w.-]+)$/, async (_req, [pid]) => ({ removed: removeProfile(pid) }));

route("GET", /^\/api\/accounts$/, async (req) => {
  const url = new URL(req.url, "http://x");
  return listAccounts({ platform: url.searchParams.get("platform") || undefined });
});

route("POST", /^\/api\/accounts$/, async (req) => {
  const body = await readJson(req);
  const account = createAccount(body, { pending: body.pending === true });
  return { status: 201, body: account };
});

route("POST", /^\/api\/accounts\/bulk$/, async (req) => {
  const body = await readJson(req);
  return bulkImport(body);
});

route("PATCH", /^\/api\/accounts\/([\w-]+)$/, async (req, [accountId]) => {
  const body = await readJson(req);
  return updateAccount(accountId, body);
});

route("DELETE", /^\/api\/accounts\/([\w-]+)$/, async (_req, [accountId]) => deleteAccount(accountId));

route("GET", /^\/api\/accounts\/([\w-]+)\/secrets$/, async (_req, [accountId]) => {
  const account = getAccount(accountId);
  if (!account) return { status: 404, body: { error: "không tìm thấy account" } };
  return accountSecrets(account);
});

route("GET", /^\/api\/accounts\/([\w-]+)\/destinations$/, async (req, [accountId]) => {
  const cached = new URL(req.url, "http://x").searchParams.get("cached") === "1";
  return listDestinations(accountId, { cached });
});

route("GET", /^\/api\/accounts\/([\w-]+)\/groups$/, async (req, [accountId]) => {
  const q = new URL(req.url, "http://x").searchParams;
  const actAs = q.get("actAs") || "";
  if (q.get("cached") === "1") {
    const account = getAccount(accountId);
    if (!account) return { status: 404, body: { error: "không tìm thấy account" } };
    const empty = { groups: [], hasMore: false, at: null };
    return actAs ? account.pageGroupsCache?.[actAs] || empty : account.groupsCache || empty;
  }
  return listJoinedGroups(accountId, { actAs });
});

const headless = () => getDb().settings.browserHeadless !== false;
const feedCache = new Map();

route("GET", /^\/api\/accounts\/([\w-]+)\/group-feed\/(\d+)$/, async (req, [accountId, gid]) => {
  const account = getAccount(accountId);
  if (!account) return { status: 404, body: { error: "không tìm thấy account" } };
  const q = new URL(req.url, "http://x").searchParams;
  const actAs = q.get("actAs") || "";
  // Một lượt đọc mất ~40–60 giây: bấm lại / mở lại trang thì nhập vào lượt đang
  // chạy, kết quả giữ 5 phút để không mở trình duyệt nền liên tục.
  const key = `${accountId}:${gid}:${actAs}`;
  const hit = feedCache.get(key);
  if (hit && (hit.promise || (q.get("fresh") !== "1" && Date.now() - hit.at < 300_000))) {
    return { posts: hit.posts || (await hit.promise), cachedAt: hit.at ? new Date(hit.at).toISOString() : null };
  }
  const entry: {promise?: ReturnType<typeof readGroupFeed>; posts?: Awaited<ReturnType<typeof readGroupFeed>>; at?: number} = { promise: readGroupFeed(account, gid, { limit: 15, actAs, headless: headless() }) };
  feedCache.set(key, entry);
  try {
    entry.posts = await entry.promise;
    entry.at = Date.now();
    return { posts: entry.posts };
  } catch (err) {
    feedCache.delete(key);
    throw err;
  } finally {
    delete entry.promise;
  }
});

route("GET", /^\/api\/accounts\/([\w-]+)\/post-comments$/, async (req, [accountId]) => {
  const account = getAccount(accountId);
  if (!account) return { status: 404, body: { error: "không tìm thấy account" } };
  const q = new URL(req.url, "http://x").searchParams;
  const url = q.get("url") || "";
  if (!/^https:\/\/(www|m|web)\.facebook\.com\//.test(url)) return { status: 400, body: { error: "link bài không hợp lệ" } };
  return { comments: await readPostComments(account, url, { actAs: q.get("actAs") || "", headless: headless() }) };
});

route("GET", /^\/api\/guard$/, async () => { const g = await import("../../accounts/guard.js"); const d = getDb(); return { caps: g.caps(), accounts: d.accounts.map((a) => ({ id: a.id, label: a.label, blockedUntil: a.blockedUntil || null, last24h: (d.actionLog || []).filter((x: { accountId: string; at: string }) => x.accountId === a.id && Date.now() - Date.parse(x.at) < 86400000).length })) }; });
route("POST", /^\/api\/guard\/([\w-]+)\/unblock$/, async (_r, [aid]) => (await import("../../accounts/guard.js")).clearBlock(aid));

// Accounts that share an IP: no proxy, or the same proxy on several accounts of one platform.
route("GET", /^\/api\/accounts\/risk$/, async () => {
  const groups: Record<string, {id: string; label: string}[]> = {};
  for (const a of getDb().accounts) (groups[`${a.platform}|${a.proxy || ""}`] ||= []).push(a);
  const warnings: {platform: string; proxy: string; noProxy: boolean; accounts: {id: string; label: string}[]}[] = [];
  for (const [key, list] of Object.entries(groups)) {
    const [platform, proxy] = key.split("|");
    if (list.length < 2) continue;
    warnings.push({ platform, proxy: proxy ? proxy.replace(/\/\/[^@]*@/, "//***@") : "", noProxy: !proxy, accounts: list.map((a) => ({ id: a.id, label: a.label })) });
  }
  return { warnings };
});

route("POST", /^\/api\/accounts\/([\w-]+)\/check$/, async (_req, [accountId]) => checkAccount(accountId));

route("GET", /^\/api\/accounts\/health$/, async () => ({ accounts: healthSummary() }));

route("POST", /^\/api\/accounts\/([\w-]+)\/health$/, async (_req, [accountId]) => {
  const account = getAccount(accountId);
  if (!account) return { status: 404, body: { error: "không tìm thấy tài khoản" } };
  try {
    return await checkHealth(accountId);
  } catch (err: any) {
    if (err?.skipped) return { status: 409, body: { error: err.message } };
    throw err;
  }
});
