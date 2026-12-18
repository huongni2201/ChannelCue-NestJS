import { asError } from "../../../infrastructure/errors.js";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { chromium, type BrowserContext, type Page, type Browser } from "playwright-core";
import { DATA_DIR, getDb, saveDb } from "../../../infrastructure/store.js";
import { getPacks } from "../platforms/ops.js";
import { parseCount } from "./parse-count.js";
import {
  browserExecutable,
  realUserAgent,
  stealthScript,
  STEALTH_ARGS,
  profileDir,
  hasProfile,
  lockProfile,
  unlockProfile,
} from "../accounts/profiles.js";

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
  extra?: {profileId?: string; loginMode?: string; imei?: string; z_uuid?: string};
}

type MediaFile = {type?: string; name?: string; dataUrl?: string};
type Destination = {type: string; targetId: string};

function parseProxy(p?: string) {
  if (!p) return undefined;
  try {
    const u = new URL(p.includes("://") ? p : `http://${p}`);
    return { server: `${u.protocol}//${u.host}`, username: decodeURIComponent(u.username) || undefined, password: decodeURIComponent(u.password) || undefined };
  } catch {
    return undefined;
  }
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

  const profileId = account?.extra?.profileId;
  const useProfile = profileId && hasProfile(profileId) && lockProfile(profileId);

  if (useProfile) {
    const context = await chromium
      .launchPersistentContext(profileDir(profileId), {
        headless,
        executablePath: browserExecutable(),
        args: [...STEALTH_ARGS, "--start-maximized"],
        locale,
        timezoneId: "Asia/Saigon",
        userAgent: headless ? account.userAgent || realUserAgent() : undefined,
        viewport: null,
        proxy: parseProxy(account.proxy),
        ignoreDefaultArgs: ["--enable-automation"],
      })
      .catch(async (err) => {
        unlockProfile(profileId);
        throw err;
      });

    await context.addInitScript(stealthScript).catch(() => {});

    // The profile is the source of truth: Facebook rotates cookies there, so
    // pull the live jar back into the database instead of overwriting the
    // profile with a possibly stale copy.
    const live = await liveJar(context, cookieDomain(account.platform));
    if (Object.keys(live).length) syncAccountCookies(account, live);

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
    return wrapSession({ context, page, profileId, owned: true });
  }

  const browser = await chromium.launch({
    headless,
    executablePath: browserExecutable(),
    args: STEALTH_ARGS,
    ignoreDefaultArgs: ["--enable-automation"],
  });
  const context = await browser.newContext({
    userAgent: account.userAgent || (headless ? realUserAgent() : undefined),
    locale,
    timezoneId: "Asia/Saigon",
    viewport: { width: 1280, height: 900 },
    proxy: parseProxy(account.proxy),
  });
  await context.addInitScript(stealthScript).catch(() => {});
  const jar: Record<string, string> = { ...(account.cookies || {}) };
  if (actAs) jar.i_user = actAs;
  else delete jar.i_user; // act as the person, not whatever Page was last selected
  await seedCookies(context, jar, cookieDomain(account.platform)).catch(async (err) => { await browser.close().catch(() => {}); throw err; });
  const page = await context.newPage();
  page.setDefaultTimeout(22000);
  return wrapSession({ context, page, browser, owned: false });
}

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
    const loginForm = await s.page.locator('input[name="pass"], form[action*="/login"]').first().isVisible().catch(() => false);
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

function wrapSession({ context, page, browser, profileId }: {context: BrowserContext; page: Page; browser?: Browser; profileId?: string; owned: boolean}) {
  return {
    page,
    context,
    profileId: profileId || null,
    async close() {
      await context.close().catch(() => {});
      if (browser) await browser.close().catch(() => {});
      if (profileId) unlockProfile(profileId);
    },
    async shot(name: string) {
      const dir = path.join(DATA_DIR, "shots");
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${Date.now()}-${name}.png`);
      await page.screenshot({ path: file }).catch(() => {});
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

async function assertLoggedIn(page: Page) {
  const url = page.url();
  if (/\/(login|checkpoint)/.test(url)) throw Object.assign(new Error(url.includes("checkpoint") ? "tài khoản bị checkpoint" : "phiên đăng nhập đã hết, cần cập nhật cookie"), { fatal: true });
}

async function dismissPopups(page: Page) {
  for (const name of [/^(Không phải bây giờ|Not now)$/i]) {
    const b = page.getByRole("button", { name }).first();
    if (await b.isVisible().catch(() => false)) await b.click().catch(() => {});
  }
}

// Human-ish typing: chunks with small random pauses.
async function typeHuman(page: Page, text: string) {
  for (const line of String(text).split("\n")) {
    if (line) await page.keyboard.type(line, { delay: 25 + Math.random() * 40 });
    await page.keyboard.press("Shift+Enter");
  }
  await page.keyboard.press("Backspace");
}

async function writeMediaFiles(media: MediaFile[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "revid-media-"));
  return media.map((m, i) => {
    const [, b64 = ""] = String(m.dataUrl).split(",");
    const ext = ((m.type || "").split("/")[1] || "bin").replace(/[^a-z0-9]/gi, "");
    const file = path.join(dir, `${i}-${(m.name || "file").replace(/[^\w.-]/g, "_")}`.replace(/(\.[a-z0-9]+)?$/i, `.${ext}`));
    fs.writeFileSync(file, Buffer.from(b64, "base64"));
    return file;
  });
}

const COMPOSER_OPENERS = [
  /Bạn viết gì đi/i, /Bạn đang nghĩ gì/i, /Viết gì đó/i, /Write something/i, /What's on your mind/i, /Tạo bài viết công khai/i, /Create a public post/i,
];

/**
 * Create a post. where = { type: "profile"|"page"|"group", targetId }
 * Returns { ok, url?, dryRun? }. With dryRun the text is typed but Post isn't clicked.
 */
/**
 * Facebook refuses i_user for a Page until the person has switched to it once
 * (302 → /forced_account_switch). Do that switch in a real browser.
 */
export async function switchToPage(account: BrowserAccount, pageId: string, { headless = true } = {}) {
  const s = await openSession(account, { headless });
  try {
    const { page, context } = s;
    await page.goto(`https://www.facebook.com/profile.php?id=${pageId}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);
    const btn = page.getByRole("button", { name: /^(Chuyển ngay|Switch now|Chuyển)$/ }).first();
    if (!(await btn.count())) throw new Error("không thấy nút Chuyển trên trang của Page — tài khoản có quản lý Page này không?");
    await btn.click();
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(1000);
      const ok = (await context.cookies()).some((c) => c.name === "i_user" && c.value === String(pageId));
      if (ok) return true;
      const confirm = page.getByRole("button", { name: /^(Chuyển|Switch)$/ }).last();
      if (i === 3 && (await confirm.count())) await confirm.click().catch(() => {});
    }
    throw new Error("đã bấm Chuyển nhưng Facebook chưa đổi sang Page");
  } finally { await s.close?.().catch(() => {}); }
}

