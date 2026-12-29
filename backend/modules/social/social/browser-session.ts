import fs from "node:fs";
import path from "node:path";
import { chromium, type BrowserContext, type Page, type Browser } from "playwright-core";
import { DATA_DIR, getDb, saveDb } from "../../../infrastructure/store.js";
import { getPacks } from "../platforms/ops.js";
import {
  browserExecutable,
  realUserAgent,
  STEALTH_ARGS,
  profileDir,
  hasProfile,
  lockProfile,
  unlockProfile,
} from "../accounts/profiles.js";
import { assertAutomation, noteFailure } from "../accounts/guard.js";
import { normalizeProxy } from "../platforms/proxy.js";

/**
 * Real-browser driver for Facebook: loads an account's cookies into a fresh
 * Chromium context and clicks through the UI like a person. Used for things
 * the cookie/GraphQL path can't do without captured doc_ids (posting into
 * groups, profile, Pages; commenting; reading group feeds).
 */

export interface BrowserAccount {
  id: string;
  platform: string;
  label?: string;
  cookies?: Record<string, string>;
  proxy?: string;
  userAgent?: string;
  extra?: {profileId?: string; loginMode?: string; imei?: string; z_uuid?: string; pendingLogin?: boolean};
}

export function parseProxy(p?: string) {
  const normalized = normalizeProxy(p);   // ném lỗi khi sai, không mở Chrome không proxy
  if (!normalized) return undefined;
  const u = new URL(normalized);
  return { server: `${u.protocol}//${u.host}`, username: decodeURIComponent(u.username) || undefined, password: decodeURIComponent(u.password) || undefined };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const jitter = (min: number, max: number) => sleep(min + Math.random() * (max - min));

/**
 * Open a browser session for an account.
 *
 * If the account was captured by direct login it has a persistent profile; we
 * reopen that same profile so the fingerprint (UA, GPU, fonts, caches) is the
 * one that logged in. Otherwise we fall back to a throwaway context seeded with
 * the account's cookies.
 *
 * `actAs` = Page id to act as (sets i_user). `headless` defaults to true for
 * background jobs; the profile is still reused, only the window is invisible.
 * `locale` = ngôn ngữ trình duyệt (mặc định vi-VN).
 */
export async function openSession(account: BrowserAccount, { actAs = "", headless = true, locale = "vi-VN" } = {}) {
  if (!browserExecutable()) throw new Error("không tìm thấy Chrome/Chromium trên máy");

  assertAutomation(account.id);
  if (account.extra?.pendingLogin) throw Object.assign(new Error("kênh này chưa đăng nhập: bấm «Đăng nhập» ở danh sách tài khoản"), { limit: true });

  const profileId = account?.extra?.profileId;
  const owned = !!profileId && hasProfile(profileId);
  let useProfile = owned && lockProfile(profileId);
  // Facebook: không mở phiên thứ hai bằng cookie chép ra (dấu vân tay khác dễ bị khoá) — chờ hồ sơ rảnh.
  if (owned && !useProfile && account.platform === "facebook") {
    for (let i = 0; i < 90 && !useProfile; i++) {
      await sleep(1000);
      useProfile = lockProfile(profileId);
    }
    if (!useProfile) throw Object.assign(new Error("hồ sơ trình duyệt của tài khoản đang bận, thử lại sau"), { limit: true, skipped: true });
  }

  if (profileId && useProfile) {
    const context = await chromium
      .launchPersistentContext(profileDir(profileId), {
        headless,
        executablePath: browserExecutable(),
        args: [...STEALTH_ARGS, "--start-maximized"],
        locale,
        timezoneId: "Asia/Saigon",
        userAgent: headless ? realUserAgent() : undefined, // UA đã lưu sẽ cũ khi Chrome lên bản mới
        viewport: null,
        proxy: parseProxy(account.proxy),
        ignoreDefaultArgs: ["--enable-automation"],
      })
      .catch(async (err) => {
        unlockProfile(profileId);
        throw err;
      });

    // Chuẩn bị phiên hỏng giữa chừng: đóng Chrome và nhả hồ sơ, không để "đang bận" tới khi khởi động lại.
    try {
      // The profile is the source of truth: Facebook rotates cookies there, so
      // pull the live jar back into the database instead of overwriting the
      // profile with a possibly stale copy.
      const live = await liveJar(context, cookieDomain(account.platform));
      // c_user trong DB là danh tính của kênh. Hồ sơ đang giữ người khác (đăng nhập lại nhầm) thì dừng;
      // hồ sơ đã đăng xuất thì không chép đè, để danh tính không bị mất.
      const owner = account.platform === "facebook" ? account.cookies?.c_user : "";
      if (owner && live.c_user && live.c_user !== owner) {
        throw Object.assign(new Error(`hồ sơ trình duyệt đang đăng nhập tài khoản Facebook khác (id ${live.c_user}, kênh này là ${owner}) — bấm «Đăng nhập» và vào đúng tài khoản`), { fatal: true, wrongUser: true });
      }
      if (Object.keys(live).length && (!owner || live.c_user)) syncAccountCookies(account, live);

      const jar: Record<string, string> = { ...(account.cookies || {}) };
      if (actAs) jar.i_user = actAs;
      else delete jar.i_user;
      if (!Object.keys(live).length) await seedCookies(context, jar, cookieDomain(account.platform)).catch(() => {});
      else if (account.platform === "facebook") {
        await context.clearCookies({ name: "i_user" }).catch(() => {});
        if (actAs) await seedCookies(context, { i_user: actAs }, COOKIE_DOMAINS.facebook).catch(() => {});
      }
      const page = context.pages()[0] || (await context.newPage());
      page.setDefaultTimeout(25000);
      return wrapSession({ context, page, profileId, accountId: account.id });
    } catch (err) {
      await context.close().catch(() => {});
      unlockProfile(profileId);
      throw err;
    }
  }

  const browser = await chromium.launch({
    headless,
    executablePath: browserExecutable(),
    args: STEALTH_ARGS,
    ignoreDefaultArgs: ["--enable-automation"],
  });
  try {
    const context = await browser.newContext({
      userAgent: headless ? realUserAgent() : account.userAgent,
      locale,
      timezoneId: "Asia/Saigon",
      viewport: { width: 1280, height: 900 },
      proxy: parseProxy(account.proxy),
    });
    const jar: Record<string, string> = { ...(account.cookies || {}) };
    if (actAs) jar.i_user = actAs;
    else delete jar.i_user; // act as the person, not whatever Page was last selected
    await seedCookies(context, jar, cookieDomain(account.platform));
    const page = await context.newPage();
    page.setDefaultTimeout(22000);
    return wrapSession({ context, page, browser, accountId: account.id });
  } catch (err) {
    await browser.close().catch(() => {});
    throw err;
  }
}

const LOGIN_FORM = 'input[name="pass"], form[action*="/login"]';

/**
 * Kiểm tra phiên Facebook bằng chính trình duyệt Playwright (nạp cookie → mở /me), thay cho request thô từ Node
 * vốn hay bị Facebook chuyển hướng/chặn rồi báo "hết phiên" oan. Trả cookie sống trong trình duyệt để lưu lại.
 */
export async function checkFacebookSession(account: BrowserAccount, { headless = true } = {}) {
  const s = await openSession(account, { headless });
  try {
    await s.page.goto("https://www.facebook.com/me", { waitUntil: "domcontentloaded", timeout: 30000 });
    await s.page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
    const url = s.page.url();
    const cookies = await liveJar(s.context, COOKIE_DOMAINS.facebook);
    const loginForm = await s.page.locator(LOGIN_FORM).first().isVisible().catch(() => false);
    if (/\/checkpoint/.test(url)) return { ok: false, verdict: "expired", url, cookies, error: "Tài khoản bị checkpoint (Facebook yêu cầu xác minh)" };
    if (/\/(login|recover)/.test(url) || loginForm || !cookies.c_user) return { ok: false, verdict: "expired", url, cookies, error: `Hết phiên: trình duyệt bị đưa về trang đăng nhập (${url})` };
    return { ok: true, verdict: "ok", url, cookies };
  } finally {
    await s.close();
  }
}

/** Read the platform's cookies out of an open context. */
async function liveJar(context: BrowserContext, domain: string) {
  const cookies = await context.cookies().catch(() => []);
  const bare = String(domain || "").replace(/^\./, "");
  const jar: Record<string, string> = {};
  for (const c of cookies) {
    const dom = String(c.domain || "").replace(/^\./, "");
    if (bare && !(dom === bare || dom.endsWith(`.${bare}`))) continue;
    jar[c.name] = c.value;
  }
  return jar;
}

/** Persist the profile's live cookies so server-side checks stay in sync. */
function syncAccountCookies(account: BrowserAccount, jar: Record<string, string>) {
  try {
    const d = getDb();
    const row = d.accounts.find((a) => a.id === account.id);
    if (!row) return;
    const next = { ...jar };
    delete next.i_user; // acting-as-Page is per call (actAs), never stored
    if (account.extra?.loginMode === "profile" && row.cookies?.i_user) next.i_user = row.cookies.i_user;
    const changed = Object.keys(next).length !== Object.keys(row.cookies || {}).length ||
      Object.entries(next).some(([k, v]) => (row.cookies || {})[k] !== v);
    if (!changed) return;
    row.cookies = next;
    row.updatedAt = new Date().toISOString();
    saveDb();
    Object.assign(account, { cookies: next });
  } catch {}
}

const COOKIE_DOMAINS: Record<string, string> = { facebook: ".facebook.com", tiktok: ".tiktok.com", zalo: ".zalo.me" };

/** Miền cookie của nền tảng: bảng cố định, không có thì lấy từ pack (ChatGPT/Gemini/Muse…). */
const cookieDomain = (platform: string) => COOKIE_DOMAINS[platform] || getPacks({ customOps: getDb().customOps })[platform]?.cookieDomain || ".facebook.com";

/** Load a cookie jar into a context, scoped to the account's platform domain. */
async function seedCookies(context: BrowserContext, jar: Record<string, string>, domain = ".facebook.com") {
  const cookies: Array<Parameters<BrowserContext["addCookies"]>[0][number]> = [];
  for (const [name, value] of Object.entries(jar)) {
    if (value === undefined || value === null) continue;
    // __Host-* bị Chromium từ chối nếu có Domain: đặt theo url (ChatGPT/Gemini có loại cookie này).
    const where = name.startsWith("__Host-") ? { url: `https://${domain.replace(/^\./, "")}/` } : { domain, path: "/" };
    cookies.push({
      name,
      value: String(value),
      ...where,
      secure: true,
      httpOnly: ["xs", "fr", "datr", "sb", "presence"].includes(name),
      sameSite: "None",
    });
  }
  if (cookies.length) await context.addCookies(cookies);
}

const SHOTS_KEPT = 200;
/** Ảnh chụp lỗi chỉ giữ số mới nhất; tên bắt đầu bằng mốc thời gian nên xếp theo tên là theo tuổi. */
export function pruneShots(dir: string, keep = SHOTS_KEPT) {
  const old = fs.readdirSync(dir).filter((n) => /^\d{13}-.*\.png$/.test(n)).sort().slice(0, -keep);
  for (const name of old) fs.rmSync(path.join(dir, name), { force: true });
}

function wrapSession({ context, page, browser, profileId, accountId }: {context: BrowserContext; page: Page; browser?: Browser; profileId?: string; accountId: string}) {
  return {
    page,
    context,
    profileId: profileId || null,
    async close() {
      // Nền tảng đòi xác minh → cho tài khoản nghỉ, chủ tài khoản tự xử lý.
      if (/\/checkpoint\b/.test(page.url?.() || "")) noteFailure(accountId, new Error("checkpoint"));
      await context.close().catch(() => {});
      if (browser) await browser.close().catch(() => {});
      if (profileId) unlockProfile(profileId);
    },
    async shot(name: string) {
      const dir = path.join(DATA_DIR, "shots");
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${Date.now()}-${name}.png`);
      await page.screenshot({ path: file }).catch(() => {});
      pruneShots(dir);
      return file;
    },
  };
}

/**
 * Phiên cho bước viết lại bằng web chat AI: một trình duyệt, nhiều tab dùng chung context
 * (một profile chỉ mở được một phiên, nên không mở thêm phiên cho mỗi tab).
 */
export async function openAiSession(account: BrowserAccount, { headless = true } = {}) {
  const s = await openSession(account, { headless });
  return {
    async newPage() {
      const page = await s.context.newPage();
      page.setDefaultTimeout(30000);
      return page;
    },
    close: () => s.close(),
  };
}

export async function assertLoggedIn(page: Page) {
  const url = page.url();
  // Facebook hay hiện form đăng nhập ngay tại URL thường (/, /me, nhóm) chứ không chuyển sang /login.
  // Form có thể hiện chậm vài giây (trang nhóm), còn mất cookie c_user thì biết ngay.
  const noUser = /^https:\/\/([\w-]+\.)?facebook\.com\//.test(url)
    && !(await page.context().cookies("https://www.facebook.com")).some((c) => c.name === "c_user");
  const loggedOut = /\/(login|checkpoint)/.test(url) || noUser || await page.locator(LOGIN_FORM).first().isVisible().catch(() => false);
  if (loggedOut) throw Object.assign(new Error(url.includes("checkpoint") ? "tài khoản bị checkpoint" : "phiên đăng nhập đã hết, cần cập nhật cookie"), { fatal: true });
}

export async function dismissPopups(page: Page) {
  for (const name of [/^(Không phải bây giờ|Not now)$/i]) {
    const b = page.getByRole("button", { name }).first();
    if (await b.isVisible().catch(() => false)) await b.click().catch(() => {});
  }
}
