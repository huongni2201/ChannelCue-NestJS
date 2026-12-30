import { asError } from "../../../infrastructure/errors.js";
import { automationBlock } from "./guard.js";
import { buildHealth } from "./health.js";
import { getDb, saveDb, log, healOrphans, accountIdentity } from "../../../infrastructure/store.js";
import { id, nowIso, parseCookies, maskSecret, mergeSetCookie } from "../../../infrastructure/util.js";
import { http } from "../../../infrastructure/http.js";
import { getPacks, getOp } from "../platforms/ops.js";
import { executeOp, maskAccount, maskProxy, prepareRequest } from "../platforms/executor.js";
import { requestViaProxy, normalizeProxy } from "../platforms/proxy.js";
import { checkFacebookSession, openAiSession, scrollJoinedGroups } from "../social/browser.js";
import { WEB_PROVIDERS, readAiSettings } from "../ai/webchat/settings.js";
import { driverFor } from "../ai/webchat/index.js";
import { RateLimitError } from "../ai/webchat/types.js";

export function listAccounts({ platform }: {platform?: string | null} = {}) {
  const d = getDb();
  return d.accounts
    .filter((a) => !platform || a.platform === platform)
    .map((a) => ({
      id: a.id,
      platform: a.platform,
      label: a.label,
      note: a.note || "",
      proxy: maskProxy(a.proxy),
      userAgent: a.userAgent || "",
      status: a.status || "unknown",
      statusText: a.statusText || "",
      health: a.platform === "facebook" ? a.health ?? null : undefined,
      cookieNames: Object.keys(a.cookies || {}),
      createdAt: a.createdAt,
      lastUsedAt: a.lastUsedAt || null,
      lastCheckedAt: a.lastCheckedAt || null,
      stats: a.stats || { runs: 0, ok: 0, fail: 0 },
      hasExtra: Boolean(a.extra && Object.keys(a.extra).length),
      extraKeys: a.extra ? Object.keys(a.extra) : [],
      picture: a.pagesCache?.profile?.picture || "",
      profileName: a.pagesCache?.profile?.name || "",
      pageCount: a.pagesCache?.pages?.length ?? null,
      groupCount: a.groupsCache?.groups?.length ?? null,
    }));
}

export function getAccount(id: string) {
  return getDb().accounts.find((a) => a.id === id) || null;
}

export function createAccount({ platform, label, cookies, proxy, userAgent, note, docIds, extra }: {platform: string; label?: string; cookies: unknown; proxy?: string; userAgent?: string; note?: string; docIds?: object; extra?: object}, { pending = false } = {}) {
  const packs = getPacks({ customOps: getDb().customOps });
  const pack = packs[platform];
  if (!pack) throw new Error(`platform không hỗ trợ: ${platform}`);
  const jar = parseCookies(cookies);
  // pending: lưu kênh trước, đăng nhập sau (chưa có cookie).
  if (!pending && !Object.keys(jar).length) throw new Error("không có cookie nào được cung cấp");

  const waiting = !Object.keys(jar).length;

  const d = getDb();
  // Cùng một người dùng Facebook thì cập nhật kênh cũ: hai bản cùng c_user tự đá phiên nhau và đếm hạn mức riêng.
  const twin = platform === "facebook" && jar.c_user ? d.accounts.find((a) => a.platform === platform && a.cookies?.c_user === jar.c_user) : null;
  if (twin) return updateAccount(twin.id, { cookies, ...(proxy ? { proxy } : {}), ...(userAgent ? { userAgent } : {}), ...(extra ? { extra } : {}) });
  const account = {
    id: id("acc"),
    platform,
    label: String(label || `${pack.accountLabel || pack.label} ${d.accounts.filter((a) => a.platform === platform).length + 1}`),
    note: note || "",
    cookies: jar,
    proxy: normalizeProxy(proxy),
    userAgent: userAgent || "",
    docIds: docIds || {},
    // Kênh chờ cần sẵn hồ sơ để mọi lần "Đăng nhập" dùng lại đúng một hồ sơ.
    extra: { ...(waiting ? { profileId: `pf_${platform}_${Date.now().toString(36)}`, loginMode: "profile", pendingLogin: true } : {}), ...(extra as Record<string, unknown> | undefined) },
    status: "unknown",
    statusText: waiting ? "Chưa đăng nhập" : "",
    createdAt: nowIso(),
    lastUsedAt: null,
    lastCheckedAt: null,
    stats: { runs: 0, ok: 0, fail: 0 },
  };
  d.accounts.push(account);
  healOrphans();
  saveDb();
  log("info", `Thêm account ${account.label} (${platform})`, { accountId: account.id, cookieNames: Object.keys(jar) });
  return maskAccount(account);
}

