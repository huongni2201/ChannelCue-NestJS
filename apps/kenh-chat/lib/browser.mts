// Đăng bài qua trình duyệt thật cho kênh không có API mở cho shop nhỏ: Facebook cá nhân, TikTok, YouTube.
// Mỗi kênh một hồ sơ Chrome riêng ở data/trinh-duyet/<id>: chủ đăng nhập một lần trong cửa sổ mở ra, cookie giữ lại cho các lần đăng sau.
// Máy không lưu mật khẩu — chỉ giữ phiên đăng nhập như Chrome thường.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const co = (name, mien) => (list) => list.some((c) => c.name === name && c.domain.includes(mien));
export const BROWSER_KINDS = {
  fbcn: { ten: "Facebook cá nhân", vao: "https://www.facebook.com/", url: "https://www.facebook.com", daVao: co("c_user", "facebook") },
  tiktok: { ten: "TikTok", vao: "https://www.tiktok.com/login", url: "https://www.tiktok.com", daVao: co("sessionid", "tiktok") },
  youtube: { ten: "YouTube", vao: "https://studio.youtube.com/", url: "https://www.youtube.com", daVao: co("SAPISID", "youtube") },
};
const laVideo = (u, type = "") => /^video\//.test(type) || /\.(mp4|mov|webm|m4v)(\?|$)/i.test(u);
const ngu = (ms) => new Promise((r) => setTimeout(r, ms));

