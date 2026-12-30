import { parseProxy } from "../social/browser-session.js";
import { chromium, type BrowserContext } from "playwright-core";
import { getDb, log } from "../../../infrastructure/store.js";
import { getPacks } from "../platforms/ops.js";
import { createAccount, getAccount, updateAccount, checkAccount } from "./accounts.js";
import { id, nowIso } from "../../../infrastructure/util.js";
import { profileDir, ensureProfile, launchOptions, lockProfile, unlockProfile } from "./profiles.js";

/**
 * Direct login (method 2): open a real Chrome window with a dedicated,
 * persistent profile for that channel, let the user sign in however they like
 * (email/password, saved password, 2FA, QR, Google, phone…), then capture the
 * resulting cookies and save them as an account.
 *
 * Nothing about the password is ever read or stored — we only wait until the
 * login cookies appear in the profile, which is exactly what a person's own
 * browser would end up with.
 */

const SESSIONS = new Map();
const MAX_MS = 10 * 60_000; // 10 minutes to finish logging in
const POLL_MS = 1500;

/**
 * Cookies that prove "signed in". These are the definitive auth cookie pairs;
 * auxiliary ones (fr / presence / tt_csrf…) can lag a few seconds behind and
 * must not keep the user waiting.
 */
const CORE_COOKIES: Record<string, string[]> = {
  facebook: ["c_user", "xs"],
  tiktok: ["sessionid"],
  zalo: ["zpsid"],
};

function coreCookiesFor(platform: string) {
  if (CORE_COOKIES[platform]) return CORE_COOKIES[platform];
  const packs = getPacks({ customOps: getDb().customOps });
  return (packs[platform]?.requiredCookies || []).slice(0, 2);
}

const KEEP_FINISHED_MS = 60 * 60_000;

/** Drop finished sessions after an hour so the list does not grow forever. */
function prune() {
  const now = Date.now();
  for (const [sid, s] of SESSIONS) {
    const finished = ["done", "error", "timeout", "cancelled", "closed"].includes(s.status);
    if (finished && now - new Date(s.startedAt).getTime() > KEEP_FINISHED_MS) SESSIONS.delete(sid);
  }
}

export function listLoginSessions() {
  prune();
  return [...SESSIONS.values()].map((s) => ({
    id: s.id,
    platform: s.platform,
    label: s.label,
    status: s.status,
    message: s.message,
    accountId: s.accountId || null,
    profileId: s.profileId,
    startedAt: s.startedAt,
    cookiesFound: s.cookiesFound,
  }));
}

export function getLoginSession(sessionId: string) {
  const s = SESSIONS.get(sessionId);
  if (!s) return null;
  const { browser, context, ...rest } = s;
  return rest;
}

/**
 * Mở Chrome có cửa sổ bằng hồ sơ của kênh để người dùng tự thao tác; app không làm gì trong đó.
 * Không qua `assertAutomation`: dừng khẩn cấp chỉ chặn việc tự động. Đóng cửa sổ thì nhả hồ sơ.
 */
export async function openAccountBrowser(accountId: string) {
  const account = getAccount(accountId);
  if (!account) throw new Error("không tìm thấy account");
  const profileId = account.extra?.profileId;
  if (!profileId || account.extra?.pendingLogin) throw new Error("kênh này chưa đăng nhập: bấm «Đăng nhập» trước");
  const url = getPacks({ customOps: getDb().customOps })[account.platform]?.loginUrl;
  if (!lockProfile(profileId)) throw new Error("hồ sơ đang được dùng (cửa sổ đang mở hoặc app đang chạy việc), thử lại sau");

  let context: BrowserContext | undefined;
  try {
    const options = launchOptions({ headless: false, proxy: parseProxy(account.proxy) });
    context = await chromium.launchPersistentContext(ensureProfile(profileId), { ...options, viewport: null, args: [...options.args, "--start-maximized"] });
    context.once("close", () => unlockProfile(profileId));
    const page = context.pages()[0] || (await context.newPage());
    if (url) await page.goto(url, { waitUntil: "domcontentloaded" }).catch(() => {});
  } catch (err) {
    // Chrome còn mở mà đã nhả hồ sơ thì việc khác sẽ mở chồng lên cùng hồ sơ.
    await context?.close().catch(() => {});
    unlockProfile(profileId);
    throw err;
  }
  return { message: `Đã mở trình duyệt của ${account.label}. Đóng cửa sổ khi xong để app dùng lại tài khoản.` };
}

export async function cancelLoginSession(sessionId: string) {
  const s = SESSIONS.get(sessionId);
  if (!s) throw new Error("không tìm thấy phiên đăng nhập");
  if (["done", "error", "timeout", "closed", "cancelled"].includes(s.status)) return { id: s.id, status: s.status };
  s.cancelled = true;
  s.status = "cancelled";
  s.message = "Đã huỷ";
  return { id: s.id, status: s.status };
}

/**
 * Start a login session. Returns immediately; the browser opens in the
 * background and the session object is updated as the user signs in.
 */
