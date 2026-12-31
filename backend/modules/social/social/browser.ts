import { asError } from "../../../infrastructure/errors.js";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import type { Page } from "playwright-core";
import { parseCount } from "./parse-count.js";
import { MEDIA_DIR } from "../../../infrastructure/media.js";

import { log } from "../../../infrastructure/store.js";
import { openSession, assertLoggedIn, dismissPopups, jitter, sleep, type BrowserAccount } from "./browser-session.js";
import { currentFieldId } from "../../../infrastructure/fields.js";
import { targetsProblem } from "./page-fields.js";
export { openSession, openAiSession, checkFacebookSession, jitter, sleep, type BrowserAccount } from "./browser-session.js";

type MediaFile = {type?: string; name?: string; dataUrl?: string; url?: string};
type Destination = {type: string; targetId: string; actAs?: string};

/** Facebook có thể âm thầm bỏ cookie Page (Page bị tắt, mất quyền). Kiểm trước khi soạn để không đăng nhầm bằng trang cá nhân. */
export async function assertActingAs(s: { context: { cookies(): Promise<{ name: string; value: string }[]> } }, actAs: string) {
  if (!actAs) return;
  // Mọi việc ghi dưới tên Page đều qua đây. Chiến dịch, luật bình luận, lead, Trợ lý chạy ở lĩnh vực mặc định;
  // bài đăng và bình luận đầu chạy theo lĩnh vực của bài.
  const wrongField = targetsProblem([{ type: "page", targetId: actAs }], currentFieldId(), "việc này");
  if (wrongField) throw new Error(wrongField);
  const cookies = await s.context.cookies();
  if (!cookies.some((c) => c.name === "i_user" && c.value === actAs)) throw new Error("không chuyển được sang Page nên chưa đăng — kiểm tra Page còn hoạt động và bạn còn quyền quản trị");
}

// Human-ish typing: chunks with small random pauses.
async function typeHuman(page: Page, text: string) {
  for (const line of String(text).split("\n")) {
    if (line) await page.keyboard.type(line, { delay: 25 + Math.random() * 40 });
    await page.keyboard.press("Shift+Enter");
  }
  await page.keyboard.press("Backspace");
}

const TEMP_PREFIX = "revid-media-";
const TEMP_KEEP_MS = 60 * 60_000;   // lâu hơn mọi lượt đăng

/** Dọn thư mục tạm của các lượt đăng trước (kể cả còn sót từ bản cũ). */
function sweepTempMedia(now = Date.now()) {
  for (const name of fs.readdirSync(os.tmpdir())) {
    if (!name.startsWith(TEMP_PREFIX)) continue;
    const dir = path.join(os.tmpdir(), name);
    try { if (now - fs.statSync(dir).mtimeMs > TEMP_KEEP_MS) fs.rmSync(dir, { recursive: true, force: true }); } catch { /* đang bị giữ: lần sau dọn */ }
  }
}