export function updateAccount(accountId: string, patch: Record<string, unknown> = {}) {
  const account = getAccount(accountId);
  if (!account) throw new Error("không tìm thấy account");
  let firstLogin = false;
  if (patch.cookies !== undefined) {
    const jar = parseCookies(patch.cookies);
    firstLogin = !!account.extra?.pendingLogin && Object.keys(jar).length > 0;
    // Kênh chờ hoá ra là người dùng Facebook đã có: gộp vào kênh cũ (xem createAccount), bỏ kênh chờ.
    const d = getDb();
    const twin = firstLogin && account.platform === "facebook" && jar.c_user ? d.accounts.find((a) => a.id !== account.id && a.platform === "facebook" && a.cookies?.c_user === jar.c_user) : null;
    if (twin) {
      d.accounts.splice(d.accounts.indexOf(account), 1);
      const { label: _label, note: _note, proxy, ...rest } = patch;
      return updateAccount(twin.id, { ...rest, ...(proxy ? { proxy } : {}) });
    }
    if (account.platform === "facebook" && account.cookies?.c_user && jar.c_user && jar.c_user !== account.cookies.c_user) {
      throw new Error(`đây là tài khoản Facebook khác (id ${jar.c_user}, kênh này là ${account.cookies.c_user}) — thêm thành kênh mới, không ghi đè`);
    }
    account.cookies = { ...account.cookies, ...jar };
    delete account.cookies.i_user;
  }
  // Giao diện chỉ thấy proxy đã che: còn "***@" nghĩa là giữ tên đăng nhập và mật khẩu cũ.
  if (typeof patch.proxy === "string" && patch.proxy.includes("//***@")) {
    patch = { ...patch, proxy: patch.proxy.replace("***@", /\/\/([^/]*@)/.exec(normalizeProxy(account.proxy))?.[1] ?? "") };
  }
  if (patch.proxy !== undefined) patch = { ...patch, proxy: normalizeProxy(patch.proxy) };
  for (const key of ["label", "note", "proxy", "userAgent", "platform"]) {
    // Chuỗi rỗng xoá được proxy và ghi chú; các trường khác giữ nguyên.
    if (patch[key] !== undefined && (patch[key] !== "" || key === "proxy" || key === "note")) account[key] = patch[key];
  }
  if (patch.docIds && typeof patch.docIds === "object") account.docIds = { ...account.docIds, ...patch.docIds };
  if (patch.extra && typeof patch.extra === "object") account.extra = { ...(account.extra || {}), ...patch.extra };
  account.status = "unknown";
  if (firstLogin) {
    delete account.extra.pendingLogin;
    account.statusText = "";
    healOrphans();
  }
  saveDb();
  return maskAccount(account);
}

export async function deleteAccount(accountId: string) {
  const d = getDb();
  const idx = d.accounts.findIndex((a) => a.id === accountId);
  if (idx === -1) throw new Error("không tìm thấy account");
  const [removed] = d.accounts.splice(idx, 1);
  // Nhớ mã người dùng để chỉ nối lại khi thêm đúng tài khoản này.
  const identity = accountIdentity(removed);
  if (identity) (d.removedAccounts ||= {})[removed.id] = { platform: removed.platform, identity };
  // Bài hẹn chỉ còn nick này thì về nháp, không để chạy tiếp.
  let drafted = 0;
  for (const p of d.posts || []) {
    if (p.status !== "scheduled" || !p.targets?.length || !p.targets.every((t: { accountId: string }) => t.accountId === removed.id)) continue;
    p.status = "draft";
    drafted++;
  }
  saveDb();
  // Drop the browser profile too — it holds this account's live session.
  const profileId = removed.extra?.profileId;
  if (profileId) {
    try {
      const { removeProfile } = await import("./profiles.js");
      if (!removeProfile(profileId)) log("warn", `Chưa xoá được hồ sơ trình duyệt của ${removed.label} (còn đang mở?). Đóng Chrome rồi xoá thư mục hồ sơ ${profileId}.`);
    } catch (err) {
      log("warn", `Chưa xoá được hồ sơ trình duyệt của ${removed.label}: ${(err as Error).message}`);
    }
  }
  log("info", `Xoá account ${removed.label} (${removed.platform})`);
  return { id: removed.id, drafted };
}