export async function startLoginSession({ platform, label = "", proxy = "", accountId = "" }: { platform?: string; label?: string; proxy?: string; accountId?: string }) {
  // Đăng nhập lại cho kênh có sẵn: dùng đúng nền tảng/proxy/hồ sơ của kênh đó, xong thì cập nhật cookie thay vì tạo kênh mới.
  const existing = accountId ? getAccount(accountId) : null;
  if (accountId && !existing) throw new Error("không tìm thấy account");
  if (existing) { platform = existing.platform; label = existing.label; proxy = proxy || existing.proxy || ""; }
  const packs = getPacks({ customOps: getDb().customOps });
  const pack = platform && packs[platform];
  if (!pack) throw new Error(`platform không hỗ trợ: ${platform}`);

  const sessionId = id("login");
  const profileId = existing?.extra?.profileId || `pf_${platform}_${Date.now().toString(36)}`;
  if (!lockProfile(profileId)) throw new Error("profile đang được dùng, thử lại sau");
  // Lưu kênh trước khi mở Chrome: đóng cửa sổ hay đăng nhập lỗi thì kênh vẫn còn để bấm «Đăng nhập» lại.
  let account;
  try {
    account = existing || createAccount({ platform: platform!, label, proxy, cookies: {}, note: "Đăng nhập trực tiếp bằng Chrome (profile bền)", extra: { profileId, loginMode: "profile" } }, { pending: true });
  } catch (err) {
    unlockProfile(profileId);
    throw err;
  }

  const session = {
    id: sessionId,
    platform,
    label: account.label,
    proxy,
    profileId,
    status: "opening",
    message: "Đang mở cửa sổ Chrome…",
    startedAt: nowIso(),
    cookiesFound: 0,
    cancelled: false,
    context: null,
    browser: null,
    accountId: account.id,
  };
  SESSIONS.set(sessionId, session);

  // Fire and forget — the HTTP request returns right away.
  runLogin(session, pack).catch((err) => {
    if (session.cancelled) return;
    session.status = "error";
    session.message = err.message;
    log("warn", `Đăng nhập trực tiếp thất bại: ${err.message}`, { platform });
  });

  return { id: session.id, status: session.status, accountId: session.accountId, message: "Đã mở cửa sổ Chrome. Hãy đăng nhập trong cửa sổ đó." };
}

async function runLogin(session: Record<string, any>, pack: Record<string, any>) {
  try {
    await runLoginInner(session, pack);
  } finally {
    await session.context?.close().catch(() => {});
    session.context = null;
    unlockProfile(session.profileId);
  }
}