export async function mediaPaths(media: MediaFile[]) {
  sweepTempMedia();
  let dir = "";
  return media.map((m, i) => {
    if (m.url) {
      const stored = path.join(MEDIA_DIR, path.basename(m.url));
      if (!fs.existsSync(stored)) throw new Error(`tệp ảnh/video đã bị xoá khỏi máy: ${m.name || path.basename(m.url)}`);
      return stored;
    }
    const [, b64 = ""] = String(m.dataUrl).split(",");
    const ext = ((m.type || "").split("/")[1] || "bin").replace(/[^a-z0-9]/gi, "");
    dir ||= fs.mkdtempSync(path.join(os.tmpdir(), TEMP_PREFIX));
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

/** Video lớn cần lâu: 1 giây mỗi 200KB, không dưới 90 giây, không quá 30 phút. */
export function uploadWaitMs(bytes: number) {
  return Math.min(30 * 60_000, Math.max(90_000, Math.round((bytes / 204_800) * 1000)));
}

/** Facebook để mờ nút Đăng/Tiếp cho tới khi nhận xong tệp. */
export async function waitUntilEnabled(button: { getAttribute(name: string, options?: { timeout: number }): Promise<string | null> }, ms: number, pause: (ms: number) => Promise<unknown> = sleep) {
  for (let waited = 0; (await button.getAttribute("aria-disabled", { timeout: 2000 }).catch(() => null)) === "true"; waited += 2000) {
    if (waited >= ms) throw new Error("Facebook chưa nhận xong ảnh/video sau thời gian chờ");
    await pause(2000);
  }
}

async function attachMedia(dialog: import("playwright-core").Locator, media: MediaFile[]) {
  const files = await mediaPaths(media);
  let input = dialog.locator('input[type="file"]').first();
  if (!(await input.count())) {
    const photoBtn = dialog.getByRole("button", { name: /Ảnh\/video|Photo\/video/i }).first();
    if (await photoBtn.isVisible().catch(() => false)) await photoBtn.click();
    input = dialog.locator('input[type="file"]').first();
  }
  await input.setInputFiles(files);
  await jitter(3000, 5000 + media.length * 1500);
  return files.reduce((bytes, file) => bytes + fs.statSync(file).size, 0);
}

/** Đã bấm gửi thì mọi lỗi (trình duyệt sập, trang mất) đều là "chưa rõ đã lên chưa": không được tự làm lại. */
export async function afterSubmit<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); }
  catch (caught) { throw Object.assign(asError(caught), { unsure: true }); }
}

