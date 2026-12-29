import { asError } from "../../../infrastructure/errors.js";
import { http } from "./http.mjs";
// Đăng bài qua trình duyệt thật cho kênh không có API mở cho shop nhỏ: Facebook cá nhân, TikTok, YouTube.
// Mỗi kênh một hồ sơ Chrome riêng ở data/browser/<id>: chủ đăng nhập một lần trong cửa sổ mở ra, cookie giữ lại cho các lần đăng sau.
// Máy không lưu mật khẩu — chỉ giữ phiên đăng nhập như Chrome thường.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const hasCookie = (name: string, domain: string) => (cookies: {name: string; domain: string}[]) => cookies.some((c) => c.name === name && c.domain.includes(domain));
export const BROWSER_KINDS: Record<string, { name: string; loginUrl: string; url: string; isLoggedIn: ReturnType<typeof hasCookie> }> = {
  fbcn: { name: "Facebook cá nhân", loginUrl: "https://www.facebook.com/", url: "https://www.facebook.com", isLoggedIn: hasCookie("c_user", "facebook") },
  tiktok: { name: "TikTok", loginUrl: "https://www.tiktok.com/login", url: "https://www.tiktok.com", isLoggedIn: hasCookie("sessionid", "tiktok") },
  youtube: { name: "YouTube", loginUrl: "https://studio.youtube.com/", url: "https://www.youtube.com", isLoggedIn: hasCookie("SAPISID", "youtube") },
};
const isVideo = (u: string, type = "") => /^video\//.test(type) || /\.(mp4|mov|webm|m4v)(\?|$)/i.test(u);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createBrowserPool({ folder, reportError, onLoginChange }: {
  folder: string;
  reportError: (channel: string, error: string) => void;
  onLoginChange?: (id: string, loggedIn: boolean) => void;
}) {
  const openContexts = new Map();   // id -> context đang mở (cửa sổ đăng nhập hoặc lượt đăng)
  const profileDir = (id: string) => { const d = path.join(folder, id.replace(/[^\w-]/g, "")); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); return d; };
  async function openContext(id: string) {
    if (openContexts.get(id)) return openContexts.get(id);
    const ctx = await chromium.launchPersistentContext(profileDir(id), { channel: "chrome", headless: false, viewport: null, args: ["--disable-blink-features=AutomationControlled"] });
    openContexts.set(id, ctx); ctx.on("close", () => openContexts.delete(id));
    return ctx;
  }
  const isLoggedIn = async (ctx: import("playwright-core").BrowserContext, kind: string) => BROWSER_KINDS[kind].isLoggedIn(await ctx.cookies(BROWSER_KINDS[kind].url));

  /** Mở cửa sổ cho chủ đăng nhập; theo dõi cookie, đăng nhập xong thì báo onLoginChange(id, true). */
  async function openLogin(id: string, kind: string) {
    const ctx = await openContext(id), p = ctx.pages()[0] || await ctx.newPage();
    await p.goto(BROWSER_KINDS[kind].loginUrl, { waitUntil: "domcontentloaded" }).catch(() => {});
    await p.bringToFront().catch(() => {});
    (async () => {
      let previous = null;
      while (openContexts.get(id) === ctx) {
        const ok = await isLoggedIn(ctx, kind).catch(() => null);
        if (ok !== null && ok !== previous) { previous = ok; onLoginChange?.(id, ok); }
        await sleep(3000);
      }
    })();
  }

  async function downloadMedia(url: string) {
    const r = await http.get(url, { timeout: 120e3, responseType: "arraybuffer" });
    if (r.status >= 400) throw new Error("Không tải được ảnh/video: HTTP " + r.status);
    const type = String(r.headers["content-type"] || ""), video = isVideo(url, type);
    const extension = video ? (type.includes("quicktime") ? ".mov" : type.includes("webm") ? ".webm" : ".mp4") : type.includes("png") ? ".png" : type.includes("webp") ? ".webp" : ".jpg";
    const f = path.join(os.tmpdir(), "revid-dang-" + Date.now() + extension);
    fs.writeFileSync(f, Buffer.from(r.data));
    return { f, video };   // f: đường dẫn tệp tạm
  }
  // Chờ nút bật lên (video còn đang tải/xử lý) rồi bấm.
  async function clickWhenEnabled(button: import("playwright-core").Locator, submit: () => void, max = 300e3) {
    const deadline = Date.now() + max;
    await button.waitFor({ timeout: 60e3 });
    while (Date.now() < deadline) {
      const disabled = await button.evaluate((e) => ("disabled" in e && e.disabled) || e.getAttribute("aria-disabled") === "true" || e.getAttribute("data-disabled") === "true").catch(() => true);
      if (!disabled) { submit(); return button.click(); }
      await sleep(2000);
    }
    throw new Error("Nút đăng không bật lên sau " + max / 1000 + " giây");
  }

  const PUBLISHERS: Record<string, (p: import("playwright-core").Page, text: string, file: {f:string; video:boolean} | null, submit: () => void) => Promise<void>> = {
    async fbcn(p: import("playwright-core").Page, text: string, file: { f: string; video: boolean } | null, submit: () => void) {
      await p.goto("https://www.facebook.com/", { waitUntil: "domcontentloaded" });
      await p.getByRole("button", { name: /Bạn đang nghĩ gì|What's on your mind/i }).first().click({ timeout: 30e3 });
      const dialog = p.getByRole("dialog").filter({ has: p.getByRole("textbox") }).last();
      await dialog.getByRole("textbox").first().click({ timeout: 30e3 });
      await p.keyboard.insertText(text);
      if (file) {
        if (!(await dialog.locator("input[type=file]").count())) await dialog.getByRole("button", { name: /Ảnh\/video|Photo\/video/i }).first().click();
        await dialog.locator("input[type=file]").first().setInputFiles(file.f);
        await sleep(3000);
      }
      await clickWhenEnabled(dialog.getByRole("button", { name: /^(Đăng|Post)$/ }).last(), submit, 180e3);
      await dialog.waitFor({ state: "detached", timeout: 180e3 });
    },
    async tiktok(p: import("playwright-core").Page, text: string, file: { f: string; video: boolean } | null, submit: () => void) {
      if (!file) throw new Error("TikTok cần ảnh hoặc video — dán link cho bài này");
      await p.goto("https://www.tiktok.com/tiktokstudio/upload", { waitUntil: "domcontentloaded" });
      await p.locator("input[type=file]").first().setInputFiles(file.f, { timeout: 60e3 });
      const caption = p.locator(".public-DraftEditor-content, [contenteditable=true]").first();
      await caption.waitFor({ timeout: 180e3 }); await caption.click();
      await p.keyboard.press(process.platform === "darwin" ? "Meta+A" : "Control+A"); await p.keyboard.press("Delete");
      await p.keyboard.insertText(text.slice(0, 2200));
      await clickWhenEnabled(p.locator('button[data-e2e="post_video_button"]').or(p.getByRole("button", { name: /^(Đăng|Post)$/ })).first(), submit);
      await p.waitForURL((u) => !/\/upload/.test(u.pathname), { timeout: 180e3 }).catch(async () => {
        if (!(await p.getByText(/đã được đăng|được tải lên|uploaded|posted/i).count())) throw new Error("TikTok chưa xác nhận đã đăng");
      });
    },
    async youtube(p: import("playwright-core").Page, text: string, file: { f: string; video: boolean } | null, submit: () => void) {
      if (!file?.video) throw new Error("YouTube chỉ nhận video — dán link video cho bài này");
      await p.goto("https://www.youtube.com/upload", { waitUntil: "domcontentloaded" });
      await p.locator("input[type=file]").first().setInputFiles(file.f, { timeout: 60e3 });
      const [head, ...body] = text.trim().split("\n");
      const fill = async (selector: string, value: string) => { const el = p.locator(selector).first(); await el.waitFor({ timeout: 120e3 }); await el.click(); await p.keyboard.press(process.platform === "darwin" ? "Meta+A" : "Control+A"); await p.keyboard.insertText(value); };
      await fill("#title-textarea #textbox", head.slice(0, 100));
      await fill("#description-textarea #textbox", (body.join("\n").trim() || text).slice(0, 5000));
      await p.locator('tp-yt-paper-radio-button[name="VIDEO_MADE_FOR_KIDS_NOT_MFK"]').click();
      for (let i = 0; i < 3; i++) { await p.locator("#next-button").click(); await sleep(1500); }
      await p.locator('tp-yt-paper-radio-button[name="PUBLIC"]').click();
      await clickWhenEnabled(p.locator("#done-button"), submit);
      await p.locator("ytcp-video-share-dialog, ytcp-uploads-still-processing-dialog").first().waitFor({ timeout: 300e3 });
    },
  };

  /** Đăng một bài lên kênh k = { id, loai }. Trả { id } hoặc { loi } như các kênh API. */
  async function publish(k: Record<string, any>, b: Record<string, any>) {
    const wasOpen = openContexts.has(k.id);
    let ctx, p, file, submitted = false;
    try {
      ctx = await openContext(k.id);
      if (!(await isLoggedIn(ctx, k.kind))) return { error: "Chưa đăng nhập — bấm \"Đăng nhập\" ở kênh này trong Lịch đăng bài" };
      const src = b.media?.[0] || b.image;
      file = src ? await downloadMedia(src) : null;
      p = await ctx.newPage();
      await PUBLISHERS[k.kind](p, b.content, file, () => { submitted = true; });
      return { id: "td-" + Date.now().toString(36) };
    } catch (caught) {
      const e = asError(caught);
      reportError?.("publishing", `${BROWSER_KINDS[k.kind]?.name}: ${e.message.split("\n")[0]}`);
      const error = e.message.split("\n")[0].slice(0, 200);
      // Đã bấm đăng thì bài có thể đã lên: "chưa rõ" để không đăng lại.
      if (submitted) return { error: `Chưa rõ đã đăng chưa (${error}) — kiểm tra trên trang. Nếu chưa có bài thì tạo bài mới, duyệt lại bài này không đăng kênh này`, unknown: true };
      return { error };
    } finally {
      if (file) fs.rm(file.f, () => {});
      await p?.close().catch(() => {});
      if (!wasOpen) await ctx?.close().catch(() => {});
    }
  }
  return { openLogin, publish };
}