// Chờ (tối đa ~25 giây) trang tải xong và bấm vào ô mở khung soạn bài.
// Facebook đôi khi kẹt ở màn logo trắng → tải lại trang một lần rồi tìm tiếp.
async function openComposer(page: Page, where: Destination) {
  let opened = false;
  for (let tries = 0; tries < 50 && !opened; tries++) {
    if (tries === 25) { await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {}); await jitter(2500, 4000); await dismissPopups(page); }
    for (const name of COMPOSER_OPENERS) {
      const el = page.getByRole("button", { name }).first();
      if (await el.isVisible().catch(() => false)) { await el.click(); opened = true; break; }
      const span = page.getByText(name).first();
      if (await span.isVisible().catch(() => false)) { await span.click(); opened = true; break; }
    }
    if (!opened) { await sleep(1000); await assertLoggedIn(page); }
  }
  if (!opened) throw new Error(where.type === "group" ? "không thấy ô viết bài trong nhóm (có thể chưa được duyệt vào nhóm hoặc nhóm tắt đăng bài)" : "không thấy ô viết bài");
}

// Chữ trên nền màu: mở bảng "phông nền" rồi chọn nền số N (1–8) — chỉ khi không kèm ảnh.
async function applyBackground(dialog: import("playwright-core").Locator, background: number) {
  let applied = false;
  await jitter(600, 1200);
  const show = dialog.getByRole("button", { name: /tùy chọn phông nền|background options/i }).first();
  if (await show.isVisible().catch(() => false)) {
    if (!/^(Ẩn|Hide)/i.test((await show.getAttribute("aria-label")) || "")) await show.click();
    await jitter(700, 1300);
    const swatch = dialog.getByRole("button", { name: new RegExp(`(phông nền|background) ${Number(background)}$`, "i") }).first();
    if (await swatch.isVisible().catch(() => false)) { await swatch.click(); applied = true; await jitter(500, 1000); }
  }
  if (!applied) throw new Error("không thấy bảng nền màu trong hộp soạn bài (nhóm này có thể tắt nền màu) — đổi loại bài sang Trạng thái rồi đăng lại");
}

async function attachMedia(dialog: import("playwright-core").Locator, media: MediaFile[]) {
  const files = await writeMediaFiles(media);
  let input = dialog.locator('input[type="file"]').first();
  if (!(await input.count())) {
    const photoBtn = dialog.getByRole("button", { name: /Ảnh\/video|Photo\/video/i }).first();
    if (await photoBtn.isVisible().catch(() => false)) await photoBtn.click();
    input = dialog.locator('input[type="file"]').first();
  }
  await input.setInputFiles(files);
  await jitter(3000, 5000 + media.length * 1500);
}

// Bấm Đăng (qua màn "Cài đặt bài viết" nếu có) rồi chờ hộp soạn bài đóng.
async function submitComposer(s: ReturnType<typeof wrapSession>, page: Page, postBtn: import("playwright-core").Locator) {
  await postBtn.click();
  // Profile/Page composer: "Tiếp/Next" opens a "Post settings" screen with the real Post button.
  const anyDialog = page.getByRole("dialog");
  const finalBtn = anyDialog.getByRole("button", { name: /^(Đăng|Post)$/i }).last();
  if (await finalBtn.waitFor({ timeout: 6000 }).then(() => true, () => false)) {
    await jitter(600, 1200);
    await finalBtn.click().catch(() => {});
  }
  // Done when no composer/settings dialog is left (uploads can take a while).
  const composerOpen = () => page.getByRole("dialog").filter({ hasText: /Tạo bài viết|Create post|Cài đặt bài viết|Post settings/i }).first().isVisible().catch(() => false);
  const until = Date.now() + 90_000;
  while (Date.now() < until && (await composerOpen())) await sleep(1500);
  if (await composerOpen()) {
    const shot = await s.shot("post-stuck");
    throw Object.assign(new Error("bấm Đăng nhưng hộp soạn bài không đóng"), { shot });
  }
}

export async function createPost(account: BrowserAccount, where: Destination, { text = "", media = [] as MediaFile[], link = "", background = 0, dryRun = false, headless = true } = {}) {
  const s = await openSession(account, { actAs: where.type === "page" ? where.targetId : "", headless });
  const { page } = s;
  try {
    const url = where.type === "group" ? `https://www.facebook.com/groups/${where.targetId}` : where.type === "page" ? `https://www.facebook.com/profile.php?id=${where.targetId}` : "https://www.facebook.com/me";
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(2500, 4000);
    await dismissPopups(page);
    await openComposer(page, where);

    const dialog = page.getByRole("dialog").filter({ has: page.locator('[contenteditable="true"]') }).last();
    await dialog.waitFor();
    const box = dialog.locator('[contenteditable="true"][role="textbox"]').first();
    await box.click();
    await jitter(400, 900);
    const body = link ? `${text}${text ? "\n" : ""}${link}` : text;
    if (body) await typeHuman(page, body);

    if (background && !media.length) await applyBackground(dialog, background);
    if (media.length) await attachMedia(dialog, media);
    else if (link) await jitter(2500, 4000); // let the link card load

    const postBtn = dialog.getByRole("button", { name: /^(Đăng|Post|Tiếp|Next)$/i }).last();
    await postBtn.waitFor();
    if (dryRun) {
      const shot = await s.shot("dryrun-post");
      return { ok: true, dryRun: true, shot };
    }
    await submitComposer(s, page, postBtn);
    await jitter(1500, 2500);
    const pending = await page.getByText(/đang chờ phê duyệt|pending approval|đang chờ quản trị viên/i).first().isVisible().catch(() => false);
    return { ok: true, pending, url };
  } catch (caught) {
    const err = asError(caught);
    if (!err.shot) err.shot = await s.shot("post-error");
    throw err;
  } finally {
    await s.close();
  }
}

/**
 * Reel (trang cá nhân hoặc Page): facebook.com/reels/create → tải 1 video → mô tả
 * → Tiếp → Đăng. Nhóm không có Reel.
 */