/** Gửi xong thì ô soạn trống lại; còn chữ hoặc Facebook báo chặn thì không được tính là đã gửi. */
export async function assertSent(page: Pick<Page, "waitForTimeout" | "getByText">, box: Pick<import("playwright-core").Locator, "innerText">, tries = 24) {
  let cleared = false;
  for (let i = 0; i < tries && !cleared; i++) {
    await page.waitForTimeout(500);
    cleared = !(await box.innerText().then((v) => v.trim(), () => "?"));
  }
  if (!cleared) throw new Error("đã gõ nhưng chưa thấy tin được gửi — kiểm tra tay trước khi gửi lại");
  const blocked = await page.getByText(/tạm thời bị chặn|temporarily blocked|can't use this feature|không thể dùng tính năng này/i).first().isVisible().catch(() => false);
  if (blocked) throw new Error("Facebook tạm thời bị chặn");
}

// Bấm Đăng (qua màn "Cài đặt bài viết" nếu có) rồi chờ hộp soạn bài đóng.
export async function submitComposer(s: Pick<Awaited<ReturnType<typeof openSession>>, "shot">, page: Page, postBtn: import("playwright-core").Locator, waitMs = 90_000) {
  await postBtn.click();
  await afterSubmit(async () => {
    // Profile/Page composer: "Tiếp/Next" opens a "Post settings" screen with the real Post button.
    const anyDialog = page.getByRole("dialog");
    const finalBtn = anyDialog.getByRole("button", { name: /^(Đăng|Post)$/i }).last();
    if (await finalBtn.waitFor({ timeout: 6000 }).then(() => true, () => false)) {
      // Nút biến mất hay mờ quá lâu thì để vòng chờ dưới quyết định: nó báo "chưa rõ đã lên chưa", không đăng lại.
      await waitUntilEnabled(finalBtn, waitMs).catch(() => {});
      await jitter(600, 1200);
      await finalBtn.click().catch(() => {});
    }
    // Done when no composer/settings dialog is left (uploads can take a while).
    // Hộp mời (vd. «Thêm nút WhatsApp») đè lên làm hộp soạn bị ẩn: bấm «Lúc khác», chưa coi là đã đóng.
    const composerOpen = async () => {
      const later = page.getByRole("dialog").getByRole("button", { name: /^(Lúc khác|Not now)$/i }).last();
      if (await later.isVisible().catch(() => false)) {
        await later.click().catch(() => {});
        return true;
      }
      return page.getByRole("dialog").filter({ hasText: /Tạo bài viết|Create post|Cài đặt bài viết|Post settings/i }).first().isVisible();
    };
    const until = Date.now() + waitMs;
    while (Date.now() < until && (await composerOpen())) await sleep(1500);
    if (await composerOpen()) {
      const shot = await s.shot("post-stuck");
      throw Object.assign(new Error("bấm Đăng nhưng hộp soạn bài không đóng"), { shot, unsure: true });
    }
  });
}

/** Link trỏ đúng một bài (không phải trang nhóm/trang cá nhân): chỉ link loại này mới được bình luận vào. */
export const isPostLink = (url: string) => /^https:\/\/(www|m|web)\.facebook\.com\/((([^/?]+\/(posts|videos))|(groups\/[^/?]+\/(posts|permalink))|reel)\/\w+|(permalink|story)\.php\?(.*&)?story_fbid=\w+|photo(\.php)?\/?\?(.*&)?fbid=\d+)/.test(url);

/** Link bài vừa tạo, đọc từ phản hồi GraphQL `story_create` của Facebook (mỗi dòng một JSON). */
export function postLinkFromResponse(body: string): string | null {
  for (const line of body.split("\n")) {
    if (!line.includes('"story_create"')) continue;
    try {
      const url = JSON.parse(line.replace(/^for \(;;\);/, ""))?.data?.story_create?.story?.url;
      if (typeof url === "string" && isPostLink(url)) return url;
    } catch { /* dòng không phải JSON */ }
  }
  return null;
}

/** Hộp soạn đóng chưa chắc bài đã lên Page: đăng thật thì Facebook trả link bài. */
export function assertPagePosted(type: string, postLink: string, pending: boolean) {
  if (type === "page" && !postLink && !pending) throw Object.assign(new Error("Facebook không trả link bài nên chưa chắc đã đăng lên Page"), { unsure: true });
}

type SeenPost = { url: string; text: string };

/** Các bài có cùng đoạn đầu với bài đang đăng (chỉ so chữ và số). Bài quá ngắn thì không nhận ra được. */
function sameStart(posts: SeenPost[], body: string): SeenPost[] {
  const key = (v: string) => v.replace(/[^\p{L}\p{N}]+/gu, "").slice(0, 40);
  const want = key(body);
  return want.length < 20 ? [] : posts.filter((p) => key(p.text) === want);
}

/** Link bài vừa đăng: Page có thêm một bài trùng đoạn đầu thì link mới xuất hiện là bài mới.
 *  So số bài chứ không so link, vì Facebook có thể đổi link giữa hai lần tải. */
export function newPostLink(before: SeenPost[], after: SeenPost[], body: string): string {
  const found = sameStart(after, body);
  const old = sameStart(before, body);
  // shortcut: lần đọc trước mà sót bài cũ trùng chữ thì có thể nhận nhầm; muốn chắc hơn thì so thêm giờ đăng.
  if (found.length <= old.length) return "";
  // Bài ghim cũ có thể đứng trên bài mới: chỉ nhận khi đúng một link chưa từng thấy.
  const fresh = found.filter((p) => !old.some((o) => o.url === p.url));
  return fresh.length === 1 && isPostLink(fresh[0].url) ? fresh[0].url : "";
}

/** Dòng nhật ký khi cả hai cách lấy link đều hụt, để biết hụt ở đâu. Không chép nội dung bài. */
export function pageLinkMiss(sawStory: boolean, before: SeenPost[], after: SeenPost[], body: string): string {
  const reply = sawStory ? "Facebook có phản hồi tạo bài nhưng không có link" : "Facebook không gửi phản hồi tạo bài";
  return `Dò link bài trên Page hụt: ${reply}; đọc Page thấy ${after.length} bài (trước khi đăng ${before.length}), trùng đoạn đầu ${sameStart(after, body).length} (trước ${sameStart(before, body).length})`;
}

/** Vài bài mới nhất trên Page; đọc không được thì coi như không thấy gì. */
async function pagePosts(page: Page, url: string): Promise<SeenPost[]> {
  try {
    await page.goto(url, { waitUntil: "domcontentloaded" });
    return await collectFeed(page, 5, TIMELINE_POST_RE, 3);
  } catch { return []; }
}

export async function createPost(account: BrowserAccount, where: Destination, { text = "", media = [] as MediaFile[], link = "", background = 0, dryRun = false, headless = true } = {}) {
  const actAs = where.type === "page" ? where.targetId : where.actAs || "";
  const s = await openSession(account, { actAs, headless });
  const { page } = s;
  try {
    const url = where.type === "group" ? `https://www.facebook.com/groups/${where.targetId}` : where.type === "page" ? `https://www.facebook.com/profile.php?id=${where.targetId}` : "https://www.facebook.com/me";
    const before = where.type === "page" && !dryRun ? await pagePosts(page, url) : [];
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(2500, 4000);
    await assertActingAs(s, actAs);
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
    let uploadWait = 0;
    if (media.length) uploadWait = uploadWaitMs(await attachMedia(dialog, media));
    else if (link) await jitter(2500, 4000); // let the link card load

    const postBtn = dialog.getByRole("button", { name: /^(Đăng|Post|Tiếp|Next)$/i }).last();
    await postBtn.waitFor();
    if (uploadWait) await waitUntilEnabled(postBtn, uploadWait);
    if (dryRun) {
      const shot = await s.shot("dryrun-post");
      return { ok: true, dryRun: true, shot };
    }
    let postLink = "";
    let sawStory = false;
    page.on("response", (res) => {
      if (res.url().includes("/api/graphql")) void res.text().then((t) => { sawStory ||= t.includes('"story_create"'); postLink ||= postLinkFromResponse(t) || ""; }).catch(() => {});
    });
    await submitComposer(s, page, postBtn, uploadWait || undefined);
    await jitter(1500, 2500);
    const pending = await page.getByText(/đang chờ phê duyệt|pending approval|đang chờ quản trị viên/i).first().isVisible().catch(() => false);
    if (where.type === "page" && !postLink && !pending) {
      const after = await pagePosts(page, url);
      postLink = newPostLink(before, after, body);
      if (!postLink) log("warn", pageLinkMiss(sawStory, before, after, body));
    }
    assertPagePosted(where.type, postLink, pending);
    return { ok: true, pending, url: postLink || url };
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
  const actAs = where.type === "page" ? where.targetId : "";
  const s = await openSession(account, { actAs, headless });
  const { page } = s;
  try {
    await page.goto("https://www.facebook.com/reels/create/", { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await assertActingAs(s, actAs);
    await jitter(4000, 6000);
    await dismissPopups(page);
    const input = page.locator('input[type="file"][accept*="video"]').first();
    if (!(await input.waitFor({ state: "attached", timeout: 20000 }).then(() => true, () => false))) throw new Error("không mở được trang tạo Reel");
    await input.setInputFiles(await mediaPaths([video]));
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
    await afterSubmit(async () => {
      const until = Date.now() + 120_000;
      while (Date.now() < until && /\/reels\/create/.test(page.url()) && (await postBtn.isVisible())) await sleep(2000);
      if (/\/reels\/create/.test(page.url()) && (await postBtn.isVisible())) {
        throw Object.assign(new Error("bấm Đăng Reel nhưng trang không chuyển"), { shot: await s.shot("reel-stuck") });
      }
    });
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
  const actAs = where.type === "page" ? where.targetId : "";
  const s = await openSession(account, { actAs, headless });
  const { page } = s;
  try {
    await page.goto("https://www.facebook.com/stories/create/", { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await assertActingAs(s, actAs);
    await jitter(4000, 6000);
    await dismissPopups(page);
    const input = page.locator('input[type="file"]').first();
    if (!(await input.waitFor({ state: "attached", timeout: 20000 }).then(() => true, () => false))) throw new Error("không mở được trang tạo tin");
    await input.setInputFiles(await mediaPaths([file]));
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
    await afterSubmit(async () => {
      const until = Date.now() + 90_000;
      while (Date.now() < until && (await share.isVisible())) await sleep(2000);
      if (await share.isVisible()) throw Object.assign(new Error("bấm Chia sẻ lên tin nhưng chưa xong"), { shot: await s.shot("story-stuck") });
    });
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
export async function createComment(account: BrowserAccount, postUrl: string, { text = "", actAs = "", dryRun = false, headless = true, beforeSend }: { text?: string; actAs?: string; dryRun?: boolean; headless?: boolean; beforeSend?: () => void } = {}) {
  const s = await openSession(account, { actAs, headless });
  const { page } = s;
  try {
    await page.goto(postUrl, { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(2500, 4000);
    await assertActingAs(s, actAs);
    const box = page.locator('[contenteditable="true"][aria-label*="Bình luận" i], [contenteditable="true"][aria-label*="comment" i], [contenteditable="true"][aria-label*="Viết câu trả lời" i]').first();
    if (!(await box.waitFor({ timeout: 25000 }).then(() => true, () => false))) {
      const btn = page.getByRole("button", { name: /^(Bình luận|Comment|Viết bình luận)$/i }).first();
      if (await btn.isVisible().catch(() => false)) await btn.click();
      await box.waitFor({ timeout: 10000 }).catch(() => { throw new Error("không thấy ô bình luận (bài có thể đã tắt bình luận hoặc bị xoá)"); });
    }
    await box.scrollIntoViewIfNeeded().catch(() => {});
    await box.click();
    await jitter(300, 800);
    beforeSend?.();
    await typeHuman(page, text ?? "");
    if (dryRun) return { ok: true, dryRun: true, shot: await s.shot("dryrun-comment") };
    beforeSend?.();
    await afterSubmit(async () => {
      await page.keyboard.press("Enter");
      await jitter(2500, 4000);
      await assertSent(page, box);
    });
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
export async function readGroupFeed(account: BrowserAccount, groupId: string, { limit = 15, headless = true, actAs = "", rounds = 8 } = {}) {
  const s = await openSession(account, { headless, actAs });
  const { page } = s;
  try {
    await page.goto(`https://www.facebook.com/groups/${groupId}?sorting_setting=CHRONOLOGICAL`, { waitUntil: "domcontentloaded" });
    return await collectFeed(page, limit, "\\/groups\\/[^/]+\\/(posts|permalink)\\/\\d+", rounds);
  } finally {
    await s.close();
  }
}

/** Link bài trên trang cá nhân / fanpage: /<tên>/posts/<id>, permalink.php?story_fbid=…,
 *  /<tên>/videos/<id>, /reel/<id>. Giữ query cho permalink.php vì id bài nằm ở đó. */
const TIMELINE_POST_RE = "facebook\\.com\\/(?:(?!groups\\/)[^/?#]+\\/posts\\/[\\w]+|permalink\\.php\\?story_fbid=[\\w]+(?:&|&amp;)id=\\d+|story\\.php\\?story_fbid=[\\w]+(?:&|&amp;)id=\\d+|(?!groups\\/)[^/?#]+\\/videos\\/\\d+|reel\\/\\d+)";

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

async function collectFeed(page: Page, limit: number, linkRe: string, rounds = 8) {
  {
    await assertLoggedIn(page);
    await jitter(3000, 4500);
    await dismissPopups(page);
    const seen = new Map();
    for (let i = 0; i < rounds && seen.size < limit; i++) {
      const batch = await page.evaluate((reSrc) => {
        const re = new RegExp(reSrc);
        const out: { url: string; text: string; author: string; authorUrl: string; imgAlt: string; image: string; reactionsRaw: string }[] = [];
        for (const art of document.querySelectorAll('[role="feed"] > div, div[role="article"]')) {
          if (art.closest('div[role="article"][aria-label^="Bình luận"], div[role="article"][aria-label^="Comment"]')) continue;
          const a = [...art.querySelectorAll<HTMLAnchorElement>("a[href]")].map((x) => x.href).find((h) => re.test(h));
          if (!a) continue;
          const url = /permalink\.php|story\.php/.test(a) ? a.replace(/&__.*$/, "").replace(/&comment_id=.*$/, "") : a.split("?")[0].replace(/\/$/, "");
          const msg = art.querySelector<HTMLElement>('[data-ad-rendering-role="story_message"], [data-ad-preview="message"], [data-ad-comet-preview="message"]');
          const text = (msg?.innerText || "").replace(/\n?Xem thêm$/, "").slice(0, 1500);
          const author = art.querySelector<HTMLElement>('[data-ad-rendering-role="profile_name"]')?.innerText || "";
          const authorUrl = art.querySelector<HTMLAnchorElement>('[data-ad-rendering-role="profile_name"] a[href]')?.href || "";
          const imgAlt = [...art.querySelectorAll<HTMLImageElement>("img[alt]")].map((i) => i.alt).filter((t) => t.length > 15 && !/ảnh đại diện|profile/i.test(t)).slice(0, 2).join(" | ");
          const image = [...art.querySelectorAll("img")].find((i) => i.naturalWidth > 200)?.src || "";
          const reactEl = [...art.querySelectorAll("[aria-label]")].find((el) => /(Tất cả cảm xúc|All reactions)/i.test(el.getAttribute("aria-label") || ""));
          let reactionsRaw = "";
          if (reactEl) {
            const own = (reactEl.textContent || "").trim();
            const near = (reactEl.nextElementSibling?.textContent || reactEl.parentElement?.textContent || "").trim();
            reactionsRaw = /\d/.test(own) ? own : /\d/.test(near) ? near : (reactEl.getAttribute("aria-label") || "");
          }
          out.push({ url, text, author, authorUrl, imgAlt, image, reactionsRaw });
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
/** `post.text` (nếu truyền) nhận chữ của chính bài, để bắt SĐT người đăng. */
export async function readPostComments(account: BrowserAccount, postUrl: string, { actAs = "", headless = true, limit = 40, expand = 3, post }: {actAs?: string; headless?: boolean; limit?: number; expand?: number; post?: {text: string}} = {}) {
  const s = await openSession(account, { headless, actAs });
  const { page } = s;
  try {
    await page.goto(postUrl, { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(3000, 4500);
    await dismissPopups(page);
    for (let i = 0; i < expand; i++) {
      const more = page.getByRole("button", { name: /(Xem thêm bình luận|View more comments|Xem các bình luận trước|Xem tất cả)/i }).first();
      if (!(await more.isVisible().catch(() => false))) break;
      await more.click().catch(() => {});
      await jitter(1500, 2500);
    }
    if (post) post.text = await page.locator('[data-ad-rendering-role="story_message"], [data-ad-preview="message"], [data-ad-comet-preview="message"]').first().innerText({ timeout: 3000 }).catch(() => "");
    const items = await page.evaluate(() => [...document.querySelectorAll('div[role="article"][aria-label]')]
      .filter((a) => /^(Bình luận|Comment|Phản hồi|Reply)/i.test(a.getAttribute("aria-label") || ""))
      .map((a) => {
        const label = a.getAttribute("aria-label") || "";
        const author = label.replace(/^(Bình luận|Comment|Phản hồi|Reply)(\s+(của|dưới tên|bởi|by|from))?\s*/i, "")
          .replace(/\s+(\d+\s*(giây|phút|giờ|ngày|tuần|tháng|năm|[smhdwy])(?!\p{L}).*|vào .*|Vừa xong.*)$/iu, "").trim();
        const own = [...a.querySelectorAll<HTMLElement>('div[dir="auto"]')].filter((d) => d.closest('[role="article"]') === a && !d.querySelector('div[dir="auto"]'));
        const text = [...new Set(own.map((d) => d.innerText.trim()).filter(Boolean))].join("\n");
        const img = [...a.querySelectorAll("img")].find((i) => i.closest('[role="article"]') === a && i.naturalWidth > 100)?.src || "";
        const link = [...a.querySelectorAll<HTMLAnchorElement>('a[href*="comment_id="]')].find((x) => x.closest('[role="article"]') === a)?.href || "";
        const authorUrl = [...a.querySelectorAll<HTMLAnchorElement>("a[href]")].find((x) => x.closest('[role="article"]') === a && x.innerText.trim() === author)?.href || "";
        return { author, authorUrl, text, img, link, reply: /^(Phản hồi|Reply)/i.test(label) };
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

const REACTIONS: Record<string, RegExp> = { like: /^(Thích|Like)$/i, love: /^(Yêu thích|Love)$/i, care: /^(Thương thương|Care)$/i, haha: /^Haha$/i, wow: /^Wow$/i, sad: /^(Buồn|Sad)$/i, angry: /^(Phẫn nộ|Angry)$/i };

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
    await assertActingAs(s, actAs);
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
        await afterSubmit(async () => {
          await page.keyboard.press("Enter");
          await jitter(2500, 4000);
          const blocked = await page.getByText(/tạm thời bị chặn|temporarily blocked|can't use this feature|không thể dùng tính năng này|đã bị hạn chế/i).first().isVisible();
          if (blocked) throw new Error("Facebook tạm thời bị chặn bình luận");
        });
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

/**
 * Bộ chọn link của đúng bình luận trong commentUrl ("" nếu không có mã). Link câu trả lời con là
 * comment_id=<cha>&reply_comment_id=<con> — không loại ra thì trả lời bình luận cha sẽ trúng con.
 */
export const commentLink = (url: unknown) => {
  const s = String(url || "");
  const child = s.match(/[?&]reply_comment_id=([\w%=-]+)/)?.[1];
  if (child) return `a[href*="reply_comment_id=${child}"]`;
  const cid = s.match(/[?&]comment_id=([\w%=-]+)/)?.[1];
  return cid ? `a[href*="comment_id=${cid}"]:not([href*="reply_comment_id="])` : "";
};

/** Reply under one comment (commentUrl contains comment_id=). */
export async function replyToComment(account: BrowserAccount, commentUrl: string, text: string, { dryRun = false, headless = true, actAs = "" } = {}) {
  const s = await openSession(account, { headless, actAs });
  const { page } = s;
  try {
    await page.goto(commentUrl, { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await assertActingAs(s, actAs);
    await jitter(3500, 5000);
    await dismissPopups(page);
    const link = commentLink(commentUrl);
    let art = link ? page.locator(`div[role="article"]:has(${link})`).last() : null;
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
    await afterSubmit(async () => {
      await page.keyboard.press("Enter");
      await jitter(2500, 4000);
      await assertSent(page, box);
    });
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
const COMMENT_MENU_LABEL = /(Chỉnh sửa hoặc xóa|Chỉnh sửa hoặc xoá|Hành động|More|Thêm)/i;

/** Ẩn và nhắn riêng là thao tác ghi: không chắc đúng bình luận thì báo lỗi, không đoán. */
export async function locateCommentArticle(page: Page, commentUrl: string) {
  const link = commentLink(commentUrl);
  let art = link ? page.locator(`div[role="article"][aria-label]:has(${link})`).last() : null;
  if (!art || !(await art.count())) art = link ? page.locator(`div[role="article"]:has(${link})`).last() : null;
  if (!art || !(await art.count())) throw new Error("không tìm thấy bình luận (có thể đã bị xoá)");
  return art;
}

/** Ẩn một bình luận trên bài viết Facebook. */
export async function hideComment(account: BrowserAccount, commentUrl: string, { actAs = "", dryRun = false, headless = true } = {}) {
  const s = await openSession(account, { headless, actAs });
  const { page } = s;
  try {
    await page.goto(commentUrl, { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await assertActingAs(s, actAs);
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
    await assertActingAs(s, actAs);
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
    await afterSubmit(async () => {
      await page.keyboard.press("Enter");
      await jitter(2500, 4000);
      const blocked = await page.getByText(/tạm thời bị chặn|temporarily blocked|can't use this feature|không thể dùng tính năng này/i).first().isVisible();
      if (blocked) throw new Error("Facebook tạm thời bị chặn bình luận");
    });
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

export { scrollJoinedGroups, searchGroups, joinStateFromLabels, joinGroup } from "./browser-groups.js";