export function createBrowserPool({ thuMuc: folder, reportError, khiDoi }) {
  const mo = new Map();   // id -> context đang mở (cửa sổ đăng nhập hoặc lượt đăng)
  const hoSo = (id) => { const d = path.join(folder, id.replace(/[^\w-]/g, "")); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); return d; };
  async function moCtx(id) {
    if (mo.get(id)) return mo.get(id);
    const ctx = await chromium.launchPersistentContext(hoSo(id), { channel: "chrome", headless: false, viewport: null, args: ["--disable-blink-features=AutomationControlled"] });
    mo.set(id, ctx); ctx.on("close", () => mo.delete(id));
    return ctx;
  }
  const daVao = async (ctx, kind) => BROWSER_KINDS[kind].daVao(await ctx.cookies(BROWSER_KINDS[kind].url));

  /** Mở cửa sổ cho chủ đăng nhập; theo dõi cookie, đăng nhập xong thì báo khiDoi(id, true). */
  async function dangNhap(id, kind) {
    const ctx = await moCtx(id), p = ctx.pages()[0] || await ctx.newPage();
    await p.goto(BROWSER_KINDS[kind].vao, { waitUntil: "domcontentloaded" }).catch(() => {});
    await p.bringToFront().catch(() => {});
    (async () => {
      let previous = null;
      while (mo.get(id) === ctx) {
        const ok = await daVao(ctx, kind).catch(() => null);
        if (ok !== null && ok !== previous) { previous = ok; khiDoi?.(id, ok); }
        await ngu(3000);
      }
    })();
  }

  async function taiVe(url) {
    const r = await fetch(url, { signal: AbortSignal.timeout(120e3) });
    if (!r.ok) throw new Error("Không tải được ảnh/video: HTTP " + r.status);
    const type = r.headers.get("content-type") || "", video = laVideo(url, type);
    const extension = video ? (type.includes("quicktime") ? ".mov" : type.includes("webm") ? ".webm" : ".mp4") : type.includes("png") ? ".png" : type.includes("webp") ? ".webp" : ".jpg";
    const f = path.join(os.tmpdir(), "revid-dang-" + Date.now() + extension);
    fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
    return { f, video };
  }
  // Chờ nút bật lên (video còn đang tải/xử lý) rồi bấm.
  async function bamKhiBat(nut, max = 300e3) {
    const het = Date.now() + max;
    await nut.waitFor({ timeout: 60e3 });
    while (Date.now() < het) {
      const tat = await nut.evaluate((e) => e.disabled || e.getAttribute("aria-disabled") === "true" || e.getAttribute("data-disabled") === "true").catch(() => true);
      if (!tat) return nut.click();
      await ngu(2000);
    }
    throw new Error("Nút đăng không bật lên sau " + max / 1000 + " giây");
  }

  const DANG = {
    async fbcn(p, text, file) {
      await p.goto("https://www.facebook.com/", { waitUntil: "domcontentloaded" });
      await p.getByRole("button", { name: /Bạn đang nghĩ gì|What's on your mind/i }).first().click({ timeout: 30e3 });
      const hop = p.getByRole("dialog").filter({ has: p.getByRole("textbox") }).last();
      await hop.getByRole("textbox").first().click({ timeout: 30e3 });
      await p.keyboard.insertText(text);
      if (file) {
        if (!(await hop.locator("input[type=file]").count())) await hop.getByRole("button", { name: /Ảnh\/video|Photo\/video/i }).first().click();
        await hop.locator("input[type=file]").first().setInputFiles(file.f);
        await ngu(3000);
      }
      await bamKhiBat(hop.getByRole("button", { name: /^(Đăng|Post)$/ }).last(), 180e3);
      await hop.waitFor({ state: "detached", timeout: 180e3 });
    },
    async tiktok(p, text, file) {
      if (!file) throw new Error("TikTok cần ảnh hoặc video — dán link cho bài này");
      await p.goto("https://www.tiktok.com/tiktokstudio/upload", { waitUntil: "domcontentloaded" });
      await p.locator("input[type=file]").first().setInputFiles(file.f, { timeout: 60e3 });
      const cap = p.locator(".public-DraftEditor-content, [contenteditable=true]").first();
      await cap.waitFor({ timeout: 180e3 }); await cap.click();
      await p.keyboard.press(process.platform === "darwin" ? "Meta+A" : "Control+A"); await p.keyboard.press("Delete");
      await p.keyboard.insertText(text.slice(0, 2200));
      await bamKhiBat(p.locator('button[data-e2e="post_video_button"]').or(p.getByRole("button", { name: /^(Đăng|Post)$/ })).first());
      await p.waitForURL((u) => !/\/upload/.test(u.pathname), { timeout: 180e3 }).catch(async () => {
        if (!(await p.getByText(/đã được đăng|được tải lên|uploaded|posted/i).count())) throw new Error("TikTok chưa xác nhận đã đăng");
      });
    },
    async youtube(p, text, file) {
      if (!file?.video) throw new Error("YouTube chỉ nhận video — dán link video cho bài này");
      await p.goto("https://www.youtube.com/upload", { waitUntil: "domcontentloaded" });
      await p.locator("input[type=file]").first().setInputFiles(file.f, { timeout: 60e3 });
      const [head, ...body] = text.trim().split("\n");
      const o = async (sel, x) => { const e = p.locator(sel).first(); await e.waitFor({ timeout: 120e3 }); await e.click(); await p.keyboard.press(process.platform === "darwin" ? "Meta+A" : "Control+A"); await p.keyboard.insertText(x); };
      await o("#title-textarea #textbox", head.slice(0, 100));
      await o("#description-textarea #textbox", (body.join("\n").trim() || text).slice(0, 5000));
      await p.locator('tp-yt-paper-radio-button[name="VIDEO_MADE_FOR_KIDS_NOT_MFK"]').click();
      for (let i = 0; i < 3; i++) { await p.locator("#next-button").click(); await ngu(1500); }
      await p.locator('tp-yt-paper-radio-button[name="PUBLIC"]').click();
      await bamKhiBat(p.locator("#done-button"));
      await p.locator("ytcp-video-share-dialog, ytcp-uploads-still-processing-dialog").first().waitFor({ timeout: 300e3 });
    },
  };

  /** Đăng một bài lên kênh k = { id, loai }. Trả { id } hoặc { loi } như các kênh API. */
  async function dang(k, b) {
    const dangMo = mo.has(k.id);
    let ctx, p, file;
    try {
      ctx = await moCtx(k.id);
      if (!(await daVao(ctx, k.loai))) return { loi: "Chưa đăng nhập — bấm \"Đăng nhập\" ở kênh này trong Lịch đăng bài" };
      file = b.anh ? await taiVe(b.anh) : null;
      p = await ctx.newPage();
      await DANG[k.loai](p, b.noiDung, file);
      return { id: "td-" + Date.now().toString(36) };
    } catch (e) {
      reportError?.("dang-bai", `${BROWSER_KINDS[k.loai]?.ten}: ${e.message.split("\n")[0]}`);
      return { loi: e.message.split("\n")[0].slice(0, 200) };
    } finally {
      if (file) fs.rm(file.f, () => {});
      await p?.close().catch(() => {});
      if (!dangMo) await ctx?.close().catch(() => {});
    }
  }
  return { dangNhap, dang };
}