export async function createReel(account: BrowserAccount, where: Destination, { text = "", media = [] as MediaFile[], dryRun = false, headless = true } = {}) {
  if (where.type === "group") throw new Error("Facebook không cho đăng Reel vào nhóm — chọn trang cá nhân hoặc Page, hoặc đổi sang Chữ + video");
  const video = media.find((m) => /^video\//.test(m.type || ""));
  if (!video) throw new Error("Reel cần một tệp video");
  const s = await openSession(account, { actAs: where.type === "page" ? where.targetId : "", headless });
  const { page } = s;
  try {
    await page.goto("https://www.facebook.com/reels/create/", { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(4000, 6000);
    await dismissPopups(page);
    const input = page.locator('input[type="file"][accept*="video"]').first();
    if (!(await input.waitFor({ state: "attached", timeout: 20000 }).then(() => true, () => false))) throw new Error("không mở được trang tạo Reel");
    await input.setInputFiles(await writeMediaFiles([video]));
    const box = page.locator('[contenteditable="true"][aria-label*="thước phim" i], [contenteditable="true"][aria-label*="reel" i]').first();
    if (!(await box.waitFor({ timeout: 90_000 }).then(() => true, () => false))) throw new Error("tải video lên Reel không xong (video quá dài hoặc sai định dạng?)");
    await jitter(2000, 3500);
    if (text) { await box.click(); await typeHuman(page, text ?? ""); }
    const nx = page.getByRole("button", { name: /^(Tiếp|Next)$/ }).last();
    for (let i = 0; i < 3 && (await nx.isVisible().catch(() => false)); i++) { await nx.click(); await jitter(2500, 4000); }
    const postBtn = page.getByRole("button", { name: /^(Đăng|Post|Publish)$/ }).last();
    if (!(await postBtn.waitFor({ timeout: 30_000 }).then(() => true, () => false))) throw new Error("không thấy nút Đăng của Reel");
    if (dryRun) return { ok: true, dryRun: true, shot: await s.shot("dryrun-reel") };
    // Nút Đăng mờ khi video còn đang xử lý → chờ bật.
    for (let i = 0; i < 60 && (await postBtn.getAttribute("aria-disabled").catch(() => null)) === "true"; i++) await sleep(2000);
    await postBtn.click();
    const until = Date.now() + 120_000;
    while (Date.now() < until && /\/reels\/create/.test(page.url()) && (await postBtn.isVisible().catch(() => false))) await sleep(2000);
    if (/\/reels\/create/.test(page.url()) && (await postBtn.isVisible().catch(() => false))) {
      throw Object.assign(new Error("bấm Đăng Reel nhưng trang không chuyển"), { shot: await s.shot("reel-stuck") });
    }
    await jitter(1500, 2500);
    return { ok: true, url: page.url().includes("/reels/create") ? "" : page.url() };
  } catch (caught) {
    const err = asError(caught);
    if (!err.shot) err.shot = await s.shot("reel-error");
    throw err;
  } finally {
    await s.close();
  }
}

/**
 * Tin (Story) của trang cá nhân hoặc Page: facebook.com/stories/create → tải 1
 * ảnh/video → (thêm chữ) → Chia sẻ lên tin. Tin tự mất sau 24 giờ.
 */
export async function createStory(account: BrowserAccount, where: Destination, { text = "", media = [] as MediaFile[], dryRun = false, headless = true } = {}) {
  if (where.type === "group") throw new Error("Facebook không cho đăng Tin vào nhóm — chọn trang cá nhân hoặc Page");
  const file = media.find((m) => /^(image|video)\//.test(m.type || ""));
  if (!file) throw new Error("Tin cần một ảnh hoặc video");
  const s = await openSession(account, { actAs: where.type === "page" ? where.targetId : "", headless });
  const { page } = s;
  try {
    await page.goto("https://www.facebook.com/stories/create/", { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(4000, 6000);
    await dismissPopups(page);
    const input = page.locator('input[type="file"]').first();
    if (!(await input.waitFor({ state: "attached", timeout: 20000 }).then(() => true, () => false))) throw new Error("không mở được trang tạo tin");
    await input.setInputFiles(await writeMediaFiles([file]));
    const share = page.getByRole("button", { name: /^(Chia sẻ lên tin|Share to story)$/i }).first();
    if (!(await share.waitFor({ timeout: 90_000 }).then(() => true, () => false))) throw new Error("tải tệp lên Tin không xong");
    await jitter(1500, 3000);
    const line = String(text || "").split("\n").map((x) => x.trim()).filter(Boolean).join(" ").slice(0, 200);
    if (line) {
      const add = page.getByText(/^(Thêm văn bản|Add text)$/i).first();
      if (await add.isVisible().catch(() => false)) {
        await add.click();
        await jitter(800, 1500);
        const ta = page.locator('textarea, [contenteditable="true"]').last();
        if (await ta.waitFor({ timeout: 8000 }).then(() => true, () => false)) { await ta.click(); await typeHuman(page, line); }
      }
    }
    if (dryRun) return { ok: true, dryRun: true, shot: await s.shot("dryrun-story") };
    await share.click();
    const until = Date.now() + 90_000;
    while (Date.now() < until && (await share.isVisible().catch(() => false))) await sleep(2000);
    if (await share.isVisible().catch(() => false)) throw Object.assign(new Error("bấm Chia sẻ lên tin nhưng chưa xong"), { shot: await s.shot("story-stuck") });
    await jitter(1500, 2500);
    return { ok: true, url: "" };
  } catch (caught) {
    const err = asError(caught);
    if (!err.shot) err.shot = await s.shot("story-error");
    throw err;
  } finally {
    await s.close();
  }
}

/** Comment on a post URL. */
export async function createComment(account: BrowserAccount, postUrl: string, { text = "", actAs = "", dryRun = false, headless = true } = {}) {
  const s = await openSession(account, { actAs, headless });
  const { page } = s;
  try {
    await page.goto(postUrl, { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(2500, 4000);
    const box = page.locator('[contenteditable="true"][aria-label*="Bình luận" i], [contenteditable="true"][aria-label*="comment" i], [contenteditable="true"][aria-label*="Viết câu trả lời" i]').first();
    if (!(await box.waitFor({ timeout: 25000 }).then(() => true, () => false))) {
      const btn = page.getByRole("button", { name: /^(Bình luận|Comment|Viết bình luận)$/i }).first();
      if (await btn.isVisible().catch(() => false)) await btn.click();
      await box.waitFor({ timeout: 10000 }).catch(() => { throw new Error("không thấy ô bình luận (bài có thể đã tắt bình luận hoặc bị xoá)"); });
    }
    await box.scrollIntoViewIfNeeded().catch(() => {});
    await box.click();
    await jitter(300, 800);
    await typeHuman(page, text ?? "");
    if (dryRun) return { ok: true, dryRun: true, shot: await s.shot("dryrun-comment") };
    await page.keyboard.press("Enter");
    await jitter(2500, 4000);
    return { ok: true, url: postUrl };
  } catch (caught) {
    const err = asError(caught);
    if (!err.shot) err.shot = await s.shot("comment-error");
    throw err;
  } finally {
    await s.close();
  }
}

/** Read recent posts of a group: [{ url, text, author }]. */
export async function readGroupFeed(account: BrowserAccount, groupId: string, { limit = 15, headless = true, actAs = "" } = {}) {
  const s = await openSession(account, { headless, actAs });
  const { page } = s;
  try {
    await page.goto(`https://www.facebook.com/groups/${groupId}?sorting_setting=CHRONOLOGICAL`, { waitUntil: "domcontentloaded" });
    return await collectFeed(page, limit, "\\/groups\\/[^/]+\\/(posts|permalink)\\/\\d+");
  } finally {
    await s.close();
  }
}

/** Link bài trên trang cá nhân / fanpage: /<tên>/posts/<id>, permalink.php?story_fbid=…,
 *  /<tên>/videos/<id>, /reel/<id>. Giữ query cho permalink.php vì id bài nằm ở đó. */
export const TIMELINE_POST_RE = "facebook\\.com\\/(?:(?!groups\\/)[^/?#]+\\/posts\\/[\\w]+|permalink\\.php\\?story_fbid=[\\w]+(?:&|&amp;)id=\\d+|story\\.php\\?story_fbid=[\\w]+(?:&|&amp;)id=\\d+|(?!groups\\/)[^/?#]+\\/videos\\/\\d+|reel\\/\\d+)";

/** Bài mới nhất trên trang cá nhân hoặc fanpage (đọc như người xem, không đăng gì). */
export async function readTimelinePosts(account: BrowserAccount, pageUrl: string, { limit = 5, headless = true, actAs = "" } = {}) {
  const s = await openSession(account, { headless, actAs });
  const { page } = s;
  try {
    await page.goto(pageUrl, { waitUntil: "domcontentloaded" });
    return await collectFeed(page, limit, TIMELINE_POST_RE);
  } finally {
    await s.close();
  }
}

async function collectFeed(page: Page, limit: number, linkRe: string) {
  {
    await assertLoggedIn(page);
    await jitter(3000, 4500);
    await dismissPopups(page);
    const seen = new Map();
    for (let i = 0; i < 8 && seen.size < limit; i++) {
      const batch = await page.evaluate((reSrc) => {
        const re = new RegExp(reSrc);
        const out: { url: string; text: string; author: string; imgAlt: string; image: string; reactionsRaw: string }[] = [];
        for (const art of document.querySelectorAll('[role="feed"] > div, div[role="article"]')) {
          if (art.closest('div[role="article"][aria-label^="Bình luận"], div[role="article"][aria-label^="Comment"]')) continue;
          const a = [...art.querySelectorAll<HTMLAnchorElement>("a[href]")].map((x) => x.href).find((h) => re.test(h));
          if (!a) continue;
          const url = /permalink\.php|story\.php/.test(a) ? a.replace(/&__.*$/, "").replace(/&comment_id=.*$/, "") : a.split("?")[0].replace(/\/$/, "");
          const msg = art.querySelector<HTMLElement>('[data-ad-rendering-role="story_message"], [data-ad-preview="message"], [data-ad-comet-preview="message"]');
          const text = (msg?.innerText || "").replace(/\n?Xem thêm$/, "").slice(0, 1500);
          const author = art.querySelector<HTMLElement>('[data-ad-rendering-role="profile_name"]')?.innerText || "";
          const imgAlt = [...art.querySelectorAll<HTMLImageElement>("img[alt]")].map((i) => i.alt).filter((t) => t.length > 15 && !/ảnh đại diện|profile/i.test(t)).slice(0, 2).join(" | ");
          const image = [...art.querySelectorAll("img")].find((i) => i.naturalWidth > 200)?.src || "";
          const reactEl = [...art.querySelectorAll("[aria-label]")].find((el) => /(Tất cả cảm xúc|All reactions)/i.test(el.getAttribute("aria-label") || ""));
          let reactionsRaw = "";
          if (reactEl) {
            const own = (reactEl.textContent || "").trim();
            const near = (reactEl.nextElementSibling?.textContent || reactEl.parentElement?.textContent || "").trim();
            reactionsRaw = /\d/.test(own) ? own : /\d/.test(near) ? near : (reactEl.getAttribute("aria-label") || "");
          }
          out.push({ url, text, author, imgAlt, image, reactionsRaw });
        }
        return out;
      }, linkRe);
      for (const p of batch) {
        if (!seen.has(p.url)) {
          const { reactionsRaw, ...rest } = p;
          seen.set(p.url, { ...rest, reactions: parseCount(reactionsRaw) });
        }
      }
      await page.mouse.wheel(0, 2200);
      await jitter(1500, 2500);
    }
    return [...seen.values()].slice(0, limit);
  }
}

/** Comments under one post (top level, as shown). */
export async function readPostComments(account: BrowserAccount, postUrl: string, { actAs = "", headless = true, limit = 40 } = {}) {
  const s = await openSession(account, { headless, actAs });
  const { page } = s;
  try {
    await page.goto(postUrl, { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(3000, 4500);
    await dismissPopups(page);
    for (let i = 0; i < 3; i++) {
      const more = page.getByRole("button", { name: /(Xem thêm bình luận|View more comments|Xem các bình luận trước|Xem tất cả)/i }).first();
      if (!(await more.isVisible().catch(() => false))) break;
      await more.click().catch(() => {});
      await jitter(1500, 2500);
    }
    const items = await page.evaluate(() => [...document.querySelectorAll('div[role="article"][aria-label]')]
      .filter((a) => /^(Bình luận|Comment|Phản hồi|Reply)/i.test(a.getAttribute("aria-label") || ""))
      .map((a) => {
        const label = a.getAttribute("aria-label") || "";
        const author = label.replace(/^(Bình luận|Comment|Phản hồi|Reply)(\s+(của|dưới tên|bởi|by|from))?\s*/i, "")
          .replace(/\s+(\d+\s*(giây|phút|giờ|ngày|tuần|tháng|năm|[smhdwy])\b.*|vào .*|Vừa xong.*)$/i, "").trim();
        const own = [...a.querySelectorAll<HTMLElement>('div[dir="auto"]')].filter((d) => d.closest('[role="article"]') === a && !d.querySelector('div[dir="auto"]'));
        const text = [...new Set(own.map((d) => d.innerText.trim()).filter(Boolean))].join("\n");
        const img = [...a.querySelectorAll("img")].find((i) => i.closest('[role="article"]') === a && i.naturalWidth > 100)?.src || "";
        const link = [...a.querySelectorAll<HTMLAnchorElement>('a[href*="comment_id="]')].find((x) => x.closest('[role="article"]') === a)?.href || "";
        return { author, text, img, link, reply: /^(Phản hồi|Reply)/i.test(label) };
      }));
    const seen = new Set();
    return items.filter((c) => { const k = c.author + "|" + c.text; if (!c.text && !c.img || seen.has(k)) return false; seen.add(k); return true; }).slice(0, limit);
  } finally {
    await s.close();
  }
}

/** Expand {a|b|c} spintax. */
export function spin(text: string) {
  let s = String(text);
  const re = /\{([^{}]*)\}/;
  while (re.test(s)) s = s.replace(re, (_, body) => { const opts = body.split("|"); return opts[Math.floor(Math.random() * opts.length)]; });
  return s;
}

export const REACTIONS: Record<string, RegExp> = { like: /^(Thích|Like)$/i, love: /^(Yêu thích|Love)$/i, care: /^(Thương thương|Care)$/i, haha: /^Haha$/i, wow: /^Wow$/i, sad: /^(Buồn|Sad)$/i, angry: /^(Phẫn nộ|Angry)$/i };

/**
 * Engage with one post in a single session: react and/or comment.
 * Returns { ok, reacted, already, commented, dryRun, shot? }.
 */
export async function engagePost(account: BrowserAccount, postUrl: string, { reaction = "", comment = "", image = "", actAs = "", dryRun = false, headless = true } = {}) {
  const s = await openSession(account, { actAs, headless });
  const { page } = s;
  const out: {ok: boolean; reacted: boolean; already: boolean; commented: boolean; dryRun: boolean; image?: boolean; shot?: string} = { ok: true, reacted: false, already: false, commented: false, dryRun };
  try {
    await page.goto(postUrl, { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    // Wait for the post's action bar.
    const likeBtn = page.getByRole("button", { name: /^(Thích|Like|Gỡ Thích|Remove Like|Bỏ thích|Thay đổi cảm xúc.*|Change .*reaction.*)$/i }).first();
    if (!(await likeBtn.waitFor({ timeout: 25000 }).then(() => true, () => false))) throw new Error("không mở được bài viết (bài bị xoá, riêng tư hoặc link sai)");
    await jitter(1500, 3000);

    if (reaction) {
      const label = (await likeBtn.getAttribute("aria-label")) || "";
      if (/Gỡ|Remove|Bỏ|Thay đổi|Change/i.test(label)) out.already = true;
      else if (!dryRun) {
        await likeBtn.scrollIntoViewIfNeeded().catch(() => {});
        if (reaction === "like") await likeBtn.click();
        else {
          await likeBtn.hover();
          await jitter(1200, 1800);
          const pick = page.getByRole("button", { name: REACTIONS[reaction] || REACTIONS.like }).last();
          await pick.click({ timeout: 6000 });
        }
        out.reacted = true;
        await jitter(1200, 2200);
      }
    }

    if (comment) {
      const box = page.locator('[contenteditable="true"][aria-label*="Bình luận" i], [contenteditable="true"][aria-label*="comment" i], [contenteditable="true"][aria-label*="Viết câu trả lời" i]').first();
      if (!(await box.waitFor({ timeout: 15000 }).then(() => true, () => false))) throw new Error("không thấy ô bình luận (bài có thể đã tắt bình luận)");
      await box.scrollIntoViewIfNeeded().catch(() => {});
      await box.click();
      await jitter(300, 800);
      await typeHuman(page, comment);
      if (image) {
        const form = box.locator("xpath=ancestor::form[1]");
        let inp = form.locator('input[type="file"]').first();
        if (!(await inp.count())) inp = page.locator('input[type="file"][accept*="image"]').last();
        if (!(await inp.count())) throw new Error("không thấy nút đính ảnh trong ô bình luận");
        await inp.setInputFiles(image);
        await jitter(4000, 6500);
        out.image = true;
      }
      if (!dryRun) {
        await page.keyboard.press("Enter");
        await jitter(2500, 4000);
        const blocked = await page.getByText(/tạm thời bị chặn|temporarily blocked|can't use this feature|không thể dùng tính năng này|đã bị hạn chế/i).first().isVisible().catch(() => false);
        if (blocked) throw new Error("Facebook tạm thời bị chặn bình luận");
        out.commented = true;
      }
    }
    if (dryRun) out.shot = await s.shot("dryrun-engage");
    return out;
  } catch (caught) {
    const err = asError(caught);
    if (!err.shot) err.shot = await s.shot("engage-error");
    throw err;
  } finally {
    await s.close();
  }
}


const COMMENT_BOX = '[contenteditable="true"][aria-label*="Bình luận" i], [contenteditable="true"][aria-label*="comment" i], [contenteditable="true"][aria-label*="Viết câu trả lời" i], [contenteditable="true"][aria-label*="Phản hồi" i], [contenteditable="true"][aria-label*="reply" i]';
const POST_LINK_RE = /\/groups\/[^/]+\/(posts|permalink)\/\d+/;

/** Links of my own posts in a group, newest first (from "Nội dung của bạn"). */
export async function findMyGroupPosts(account: BrowserAccount, groupId: string, { headless = true, pending = false, limit = 10 } = {}) {
  const s = await openSession(account, { headless });
  const { page } = s;
  try {
    await page.goto(`https://www.facebook.com/groups/${groupId}/${pending ? "my_pending_content" : "my_posted_content"}`, { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(3500, 5000);
    await dismissPopups(page);
    const out = await page.evaluate((reSrc) => {
      const re = new RegExp(reSrc);
      const seen = new Set(), list: {url: string; text: string}[] = [];
      for (const a of document.querySelectorAll<HTMLAnchorElement>("a[href]")) {
        if (!re.test(a.href)) continue;
        const url = a.href.split("?")[0].replace(/\/$/, "");
        if (seen.has(url)) continue;
        seen.add(url);
        const art = a.closest('div[role="article"]') || a.closest('[role="feed"] > div');
        const msg = art?.querySelector<HTMLElement>('[data-ad-rendering-role="story_message"], [data-ad-preview="message"], [dir="auto"]');
        list.push({ url, text: (msg?.innerText || "").slice(0, 300) });
      }
      const empty = /chưa có|no posts|không có bài viết|nothing to show/i.test(document.body.innerText.slice(0, 20000));
      return { list, empty };
    }, POST_LINK_RE.source);
    return { posts: out.list.slice(0, limit), empty: out.empty && !out.list.length };
  } finally {
    await s.close();
  }
}

/**
 * Does this group hold posts for admin approval? Looks at my pending posts and the
 * "đang chờ phê duyệt" banner. Returns "required" | "unknown" (we never claim
 * "instant" without having posted there).
 */
export async function checkGroupApproval(account: BrowserAccount, groupId: string, { headless = true } = {}) {
  const s = await openSession(account, { headless });
  const { page } = s;
  try {
    await page.goto(`https://www.facebook.com/groups/${groupId}`, { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(3500, 5000);
    await dismissPopups(page);
    const banner = await page.getByText(/đang chờ (quản trị viên )?phê duyệt|pending approval|chờ duyệt/i).first().isVisible().catch(() => false);
    if (banner) return { approval: "required", why: "nhóm đang giữ bài của bạn chờ duyệt" };
    const rule = await page.getByText(/(bài viết|posts?) (phải|cần|must|need).{0,40}(phê duyệt|duyệt|approv)/i).first().isVisible().catch(() => false);
    if (rule) return { approval: "required", why: "nội quy nhóm ghi bài phải được duyệt" };
    return { approval: "unknown", why: "chưa thấy dấu hiệu duyệt bài" };
  } finally {
    await s.close();
  }
}

/** Reply under one comment (commentUrl contains comment_id=). */
export async function replyToComment(account: BrowserAccount, commentUrl: string, text: string, { dryRun = false, headless = true, actAs = "" } = {}) {
  const s = await openSession(account, { headless, actAs });
  const { page } = s;
  try {
    await page.goto(commentUrl, { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(3500, 5000);
    await dismissPopups(page);
    const cid = (String(commentUrl).match(/comment_id=(\d+)/) || [])[1] || "";
    let art = cid ? page.locator(`div[role="article"]:has(a[href*="comment_id=${cid}"])`).last() : null;
    if (!art || !(await art.count())) throw new Error("không tìm thấy bình luận (có thể đã bị xoá)");
    const replyBtn = art.getByRole("button", { name: /^(Phản hồi|Trả lời|Reply)$/i }).first();
    if (!(await replyBtn.isVisible().catch(() => false))) throw new Error("không thấy nút Phản hồi dưới bình luận");
    await replyBtn.click();
    await jitter(800, 1500);
    const box = page.locator(COMMENT_BOX).last();
    await box.waitFor({ timeout: 10000 }).catch(() => { throw new Error("không mở được ô trả lời"); });
    await box.click();
    await typeHuman(page, text ?? "");
    if (dryRun) return { ok: true, dryRun: true, shot: await s.shot("dryrun-reply") };
    await page.keyboard.press("Enter");
    await jitter(2500, 4000);
    const blocked = await page.getByText(/tạm thời bị chặn|temporarily blocked|can't use this feature|không thể dùng tính năng này/i).first().isVisible().catch(() => false);
    if (blocked) throw new Error("Facebook tạm thời bị chặn bình luận");
    return { ok: true };
  } catch (caught) {
    const err = asError(caught);
    if (!err.shot) err.shot = await s.shot("reply-error");
    throw err;
  } finally {
    await s.close();
  }
}

export const HIDE_COMMENT_LABEL = /^(Ẩn bình luận|Hide comment)$/i;
export const PRIVATE_REPLY_LABEL = /^(Nhắn tin|Gửi tin nhắn|Message|Send message)$/i;
export const COMMENT_MENU_LABEL = /(Chỉnh sửa hoặc xóa|Chỉnh sửa hoặc xoá|Hành động|More|Thêm)/i;

async function locateCommentArticle(page: Page, commentUrl: string) {
  const cid = (String(commentUrl).match(/comment_id=(\d+)/) || [])[1] || "";
  let art = cid ? page.locator(`div[role="article"][aria-label]:has(a[href*="comment_id=${cid}"])`).last() : null;
  if (!art || !(await art.count())) art = cid ? page.locator(`div[role="article"]:has(a[href*="comment_id=${cid}"])`).last() : null;
  if (!art || !(await art.count())) art = page.locator('div[role="article"][aria-label]').last();
  if (!(await art.count())) throw new Error("không tìm thấy bình luận (có thể đã bị xoá)");
  return art;
}

/** Ẩn một bình luận trên bài viết Facebook. */
export async function hideComment(account: BrowserAccount, commentUrl: string, { actAs = "", dryRun = false, headless = true } = {}) {
  const s = await openSession(account, { headless, actAs });
  const { page } = s;
  try {
    await page.goto(commentUrl, { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(3500, 5000);
    await dismissPopups(page);
    const art = await locateCommentArticle(page, commentUrl);
    await art.hover().catch(() => {});
    await jitter(500, 1000);
    const menu = art.getByRole("button", { name: COMMENT_MENU_LABEL }).first();
    if (!(await menu.isVisible().catch(() => false))) {
      throw Object.assign(new Error("không thấy nút Ẩn bình luận"), { shot: await s.shot("hide-no-menu") });
    }
    await menu.click({ timeout: 6000 });
    await jitter(500, 1000);
    const item = page.getByRole("menuitem", { name: HIDE_COMMENT_LABEL }).first();
    if (!(await item.isVisible().catch(() => false))) {
      throw Object.assign(new Error("không thấy nút Ẩn bình luận"), { shot: await s.shot("hide-no-item") });
    }
    if (dryRun) {
      const shot = await s.shot("dryrun-hide");
      await page.keyboard.press("Escape").catch(() => {});
      return { ok: true, dryRun: true, shot };
    }
    await item.click({ timeout: 6000 });
    await jitter(1500, 2500);
    const blocked = await page.getByText(/tạm thời bị chặn|temporarily blocked|can't use this feature|không thể dùng tính năng này/i).first().isVisible().catch(() => false);
    if (blocked) throw new Error("Facebook tạm thời bị chặn ẩn bình luận");
    return { ok: true };
  } catch (caught) {
    const err = asError(caught);
    if (!err.shot) err.shot = await s.shot("hide-error");
    throw err;
  } finally {
    await s.close();
  }
}

/** Nhắn riêng cho tác giả từ bình luận (Private Reply). */
export async function privateReplyComment(account: BrowserAccount, commentUrl: string, text: string, { actAs = "", dryRun = false, headless = true } = {}) {
  const s = await openSession(account, { headless, actAs });
  const { page } = s;
  try {
    await page.goto(commentUrl, { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(3500, 5000);
    await dismissPopups(page);
    const art = await locateCommentArticle(page, commentUrl);
    let trigger = art.getByRole("button", { name: PRIVATE_REPLY_LABEL }).first();
    if (!(await trigger.isVisible().catch(() => false))) {
      await art.hover().catch(() => {});
      await jitter(500, 1000);
      const menu = art.getByRole("button", { name: COMMENT_MENU_LABEL }).first();
      if (await menu.isVisible().catch(() => false)) {
        await menu.click({ timeout: 6000 });
        await jitter(500, 1000);
        trigger = page.getByRole("menuitem", { name: PRIVATE_REPLY_LABEL }).first();
      }
    }
    if (!(await trigger.isVisible().catch(() => false))) {
      throw Object.assign(new Error("không thấy nút nhắn riêng"), { shot: await s.shot("dm-no-button") });
    }
    await trigger.click({ timeout: 6000 });
    await jitter(1000, 1800);
    const box = page.locator('[role="dialog"] [contenteditable="true"][role="textbox"], [contenteditable="true"][aria-label*="Tin nhắn" i], [contenteditable="true"][aria-label*="Message" i]').last();
    if (!(await box.waitFor({ timeout: 10000 }).then(() => true, () => false))) {
      throw Object.assign(new Error("không thấy ô nhập tin nhắn"), { shot: await s.shot("dm-no-box") });
    }
    await box.click();
    const lines = String(text || "").split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (lines[i]) await page.keyboard.type(lines[i], { delay: 25 + Math.random() * 40 });
      if (i < lines.length - 1) await page.keyboard.press("Shift+Enter");
    }
    if (dryRun) {
      const shot = await s.shot("dryrun-dm");
      await page.keyboard.press("Escape").catch(() => {});
      return { ok: true, dryRun: true, shot };
    }
    await page.keyboard.press("Enter");
    await jitter(2500, 4000);
    const blocked = await page.getByText(/tạm thời bị chặn|temporarily blocked|can't use this feature|không thể dùng tính năng này/i).first().isVisible().catch(() => false);
    if (blocked) throw new Error("Facebook tạm thời bị chặn gửi tin nhắn");
    return { ok: true };
  } catch (caught) {
    const err = asError(caught);
    if (!err.shot) err.shot = await s.shot("dm-error");
    throw err;
  } finally {
    await s.close();
  }
}

/**
 * Bump my own post: optionally delete my previous bump comment (matched by its
 * text), then add a new comment. Returns { ok, deleted, commented, shot? }.
 */
export async function bumpPost(account: BrowserAccount, postUrl: string, { text, deleteText = "", dryRun = false, headless = true }: {text?: string; deleteText?: string; dryRun?: boolean; headless?: boolean} = {}) {
  const s = await openSession(account, { headless });
  const { page } = s;
  const out: {ok: boolean; deleted: boolean; found: boolean; commented: boolean; dryRun: boolean; shot?: string} = { ok: true, deleted: false, found: false, commented: false, dryRun };
  try {
    await page.goto(postUrl, { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(3500, 5000);
    await dismissPopups(page);
    if (deleteText) {
      const snippet = String(deleteText).trim().slice(0, 40);
      const art = page.locator('div[role="article"][aria-label]').filter({ hasText: snippet }).first();
      if (await art.isVisible().catch(() => false)) {
        out.found = true;
        if (!dryRun) {
          await art.hover();
          await jitter(600, 1200);
          const menu = art.getByRole("button", { name: /(Chỉnh sửa hoặc xóa|Chỉnh sửa hoặc xoá|Edit or delete|Hành động với bình luận|Comment actions|Xem thêm tùy chọn)/i }).first();
          await menu.click({ timeout: 6000 });
          await jitter(500, 1000);
          await page.getByRole("menuitem", { name: /^(Xóa|Xoá|Delete)/i }).first().click({ timeout: 6000 });
          await jitter(500, 1000);
          await page.getByRole("dialog").getByRole("button", { name: /^(Xóa|Xoá|Delete)$/i }).last().click({ timeout: 6000 });
          await jitter(1500, 2500);
          out.deleted = true;
        }
      }
    }
    const box = page.locator(COMMENT_BOX).first();
    if (!(await box.waitFor({ timeout: 20000 }).then(() => true, () => false))) throw new Error("không thấy ô bình luận (bài có thể đã tắt bình luận hoặc bị xoá)");
    await box.scrollIntoViewIfNeeded().catch(() => {});
    await box.click();
    await jitter(300, 800);
    await typeHuman(page, text ?? "");
    if (dryRun) { out.shot = await s.shot("dryrun-bump"); return out; }
    await page.keyboard.press("Enter");
    await jitter(2500, 4000);
    const blocked = await page.getByText(/tạm thời bị chặn|temporarily blocked|can't use this feature|không thể dùng tính năng này/i).first().isVisible().catch(() => false);
    if (blocked) throw new Error("Facebook tạm thời bị chặn bình luận");
    out.commented = true;
    return out;
  } catch (caught) {
    const err = asError(caught);
    if (!err.shot) err.shot = await s.shot("bump-error");
    throw err;
  } finally {
    await s.close();
  }
}

/**
 * Joined groups, all of them: Facebook only embeds the first ~20 in the HTML, the rest load on scroll.
 * Scrolls until the count stays flat 4 rounds, `limit` is reached or `maxMs` runs out. [{ id, name, url }]
 */
export async function scrollJoinedGroups(account: BrowserAccount, { headless = true, actAs = "", limit = 2000, maxMs = 240_000 } = {}) {
  const s = await openSession(account, { headless, actAs });
  const { page } = s;
  try {
    await page.goto("https://www.facebook.com/groups/joins/?nav_source=tab", { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(3000, 4500);
    await dismissPopups(page);
    const seen = new Map();
    const t0 = Date.now();
    let flat = 0;
    while (seen.size < limit && flat < 4 && Date.now() - t0 < maxMs) {
      const before = seen.size;
      const batch = await page.evaluate(() => {
        const out: { id: string; name: string; url: string; meta?: string }[] = [];
        for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href*="/groups/"]')) {
          const m = a.href.match(/facebook\.com\/groups\/([\w.-]+)\/?(\?|$|#)/);
          if (!m || ["joins", "feed", "discover", "create"].includes(m[1])) continue;
          const name = (a.innerText || a.getAttribute("aria-label") || "").split("\n")[0].trim();
          if (name.length < 2 || name.length > 120 || /^(Xem nhóm|Xem thêm|Tham gia|Join|Xem tất cả)$/i.test(name)) continue;
          out.push({ id: m[1], name, url: `https://www.facebook.com/groups/${m[1]}` });
        }
        return out;
      });
      for (const g of batch) if (!seen.has(g.id)) seen.set(g.id, g);
      flat = seen.size === before ? flat + 1 : 0;
      await page.mouse.wheel(0, 3000);
      await jitter(1200, 2000);
    }
    return [...seen.values()].slice(0, limit);
  } finally {
    await s.close();
  }
}

/** Search Facebook groups by keyword: [{ id, name, url, meta }]. */
export async function searchGroups(account: BrowserAccount, q: string, { headless = true, limit = 30 } = {}) {
  const s = await openSession(account, { headless });
  const { page } = s;
  try {
    await page.goto(`https://www.facebook.com/search/groups/?q=${encodeURIComponent(q)}`, { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(3500, 5000);
    await dismissPopups(page);
    const seen = new Map();
    for (let i = 0; i < 5 && seen.size < limit; i++) {
      const batch = await page.evaluate(() => {
        const out: { id: string; name: string; url: string; meta?: string }[] = [];
        for (const a of document.querySelectorAll<HTMLAnchorElement>('[role="feed"] a[href*="/groups/"], [role="main"] a[href*="/groups/"]')) {
          const m = a.href.match(/\/groups\/([^/?#]+)\/?(\?|$|#)/);
          if (!m || ["feed", "discover", "joins", "create"].includes(m[1])) continue;
          const name = (a.innerText || "").trim();
          if (!name || name.length < 3) continue;
          const card = a.closest<HTMLElement>('[role="article"]') || a.parentElement?.parentElement?.parentElement?.parentElement;
          const meta = (card?.innerText || "").replace(name, "").split("\n").map((x) => x.trim()).filter((x) => /thành viên|members|bài viết|posts|Công khai|Riêng tư|Public|Private/i.test(x)).slice(0, 2).join(" · ");
          out.push({ id: m[1], name, url: `https://www.facebook.com/groups/${m[1]}`, meta });
        }
        return out;
      });
      for (const g of batch) if (!seen.has(g.id)) seen.set(g.id, g);
      await page.mouse.wheel(0, 2200);
      await jitter(1500, 2500);
    }
    return [...seen.values()].slice(0, limit);
  } finally {
    await s.close();
  }
}

/**
 * Trạng thái nút tham gia nhóm, đọc từ nhãn các nút trên trang nhóm.
 * Tách riêng để kiểm thử không cần trình duyệt.
 */
export function joinStateFromLabels(labels: string[] = []) {
  const t = labels.map((x) => String(x || "").trim()).filter(Boolean);
  if (t.some((x) => /^(Đã tham gia|Joined)$/i.test(x))) return "joined";
  if (t.some((x) => /^(Hủy yêu cầu|Huỷ yêu cầu|Cancel request|Đã gửi yêu cầu|Requested)\b/i.test(x))) return "pending";
  if (t.some((x) => /^(Tham gia nhóm|Join group|Tham gia|Join)$/i.test(x))) return "open";
  return "unknown";
}

const JOIN_BTN = /^(Tham gia nhóm|Join group|Tham gia|Join)$/i;

/**
 * Tham gia một nhóm. Trả { state: joined | pending | open(dryRun) , questions }.
 * Nhóm có câu hỏi thành viên: FB mở hộp câu hỏi — ta KHÔNG tự trả lời, chỉ bấm
 * gửi nếu hộp cho gửi trống; không gửi được thì báo "cần trả lời câu hỏi".
 */
export async function joinGroup(account: BrowserAccount, groupUrl: string, { dryRun = false, headless = true } = {}) {
  const url = /^https?:\/\//.test(String(groupUrl)) ? String(groupUrl) : `https://www.facebook.com/groups/${groupUrl}`;
  const s = await openSession(account, { headless });
  const { page } = s;
  const labels = async () => page.locator('[role="button"], button').evaluateAll((els) => els.slice(0, 200).map((e) => (e.getAttribute("aria-label") || (e instanceof HTMLElement ? e.innerText : e.textContent) || "").trim().split("\n")[0]));
  try {
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(3500, 5000);
    await dismissPopups(page);
    const before = joinStateFromLabels(await labels());
    if (before === "joined" || before === "pending") return { state: before, already: true };
    if (before === "unknown") {
      const err: Error & {shot?: string} = new Error("không thấy nút Tham gia nhóm (link sai, nhóm bị ẩn hoặc tài khoản bị chặn)");
      err.shot = await s.shot("join-khong-thay-nut");
      throw err;
    }
    if (dryRun) return { state: "open", dryRun: true };
    const btn = page.getByRole("button", { name: JOIN_BTN }).first();
    await btn.scrollIntoViewIfNeeded().catch(() => {});
    await btn.click({ timeout: 8000 });
    await jitter(2500, 4000);
    const blocked = await page.getByText(/tạm thời bị chặn|temporarily blocked|can't use this feature|không thể dùng tính năng này|đã bị hạn chế/i).first().isVisible().catch(() => false);
    if (blocked) { const err: Error & {shot?: string} = new Error("Facebook tạm thời chặn tham gia nhóm"); err.shot = await s.shot("join-bi-chan"); throw err; }
    // Hộp câu hỏi thành viên.
    const dialog = page.getByRole("dialog").filter({ hasText: /câu hỏi|questions|trả lời|answer/i }).first();
    let questions = false;
    if (await dialog.isVisible().catch(() => false)) {
      questions = true;
      const send = dialog.getByRole("button", { name: /^(Gửi|Submit|Gửi câu trả lời)$/i }).first();
      if (await send.isEnabled().catch(() => false)) { await send.click().catch(() => {}); await jitter(2000, 3000); }
      else { await page.keyboard.press("Escape").catch(() => {}); }
    }
    const after = joinStateFromLabels(await labels());
    if (after === "joined" || after === "pending") return { state: after, questions };
    if (questions) return { state: "questions", questions };
    const err: Error & {shot?: string} = new Error("đã bấm Tham gia nhưng chưa thấy xác nhận");
    err.shot = await s.shot("join-chua-xac-nhan");
    throw err;
  } finally {
    await s.close();
  }
}