export function accountSecrets(account: Record<string, any>) {
  const cookies = account.cookies || {};
  const extra = Object.fromEntries(
    Object.entries(account.extra || {}).map(([k, v]) => [k, typeof v === "string" ? `${v.slice(0, 4)}…${v.slice(-2)}` : "[object]"]),
  );
  return {
    cookieNames: Object.keys(cookies),
    extra,
    cookiePreview: Object.entries(cookies).map(([k, v]) => `${k}=${maskSecret(v, 3)}`),
  };
}

/** Run the platform's account.check op and persist the result. */
export async function checkAccount(accountId: string) {
  const account = getAccount(accountId);
  if (!account) throw new Error("không tìm thấy account");
  // Facebook: mở bằng Playwright với cookie đã đồng bộ; không có Chrome/lỗi mở trình duyệt thì quay về kiểm tra HTTP.
  // Đang dừng khẩn cấp hoặc đang nghỉ thì không đụng vào phiên, giữ nguyên trạng thái cũ.
  const paused = automationBlock(account.id);
  if (paused) return { ok: false, verdict: "blocked", status: 0, statusText: paused, error: paused, bodyPreview: "" };
  if (account.platform === "facebook") {
    const jarBefore = JSON.stringify(account.cookies);
    const browser = await checkFacebookSession(account).catch((err) => { if (err.wrongUser) return { ok: false, verdict: "expired", url: "", cookies: {} as Record<string, string>, error: err.message as string }; log("warn", `Kiểm tra bằng trình duyệt lỗi, dùng HTTP: ${err.message}`, { accountId }); return null; });
    if (browser) {
      // Đăng nhập lại hoặc đồng bộ cookie trong lúc kiểm tra: giữ bộ mới, bỏ bộ của lượt kiểm tra cũ.
      if (browser.ok && JSON.stringify(account.cookies) === jarBefore) { account.cookies = { ...browser.cookies }; delete account.cookies.i_user; }
      account.lastCheckedAt = nowIso();
      account.status = browser.ok ? "ok" : "bad";
      account.statusText = browser.ok ? "Còn phiên (kiểm tra bằng trình duyệt)" : browser.error;
      // Đăng nhập lại xong thì cảnh báo "Hết phiên" ở Tổng quan và Cảnh báo phải tắt ngay, không đợi nhịp 6 giờ.
      account.health = buildHealth(browser, account.blockedUntil);
      saveDb();
      log(browser.ok ? "info" : "warn", `Check ${account.label}: ${account.statusText}`, { accountId });
      return { ok: browser.ok, verdict: browser.verdict, status: browser.ok ? 200 : 0, statusText: account.statusText, error: browser.ok ? null : browser.error, bodyPreview: browser.url };
    }
  }
  // ChatGPT/Gemini/Muse không có API: mở trang chat bằng trình duyệt, vào được ô nhập là còn phiên.
  if (WEB_PROVIDERS.includes(account.platform)) {
    let verdict = "ok", error = "";
    try {
      const s = await openAiSession(account, { headless: readAiSettings(getDb().settings).headless });
      try { await driverFor(account.platform).newChat(await s.newPage()); } finally { await s.close().catch(() => {}); }
    } catch (caught) {
      const err = asError(caught);
      verdict = err instanceof RateLimitError ? "blocked" : "expired"; error = err.message;
      // Cookie chép từ trình duyệt khác thường bị Google/OpenAI từ chối ngay; hồ sơ Chrome riêng thì không.
      if (verdict === "expired" && !account.extra?.profileId) error += " — cookie chép từ trình duyệt khác không dùng được, bấm «Đăng nhập» để đăng nhập trong Chrome riêng của kênh";
    }
    account.lastCheckedAt = nowIso();
    account.status = verdict === "ok" ? "ok" : verdict === "blocked" ? "blocked" : "bad";
    account.statusText = verdict === "ok" ? "Còn phiên (kiểm tra bằng trình duyệt)" : error;
    saveDb();
    log(verdict === "ok" ? "info" : "warn", `Check ${account.label}: ${account.statusText}`, { accountId });
    return { ok: verdict === "ok", verdict, status: verdict === "ok" ? 200 : 0, statusText: account.statusText, error: error || null, bodyPreview: "" };
  }
  const op = getOp(account.platform, "account.check", { customOps: getDb().customOps }) || getOp(account.platform, "http.request", { customOps: getDb().customOps });
  if (!op) throw new Error(`platform ${account.platform} không có op kiểm tra`);

  const d = getDb();
  const result: {ok: boolean; setCookies: string[]; verdict?: string; status?: number; statusText?: string; error?: string; body?: string} = await executeOp({ account, op, params: {}, settings: d.settings });
  account.cookies = mergeSetCookie(parseCookies(account.cookies), result.setCookies); delete account.cookies.i_user;
  account.lastCheckedAt = nowIso();
  // A blocked request says nothing about the session — don't flag it "bad".
  account.status = result.ok ? "ok" : result.verdict === "blocked" ? "blocked" : "bad";
  account.statusText = result.ok ? `HTTP ${result.status}` : result.error || `HTTP ${result.status}`;
  saveDb();
  log(result.ok ? "info" : "warn", `Check ${account.label}: ${account.statusText}`, { accountId });
  return { ok: result.ok, verdict: result.verdict || null, status: result.status, statusText: result.statusText, error: result.error || null, bodyPreview: String(result.body || "").slice(0, 500) };
}