async function runLoginInner(session: Record<string, any>, pack: Record<string, any>) {
  const { platform, profileId, proxy } = session;
  ensureProfile(profileId);
  const dir = profileDir(profileId);

  const context = await chromium.launchPersistentContext(dir, {
    ...launchOptions({ headless: false, proxy: parseProxy(proxy) }),
    viewport: null,
    args: [...launchOptions({ headless: false }).args, "--start-maximized"],
  });
  session.context = context;
  if (session.cancelled) return;
  const page = context.pages()[0] || (await context.newPage());
  page.setDefaultTimeout(30000);
  if (session.cancelled) return;
  session.status = "waiting";
  session.message = "Đang chờ đăng nhập… hãy đăng nhập trong cửa sổ Chrome vừa mở.";
  await page.goto(pack.loginUrl, { waitUntil: "domcontentloaded" }).catch(() => {});

  // Test hook: simulate an already-completed login so the capture/save path can
  // be verified without real credentials. Never set in normal operation.
  if (process.env.LOGIN_TEST_COOKIES) {
    const domain = pack.cookieDomain || ".facebook.com";
    const cookies = process.env.LOGIN_TEST_COOKIES.split(";")
      .map((kv) => kv.trim().split("="))
      .filter(([k, v]) => k && v !== undefined)
      .map(([k, ...rest]) => ({ name: k, value: rest.join("="), domain, path: "/", secure: true }));
    await context.addCookies(cookies).catch(() => {});
  }

  const required = coreCookiesFor(platform);
  const deadline = Date.now() + MAX_MS;
  let userAgent = "";

  while (Date.now() < deadline) {
    if (session.cancelled) return;
    if (context.pages().length === 0) {
      // User closed the window before finishing.
      session.status = "closed";
      session.message = "Cửa sổ đã đóng trước khi đăng nhập xong.";
      return;
    }

    const cookies = await context.cookies().catch(() => []);
    let jar = jarFrom(cookies, pack.cookieDomain);
    // Muse dùng Meta OIDC trên muse.ai + meta.ai; cookie phiên có thể nằm ở .meta.ai hoặc đổi tên so với abra_sess.
    const authJar = platform === "muse" ? { ...jarFrom(cookies, ".meta.ai"), ...jar } : jar;
    session.cookiesFound = Object.keys(authJar).length;
    // Cookie phiên có thể bị tách thành name.0 / name.1 (ChatGPT) — coi tiền tố là có.
    const missing = required.filter((c: string) => !authJar[c] && !Object.keys(authJar).some((k) => k.startsWith(`${c}.`)));
    const museSignedIn = platform === "muse" && missing.length > 0 && Object.keys(authJar).length > 0 && await isMuseSignedInPage(context);

    if (required.length === 0 || missing.length === 0 || museSignedIn) {
      // Core auth cookies are here. Give the page a moment to set the
      // auxiliary cookies too, so the saved jar matches a real browser.
      let prev = Object.keys(jar).length;
      for (let w = 0; w < 5; w++) {
        await new Promise((r) => setTimeout(r, 800));
        const again = jarFrom(await context.cookies().catch(() => []), pack.cookieDomain);
        const size = Object.keys(again).length;
        jar = again;
        if (size <= prev) break; // stopped growing — it's settled
        prev = size;
      }
      if (platform === "muse" && Object.keys(jar).length === 0) {
        jar = jarFrom(await context.cookies().catch(() => []), ".meta.ai");
      }
      const names = Object.keys(jar);
      session.cookiesFound = names.length;

      // Logged in. Keep the profile's own UA so later runs match this window.
      const p = context.pages()[0];
      userAgent = await p.evaluate(() => navigator.userAgent).catch(() => "");

      // Zalo: thư viện chat cần imei (localStorage z_uuid) + cookie zpw_sek của chat.zalo.me.
      const extra: {profileId: string; loginMode: string; imei?: string} = { profileId, loginMode: "profile" };
      if (platform === "zalo") {
        try {
          if (!/chat\.zalo\.me/.test(p.url())) await p.goto("https://chat.zalo.me/", { waitUntil: "domcontentloaded", timeout: 30000 });
          for (let w = 0; w < 20 && !extra.imei; w++) {
            extra.imei = await p.evaluate(() => localStorage.getItem("z_uuid") || "").catch(() => "");
            if (!extra.imei) await new Promise((r) => setTimeout(r, 1000));
          }
          const all = jarFrom(await context.cookies().catch(() => []), pack.cookieDomain);
          for (const [k, v] of Object.entries(all)) jar[k] = v;
        } catch {}
        if (!extra.imei) delete extra.imei;
      }
      const names2 = Object.keys(jar);

      if (session.cancelled) return;
      const cookies = names2.map((k) => `${k}=${jar[k]}`).join("; ");
      let account;
      try {
        account = updateAccount(session.accountId, { cookies, proxy, userAgent, extra });
      } catch (err) {
        // Bị từ chối (đăng nhập nhầm người): xoá phiên người đó khỏi hồ sơ của kênh, lần sau đăng nhập lại được.
        await context.clearCookies().catch(() => {});
        throw err;
      }

      session.accountId = account.id;
      // Refresh the status badge in the background; a failure here must not
      // turn a successful login into an error.
      checkAccount(account.id).catch(() => {});
      session.status = "done";
      session.message = `Đã đăng nhập và lưu kênh ${session.label}.`;
      log("info", `Đăng nhập trực tiếp OK: ${session.label} (${platform}) — ${names.length} cookie`, { accountId: account.id });

      // Give the profile a moment to flush cookies/localStorage to disk.
      await new Promise((r) => setTimeout(r, 1200));
      return;
    }

    session.message = `Đang chờ đăng nhập… (${required.length - missing.length}/${required.length} cookie)`;
    await new Promise((r) => setTimeout(r, POLL_MS));
  }

  session.status = "timeout";
  session.message = `Hết thời gian chờ (${Math.round(MAX_MS / 60000)} phút) mà chưa thấy cookie đăng nhập.`;
}

/** Keep cookies belonging to the platform's domain. */
function jarFrom(cookies: {name:string; value:string; domain:string}[], cookieDomain: string) {
  const bare = String(cookieDomain || "").replace(/^\./, "");
  const jar: Record<string, string> = {};
  for (const c of cookies) {
    const dom = String(c.domain || "").replace(/^\./, "");
    if (bare && !(dom === bare || dom.endsWith(`.${bare}`))) continue;
    jar[c.name] = c.value;
  }
  return jar;
}

/** Kiểm tra trang Muse đã vào giao diện chat thật (hết màn đăng nhập OIDC / native-auth-access-pane) hay chưa. */
async function isMuseSignedInPage(context: import("playwright-core").BrowserContext) {
  for (const p of context.pages()) {
    const url = p.url();
    if (!/^https:\/\/(?:www\.)?(?:muse|meta)\.ai\//i.test(url)) continue;
    if (/\/(login|accounts|oidc\/logged-out|auth_platform)/i.test(url)) continue;
    const ready = await p.evaluate(() => {
      const isVisible = (el: Element | null) => {
        if (!el) return false;
        const st = window.getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden" || st.opacity === "0") return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      if (isVisible(document.querySelector('[data-testid="native-auth-access-pane"]'))) return false;
      const inputs = document.querySelectorAll("textarea, [contenteditable='true'][role='textbox'], [role='textbox'][contenteditable='true']");
      return [...inputs].some((el) => isVisible(el));
    }).catch(() => false);
    if (ready) return true;
  }
  return false;
}