/** Bulk import: accept a JSON array or newline-separated cookie strings. */
export function bulkImport({ platform, labelPrefix, cookiesText, proxy }: { platform: string; labelPrefix?: string; cookiesText: string; proxy?: string }) {
  let entries: Record<string, string>[] = [];
  const text = String(cookiesText || "").trim();
  if (!text) throw new Error("không có dữ liệu");
  if (text.startsWith("[")) {
    const parsed = JSON.parse(text);
    entries = parsed.map((e: Record<string, any>) => (typeof e === "string" ? { cookies: e } : e));
  } else {
    entries = text.split(/\n+/).filter(Boolean).map((line) => ({ cookies: line.trim() }));
  }
  const created: ReturnType<typeof createAccount>[] = [];
  entries.forEach((entry, idx) => {
    try {
      created.push(
        createAccount({
          platform,
          label: entry.label || `${labelPrefix || platform} ${idx + 1}`,
          cookies: entry.cookies || entry.cookie || entry,
          proxy: entry.proxy || proxy || "",
          userAgent: entry.userAgent || "",
        }),
      );
    } catch (caught) {
      const err = asError(caught);
      log("warn", `Bỏ qua dòng ${idx + 1}: ${err.message}`);
    }
  });
  return { created: created.length, skipped: entries.length - created.length, accounts: created };
}
/**
 * Facebook: joined groups from the server-rendered /groups/joins page.
 * Only the first page (~20) is embedded in the HTML; later pages need the
 * GraphQL doc_id, so hasMore tells the caller the list is partial.
 */
export async function listJoinedGroups(accountId: string, { actAs = "" } = {}) {
  const real = getAccount(accountId);
  const jar = real ? { ...real.cookies } : {};
  if (actAs) jar.i_user = String(actAs); else delete jar.i_user;
  const account = real ? { ...real, cookies: jar } : real;
  if (!account) throw new Error("không tìm thấy account");
  if (account.platform !== "facebook") throw new Error("chỉ hỗ trợ Facebook");
  const d = getDb();
  const base = getOp("facebook", "account.check", { customOps: d.customOps });
  const op = { ...base, url: "https://www.facebook.com/groups/joins/?nav_source=tab" };
  const { url, method, headers } = prepareRequest({ account, op, settings: d.settings });
  const { status, html, location } = await fbGet(account, { url, method, headers });
  if (actAs && /forced_account_switch/.test(location)) throw new Error("Page này đang bị vô hiệu hoá trên Facebook — vào trang của Page bấm \"Kích hoạt lại Trang\" rồi thử lại");
  fbStatusError(status, location);
  const re = /\{"node":\{"id":"(\d+)","viewer_last_visited_time":(\d+|null),"name":("(?:[^"\\]|\\.)*"),"url":("(?:[^"\\]|\\.)*")(?:,"profile_picture":\{"uri":("(?:[^"\\]|\\.)*"))?/g;
  const groups = new Map();
  for (const m of html.matchAll(re)) {
    groups.set(m[1], {
      id: m[1],
      name: JSON.parse(m[3]),
      url: JSON.parse(m[4]),
      picture: m[5] ? JSON.parse(m[5]) : "",
      lastVisitedAt: m[2] !== "null" ? new Date(Number(m[2]) * 1000).toISOString() : null,
    });
  }
  const tail = html.slice(html.indexOf("tab_groups_list"));
  const hasMore = /"has_next_page":true/.test(tail.slice(0, tail.indexOf("page_info") + 300));
  const out = { groups: [...groups.values()], hasMore, at: nowIso() };
  // Trang đầu chưa đủ → mở trình duyệt (Playwright) cuộn lấy hết. Lỗi thì giữ ~20 nhóm đầu và báo.
  let browserError = "";
  if (hasMore) {
    try {
      const all = await scrollJoinedGroups(real, { headless: d.settings.browserHeadless !== false, actAs });
      for (const g of all) groups.set(g.id, { ...g, ...groups.get(g.id), name: groups.get(g.id)?.name || g.name });
      out.groups = [...groups.values()];
      out.hasMore = false;
    } catch (caught) { const e = asError(caught); browserError = `Chỉ lấy được ${out.groups.length} nhóm đầu, mở trình duyệt để lấy đủ bị lỗi: ${e.message}`; }
  }
  // Cache so the composer can list groups without hitting Facebook each time.
  const prev = actAs ? real.pageGroupsCache?.[actAs] : real.groupsCache;
  // Lấy đủ bị lỗi mà cache cũ nhiều nhóm hơn (từ lần trước/extension) → giữ cache cũ, đừng ghi đè bằng ~20 nhóm.
  if (browserError && (prev?.groups?.length || 0) > out.groups.length) return { ...prev, error: browserError };
  if (actAs) real.pageGroupsCache = { ...(real.pageGroupsCache || {}), [actAs]: out }; else real.groupsCache = out;
  saveDb();
  return browserError ? { ...out, error: browserError } : out;
}

// Facebook hay chuyển sang web./m. kèm _rdc=1 (kiểm tra tên miền): chưa phải hết phiên, đi tiếp để thấy đích thật.
const DOMAIN_CHECK_REDIRECT = /^https:\/\/(www|web|m)\.facebook\.com\/[^?#]*\?.*\b_rdc=1\b/;

async function fbGet(account: Record<string, any>, { url, method, headers }: { url: string; method: string; headers: Record<string, string> }) {
  for (let hop = 0; ; hop++) {
    let status, html, location;
    if (account.proxy) {
      const r = await requestViaProxy(account.proxy, { url, method, headers, timeoutMs: 30000 });
      status = r.status;
      html = r.bodyBuffer.toString("utf8");
      location = String(r.headers?.location || "");
    } else {
      const r = await http.request({ url, method, headers, maxRedirects: 0, timeout: 30000, responseType: "text" });
      status = r.status;
      html = r.data;
      location = String(r.headers.location || "");
    }
    if (status >= 300 && status < 400 && hop < 3 && DOMAIN_CHECK_REDIRECT.test(location)) { url = location; continue; }
    return { status, html, location };
  }
}

/** Chỉ kết luận "hết phiên" khi Facebook thật sự đưa về đăng nhập/checkpoint; chuyển hướng khác thì nói rõ đích. */
function fbStatusError(status: number, location: string) {
  if (status >= 300 && status < 400) {
    if (/\/(login|checkpoint|recover)/.test(location)) throw new Error(`Hết phiên: Facebook đưa về ${location}`);
    throw new Error(`Facebook chuyển hướng tới ${location || "(không rõ)"} — chưa chắc hết phiên, bấm Check để kiểm tra bằng trình duyệt`);
  }
  if (status !== 200) throw new Error(`Facebook trả HTTP ${status}`);
}

async function fetchFbHtml(account: Record<string, any>, pageUrl: string) {
  const d = getDb();
  const base = getOp("facebook", "account.check", { customOps: d.customOps });
  const { url, method, headers } = prepareRequest({ account, op: { ...base, url: pageUrl }, settings: d.settings });
  const { status, html, location } = await fbGet(account, { url, method, headers });
  fbStatusError(status, location);
  return html;
}

const JSTR = '("(?:[^"\\\\]|\\\\.)*")';

/**
 * Facebook: the personal profile and the Pages it manages, from the profile
 * switcher embedded in /pages/. The cookie session may currently be "acting as"
 * a Page (i_user cookie); that Page is included too.
 */
async function listManagedPages(accountId: string) {
  const account = getAccount(accountId);
  if (!account) throw new Error("không tìm thấy account");
  if (account.platform !== "facebook") throw new Error("chỉ hỗ trợ Facebook");
  const html = await fetchFbHtml(account, "https://www.facebook.com/pages/?category=your_pages");
  const userId = String(account.cookies?.c_user || "");
  const people = new Map();
  // Khoá đứng trước "id" do Facebook đổi theo đợt (is_profile_plus, delegate_page_id…): nhận mọi khoá phẳng.
  const re = new RegExp(`\\{"profile":\\{[^{}]*?"id":"(\\d+)","name":${JSTR}(?:,"profile_picture":\\{"uri":${JSTR})?`, "g");
  for (const m of html.matchAll(re)) {
    people.set(m[1], { id: m[1], name: JSON.parse(m[2]), picture: m[3] ? JSON.parse(m[3]) : "" });
  }
  // The profile the session is acting as right now (often a Page).
  const actingId = String(account.cookies?.i_user || "");
  const actingRe = /"profile_type_name_for_content":"PAGE","profile_picture":\{"uri":("(?:[^"\\]|\\.)*")/;
  const actingM = html.match(/"is_additional_profile_plus":true,"id":"(\d+)"/);
  const curId = actingId || actingM?.[1];
  if (curId && !people.has(curId)) {
    const nm = html.match(new RegExp(`"id":"${curId}","name":${JSTR}`));
    const pic = html.match(actingRe);
    if (nm) people.set(curId, { id: curId, name: JSON.parse(nm[1]), picture: pic ? JSON.parse(pic[1]) : "" });
  }
  // Không đọc được mà Facebook vẫn đếm có Trang = đổi cấu trúc: báo lỗi, đừng ghi đè cache bằng danh sách rỗng.
  if (!people.size && /"profile_switcher_eligible_profiles":\{"count":[1-9]/.test(html)) throw new Error("không đọc được danh sách Trang — có thể Facebook đã đổi giao diện");
  const profile = people.get(userId) || { id: userId, name: account.label, picture: "" };
  people.delete(userId);
  const out = { profile, pages: [...people.values()].map((p) => ({ ...p, url: `https://www.facebook.com/profile.php?id=${p.id}` })), at: nowIso() };
  account.pagesCache = out;
  saveDb();
  return out;
}

/** Everything a Facebook account can publish to: profile, pages, groups. */
export async function listDestinations(accountId: string, { cached = false } = {}) {
  const account = getAccount(accountId);
  if (!account) throw new Error("không tìm thấy account");
  if (account.platform !== "facebook") {
    return { profile: { id: account.id, name: account.label, picture: "" }, pages: [], groups: [], instagram: [], at: null };
  }
  let pages = account.pagesCache;
  let groups = account.groupsCache;
  // `cached` chỉ đọc cache: mở trang hay mở form không được tự mở trình duyệt bằng tài khoản thật.
  if (!cached) {
    pages = await listManagedPages(accountId).catch((e) => ({ error: e.message, pages: [], profile: null }));
    groups = await listJoinedGroups(accountId).catch((e) => ({ error: e.message, groups: [] }));
  }
  const readAt = cached ? pages?.at || groups?.at || null : nowIso();
  pages ||= { pages: [], profile: null };
  groups ||= { groups: [] };
  return {
    profile: pages.profile || { id: account.cookies?.c_user || "", name: account.label, picture: "" },
    pages: pages.pages || [],
    groups: groups.groups || [],
    groupsHasMore: Boolean(groups.hasMore),
    instagram: [],
    errors: [pages.error, groups.error].filter(Boolean),
    at: readAt,
  };
}
