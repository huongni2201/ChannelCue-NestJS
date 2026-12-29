import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Page, Response } from "playwright-core";
import {
  assertUsable,
  attachFiles,
  dismissOverlays,
  extractImageViaCanvas,
  extractReplyMarkdown,
  hasVisibleSelector,
  isTransientStatusText,
  stableText,
  wlog,
} from "./common.js";
import type { Media, MediaKind, WebChatDriver } from "./types.js";

// Selector cho giao diện Muse (https://muse.ai — Meta personal AI agent, Next.js + OIDC auth.meta.com).
const SEL = {
  input: "textarea, [contenteditable='true'][role='textbox'], [role='textbox'][contenteditable='true']",
  send: [
    'button[aria-label*="Send" i]',
    'button[aria-label*="Submit" i]',
    'button[aria-label*="Gửi" i]',
    'button[data-testid*="send" i]',
    'button[type="submit"]',
  ].join(", "),
  stop: [
    'button[aria-label*="Stop" i]',
    'button[aria-label*="Cancel" i]',
    // "Tạm dừng" là nút của trình phát video, không phải nút dừng trả lời.
    'button[aria-label*="Dừng" i]:not([aria-label*="Tạm dừng" i])',
    'button[aria-label*="Ngừng" i]',
    'button[data-testid*="stop" i]',
    '[aria-busy="true"]',
    '[role="progressbar"]',
    "[data-testid='hatch-chat-typing-indicator']",
  ].join(", "),
  loggedOutDom: '[data-testid="native-auth-access-pane"], [data-testid="native-auth-account-list"]',
  newThread: [
    'a[href="/thread/new"]',
    'button[aria-label*="New chat" i]',
    'button[aria-label*="New thread" i]',
    'button[aria-label*="Cuộc trò chuyện mới" i]',
    '[data-testid*="new-thread" i]',
    '[data-testid*="new-chat" i]',
  ].join(", "),
  // Lấy từ mã trang Muse; không thêm selector đoán mò: extractReplyMarkdown gộp mọi selector nên sẽ đọc nhầm phần tử khác.
  reply: "[data-message-role='assistant']",
  strip: [
    "style",
    "script",
    "pre",
    "button",
    "svg",
    "[data-testid*='thought' i]",
    "[data-testid*='reasoning' i]",
    "[data-testid*='tool' i]",
    "[role='progressbar']",
  ].join(", "),
};

const BLOCKED = /too many requests|try again later|unusual activity|rate limit|reached (?:your|the) limit|đạt giới hạn/i;
const LOGGED_OUT = /\/(?:login|accounts|oidc\/logged-out|auth_platform)|auth\.meta\.com/i;
// Video: Muse hay báo "đang tạo" rồi mới xong, nên chỉ lời từ chối mới được dừng sớm.
const VIDEO_REFUSAL = /chưa (?:tạo|thể)|không (?:thể|khả dụng|tạo được|hỗ trợ)|cannot|can[’']t|couldn[’']t|unable to|(?:not|isn[’']t) (?:currently )?(?:available|supported)/i;

const HISTORY_TIMEOUT_MS = 5_000;
const HISTORY_SETTLE_MS = 1_000;

interface CapturedNetMedia {
  url: string;
  kind: MediaKind;
  contentType: string;
  size: number;
}

interface MuseTurnState {
  minRootCount: number;
  excludeUrls: Set<string>;
  sentPrompt: string;
  netMedia: CapturedNetMedia[];
  detachListener?: () => void;
}

const turnState = new WeakMap<Page, MuseTurnState>();

/** Kiểm tra URL có phải màn hình đăng nhập / hết phiên của Muse (Meta OIDC) hay không. */
export function isMuseLoggedOutUrl(url: string): boolean {
  return LOGGED_OUT.test(String(url || ""));
}

/** Bỏ phản hồi bị đọc nhầm là chính prompt người dùng vừa gửi. */
export function filterMuseReplyText(reply: string, sentPrompt: string): string {
  const cleanReply = String(reply || "").replace(/\s+/g, " ").trim();
  const cleanPrompt = String(sentPrompt || "").replace(/\s+/g, " ").trim();
  if (!cleanReply) return "";
  if (cleanPrompt && cleanReply === cleanPrompt) return "";
  if (cleanPrompt.length >= 40 && cleanReply.startsWith(cleanPrompt.slice(0, 80)) && cleanReply.length <= cleanPrompt.length + 12) {
    return "";
  }
  return String(reply || "").trim();
}

async function checkMuseUsable(page: Page): Promise<void> {
  await assertUsable(page, { blocked: BLOCKED, loggedOut: LOGGED_OUT, name: "Muse" });
  const hasAuthPane = await hasVisibleSelector(page, SEL.loggedOutDom);
  if (hasAuthPane) {
    const hasInput = await hasVisibleSelector(page, SEL.input);
    if (!hasInput) throw new Error("chưa đăng nhập Muse (cookie hết hạn)");
  }
}

async function isMuseBusy(page: Page): Promise<boolean> {
  return hasVisibleSelector(page, SEL.stop);
}

async function snapshotMediaUrls(page: Page): Promise<string[]> {
  const res = await page.evaluate(() => {
    const urls = new Set<string>();
    for (const img of document.querySelectorAll("img")) {
      const u = img.currentSrc || img.src || "";
      if (u) urls.add(u);
    }
    for (const vid of document.querySelectorAll("video")) {
      const u = vid.currentSrc || vid.src || (vid.querySelector("source") as HTMLSourceElement | null)?.src || "";
      if (u) urls.add(u);
    }
    // Thẻ video cũ chưa mở thì không có URL: nhớ bằng mã tin nhắn.
    for (const card of document.querySelectorAll("[data-hatch-video-wrapper]")) {
      const id = card.closest("[data-message-id]")?.getAttribute("data-message-id");
      if (id) urls.add(id);
    }
    return [...urls];
  }).catch(() => []);
  return Array.isArray(res) ? res.filter((u): u is string => typeof u === "string" && !!u) : [];
}

async function countReplyRoots(page: Page): Promise<number> {
  const res = await page.evaluate((sel) => {
    const isUser = (el: Element) => {
      const tid = (el.getAttribute("data-testid") || "").toLowerCase();
      const role = (el.getAttribute("data-message-author-role") || "").toLowerCase();
      return role === "user" || /(?:^|[-_])(user|human|outgoing|self)(?:[-_]|$)/.test(tid) || !!el.closest("form, [contenteditable='true']");
    };
    for (const s of sel.split(",").map((x) => x.trim()).filter(Boolean)) {
      const list = [...document.querySelectorAll(s)].filter((el) => !isUser(el));
      if (list.length > 0) return list.length;
    }
    return 0;
  }, SEL.reply).catch(() => 0);
  return typeof res === "number" && Number.isFinite(res) ? res : 0;
}

/** Tin cũ hiện sau ô nhập khoảng 1 giây: chờ đủ để không tính nhầm là trả lời hay video mới. Thread trống thì thôi. */
async function waitHistory(page: Page): Promise<void> {
  const end = Date.now() + HISTORY_TIMEOUT_MS;
  while (Date.now() < end) {
    if (await countReplyRoots(page) > 0) {
      await page.waitForTimeout(HISTORY_SETTLE_MS); // thẻ video hiện sau tin chữ
      return;
    }
    await page.waitForTimeout(250);
  }
}

async function readLastMuseReply(page: Page, state?: MuseTurnState): Promise<string> {
  const minRootCount = state?.minRootCount ?? 0;
  const raw = await extractReplyMarkdown(page, {
    rootSelector: SEL.reply,
    minRootCount,
    contentSelector: ".markdown, .prose, [data-testid*='text' i], [data-testid*='content' i]",
    stripSelector: SEL.strip,
  });
  const text = raw?.fullText?.trim() || "";
  let formatted = text;
  if (raw?.codeBlocks?.length) {
    const fenced = raw.codeBlocks
      .map((b) => {
        const lang = b.lang || (/^\s*[\[{]/.test(b.code) ? "json" : "");
        return `\`\`\`${lang}\n${b.code}\n\`\`\``;
      })
      .join("\n\n");
    formatted = text ? `${text}\n\n${fenced}` : fenced;
  }
  return filterMuseReplyText(formatted, state?.sentPrompt || "");
}

async function fillMuseInput(page: Page, prompt: string): Promise<void> {
  const inputLoc = page.locator(SEL.input).first();
  if (typeof inputLoc.click === "function") await inputLoc.click({ timeout: 5000 }).catch(() => {});
  const isTextarea = typeof inputLoc.evaluate === "function"
    ? await inputLoc.evaluate((el) => el.tagName.toLowerCase() === "textarea").catch(() => true)
    : true;
  if (isTextarea) {
    await inputLoc.fill(prompt);
    return;
  }
  // Meta/Lexical contenteditable: thử fill trước; nếu rỗng hoặc mất nội dung thì dùng insertText để cập nhật state editor.
  await inputLoc.fill(prompt).catch(() => {});
  const filledLen = typeof inputLoc.innerText === "function"
    ? (await inputLoc.innerText().catch(() => "")).trim().length
    : prompt.length;
  if (filledLen >= Math.min(prompt.trim().length, 10)) return;
  if (typeof inputLoc.click === "function") await inputLoc.click({ timeout: 5000 }).catch(() => {});
  await page.keyboard.press(process.platform === "darwin" ? "Meta+A" : "Control+A").catch(() => {});
  await page.keyboard.press("Backspace").catch(() => {});
  if (typeof page.keyboard.insertText === "function") await page.keyboard.insertText(prompt);
}

function attachNetworkMediaTap(page: Page, state: MuseTurnState): void {
  if (typeof page.on !== "function") return;
  const handler = (res: Response) => {
    try {
      const status = typeof res.status === "function" ? res.status() : 0;
      if (status < 200 || status >= 300) return;
      const url = typeof res.url === "function" ? String(res.url() || "") : "";
      if (!/^https?:\/\//i.test(url) || state.excludeUrls.has(url) || /\/(?:videos|images)\/(?:landing|avatars)\//i.test(url)) return;
      const headers = typeof res.headers === "function" ? (res.headers() || {}) : {};
      const ct = String(headers["content-type"] || headers["Content-Type"] || "").split(";")[0].trim().toLowerCase();
      const size = Number(headers["content-length"] || headers["Content-Length"] || 0) || 0;
      const isVideo = ct.startsWith("video/") || /\.(?:mp4|webm|mov)(?:\?|$)/i.test(url) || /\/api\/video-proxy/i.test(url);
      const isImage = ct.startsWith("image/") && size >= 16_384;
      if (isVideo) {
        if (!state.netMedia.some((m) => m.url === url)) {
          state.netMedia.push({ url, kind: "video", contentType: ct || "video/mp4", size });
          wlog("muse", `bắt được URL video từ mạng: ${new URL(url).host} (${ct || "video/mp4"})`);
        }
      } else if (isImage) {
        if (!state.netMedia.some((m) => m.url === url)) {
          state.netMedia.push({ url, kind: "image", contentType: ct, size });
        }
      }
    } catch { /* ignore listener errors */ }
  };
  page.on("response", handler);
  state.detachListener = () => {
    if (typeof (page as unknown as { off?: Page["off"] }).off === "function") {
      page.off("response", handler);
    }
  };
}

async function fetchHttpMedia(page: Page, src: string, kind: MediaKind): Promise<Media | null> {
  if (!/^https?:/.test(src)) return null;
  const wantPrefix = kind === "video" ? "video/" : "image/";
  const ctx = typeof page.context === "function" ? page.context() : null;
  const req = ctx?.request;
  if (!req || typeof req.get !== "function") return null;
  const r = await req.get(src, { headers: { Referer: page.url() } }).catch(() => null);
  if (!r || !r.ok()) return null;
  const ct = (r.headers()["content-type"] || "").split(";")[0].trim().toLowerCase();
  if (!ct || ct.startsWith(wantPrefix) || ct === "application/octet-stream") {
    const buf = await r.body();
    if (buf.length > 512) {
      return { buf, type: ct && ct.startsWith(wantPrefix) ? ct : (kind === "video" ? "video/mp4" : "image/png") };
    }
  }
  return null;
}

async function downloadMuseMedia(page: Page, src: string, kind: MediaKind, state?: MuseTurnState): Promise<Media> {
  // 1. Tải trực tiếp URL http(s) bằng context.request (mang đủ cookie phiên).
  const direct = await fetchHttpMedia(page, src, kind);
  if (direct) return direct;

  // 2. blob:/data: hoặc URL cần ngữ cảnh trang.
  if (src) {
    const d = await page.evaluate(async (u) => {
      try {
        const b = await (await fetch(u)).blob();
        return await new Promise<string>((ok) => {
          const f = new FileReader();
          f.onload = () => ok(f.result as string);
          f.readAsDataURL(b);
        });
      } catch {
        return "";
      }
    }, src).catch(() => "");
    const m = /^data:([^;]+);base64,(.*)$/s.exec(String(d || ""));
    if (m) {
      const buf = Buffer.from(m[2], "base64");
      if (buf.length > 512) return { buf, type: m[1] };
    }
  }

  // 3. Dự phòng cho video MSE/HLS (blob: không fetch được): tải từ URL video thật bắt được qua network response.
  const netCandidates = [...(state?.netMedia || [])]
    .filter((m) => m.kind === kind)
    .reverse();
  for (const cand of netCandidates) {
    const got = await fetchHttpMedia(page, cand.url, kind);
    if (got) return got;
  }

  // 4. Với ảnh: trích pixel trực tiếp qua <canvas>.
  if (kind === "image") {
    const canvasDataUrl = await extractImageViaCanvas(page, src, SEL.reply);
    const cm = /^data:([^;]+);base64,(.*)$/s.exec(canvasDataUrl);
    if (cm) {
      const buf = Buffer.from(cm[2], "base64");
      if (buf.length > 512) return { buf, type: cm[1] };
    }
  }

  // 5. Với video: thử bấm nút Tải xuống của trang AI nếu có.
  if (kind === "video" && typeof page.locator === "function" && typeof page.waitForEvent === "function") {
    const dlBtn = page.locator([
      "a[download]",
      'button[aria-label*="Download" i]',
      'button[aria-label*="Tải xuống" i]',
      '[data-testid*="download" i]',
    ].join(", ")).last();
    if (typeof dlBtn.isVisible === "function" && await dlBtn.isVisible().catch(() => false)) {
      const waitDl = page.waitForEvent("download", { timeout: 20_000 }).catch(() => null);
      await dlBtn.click({ timeout: 5000 }).catch(() => {});
      const dl = await waitDl;
      const dlPath = dl ? await dl.path().catch(() => null) : null;
      if (dlPath && fs.existsSync(dlPath)) {
        const buf = fs.readFileSync(dlPath);
        if (buf.length > 512) {
          const name = (dl?.suggestedFilename() || "").toLowerCase();
          const type = name.endsWith(".webm") ? "video/webm" : name.endsWith(".mov") ? "video/quicktime" : "video/mp4";
          return { buf, type };
        }
      }
    }
  }

  throw new Error(`không tải được ${kind === "video" ? "video" : "ảnh"} từ Muse`);
}

/**
 * Chờ ảnh/video MỚI xuất hiện trên toàn trang Muse (bỏ qua media có sẵn trước khi gửi và ảnh vừa đính kèm),
 * hỗ trợ fallback sang URL video bắt từ mạng khi thẻ `<video>` dùng `blob:` MSE.
 * URL mạng không tự được coi là kết quả: phải có thẻ tương ứng trên trang.
 */
export async function waitMuseMedia(
  page: Page,
  kind: MediaKind,
  opts: {
    stableMs?: number;
    pollMs?: number;
    timeoutMs?: number;
    textOnlyGraceMs?: number;
    skipUsableCheck?: boolean;
  } = {},
): Promise<Media> {
  const state = turnState.get(page);
  const stableMs = opts.stableMs ?? 1_500;
  const pollMs = opts.pollMs ?? 1_000;
  const timeoutMs = opts.timeoutMs ?? (kind === "video" ? 10 : 3) * 60_000;
  const textOnlyGraceMs = opts.textOnlyGraceMs ?? 10_000;
  const end = Date.now() + timeoutMs;

  let stableSrc = "";
  let stableSince = 0;
  let textOnly = "";
  let textOnlySince = 0;
  const openedCards = new Set<string>();

  try {
    while (Date.now() < end) {
      if (!opts.skipUsableCheck) await checkMuseUsable(page);
      const busy = opts.skipUsableCheck ? false : await isMuseBusy(page).catch(() => false);
      const seenList = [...(state?.excludeUrls || [])];

      const domSrc = busy
        ? ""
        : await page.evaluate(([tag, seen]) => {
            const excluded = new Set(seen || []);
            const isIgnored = (u: string) => !u || excluded.has(u) || /\/(?:videos|images)\/(?:landing|avatars)\//i.test(u);
            const isInsideComposer = (el: Element) =>
              !!el.closest("form, [contenteditable='true'], [data-testid*='composer' i], [data-testid*='user' i], [data-message-author-role='user'], [data-message-role='user']");
            const walk = (node: ParentNode, q: string): Element[] => {
              const found: Element[] = [...node.querySelectorAll(q)];
              for (const el of node.querySelectorAll("*")) {
                if (el.shadowRoot) found.push(...walk(el.shadowRoot, q));
              }
              return found;
            };
            // Linh vật Muse phát qua blob: nên lọc URL không đủ; thẻ của nó mang dấu riêng.
            const isMascot = (el: Element) => !!el.closest("[data-hatch-media-owner], [data-hatch-avatar-layer]");
            const nodes = walk(document, tag).filter((el) => !isInsideComposer(el) && !isMascot(el));
            if (tag === "video") {
              // Video trong chat chỉ là ảnh bìa; bấm mở thì URL mới hiện ở khung xem (thẻ trong chat có lúc không cập nhật).
              const asked = [...document.querySelectorAll("[data-message-role='user']")].at(-1);
              const idOf = (el: Element) => el.closest("[data-message-id]")?.getAttribute("data-message-id") || "";
              const card = [...document.querySelectorAll("[data-message-role='assistant'] [data-hatch-video-wrapper]")]
                // 4 = DOCUMENT_POSITION_FOLLOWING: phải nằm sau tin vừa gửi, kể cả khi lịch sử cũ tải muộn.
                .filter((c) => idOf(c) && !excluded.has(idOf(c)) && (!asked || !!(asked.compareDocumentPosition(c) & 4)))
                .at(-1);
              if (card) {
                return card.getAttribute("data-hatch-video-src")
                  || document.querySelector("[data-hatch-media-lightbox] [data-hatch-video-src]")?.getAttribute("data-hatch-video-src")
                  || `card:${idOf(card)}`;
              }
              for (let i = nodes.length - 1; i >= 0; i--) {
                const vid = nodes[i] as HTMLVideoElement;
                const u = vid.currentSrc || vid.src || (vid.querySelector("source") as HTMLSourceElement | null)?.src || "";
                if (u && !isIgnored(u)) return u;
              }
              return "";
            }
            let best = "";
            let bestArea = 0;
            for (const node of nodes) {
              const img = node as HTMLImageElement;
              const u = img.currentSrc || img.src || "";
              if (!u || isIgnored(u)) continue;
              if (!img.complete || img.naturalWidth < 256 || img.naturalHeight < 256) continue;
              const area = img.naturalWidth * img.naturalHeight;
              if (area >= bestArea) {
                bestArea = area;
                best = u;
              }
            }
            return best;
          }, [kind === "video" ? "video" : "img", seenList] as const).catch(() => "");

      const found = typeof domSrc === "string" ? domSrc : "";
      const cardId = found.startsWith("card:") ? found.slice(5) : "";
      if (cardId && !openedCards.has(cardId)) {
        const card = page.locator(`[data-message-id="${cardId}"] [data-hatch-video-wrapper]`).first();
        if (await card.click({ timeout: 5000 }).then(() => true, () => false)) openedCards.add(cardId);
      }
      const candidate = cardId ? "" : found;

      if (candidate) {
        textOnly = "";
        textOnlySince = 0;
        if (candidate !== stableSrc) {
          stableSrc = candidate;
          stableSince = Date.now();
        } else if (Date.now() - stableSince >= stableMs) {
          return await downloadMuseMedia(page, candidate, kind, state);
        }
      } else {
        stableSrc = "";
        stableSince = 0;
        if (!cardId && !busy && !opts.skipUsableCheck) {
          const text = (await readLastMuseReply(page, state).catch(() => "")).trim();
          if (text && !isTransientStatusText(text)) {
            if (text !== textOnly) {
              textOnly = text;
              textOnlySince = Date.now();
            } else if (Date.now() - textOnlySince >= textOnlyGraceMs && (kind === "image" || VIDEO_REFUSAL.test(text))) {
              const snippet = text.replace(/\s+/g, " ").slice(0, 180);
              throw new Error(`Muse không tạo ${kind === "video" ? "video" : "ảnh"} mà trả lời bằng chữ: "${snippet}"`);
            }
          } else {
            textOnly = "";
            textOnlySince = 0;
          }
        }
      }

      await page.waitForTimeout(pollMs);
    }
    const last = opts.skipUsableCheck ? "" : (await readLastMuseReply(page, state).catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 180);
    throw new Error(`Muse không tạo được ${kind === "video" ? "video" : "ảnh"} kịp (có thể cần gói trả phí hoặc đã hết lượt)${last ? `. Muse trả lời: "${last}"` : ""}`);
  } finally {
    state?.detachListener?.();
    if (state) state.detachListener = undefined;
  }
}

export const muse: WebChatDriver = {
  url: "https://muse.ai/",
  async newChat(page) {
    await page.goto(this.url, { waitUntil: "domcontentloaded" });
    // Chờ nhanh ô nhập hoặc màn hình đăng nhập để báo hết phiên ngay (không đợi đủ 30s).
    await Promise.race([
      page.locator(SEL.input).first().waitFor({ state: "visible", timeout: 15_000 }),
      page.locator(SEL.loggedOutDom).first().waitFor({ state: "visible", timeout: 15_000 }),
    ]).catch(() => {});
    await checkMuseUsable(page);
    await page.locator(SEL.input).first().waitFor({ state: "visible", timeout: 30_000 });

    // Nếu Muse mở sẵn thread cũ (/thread/main) có nút tạo cuộc trò chuyện mới, bấm để có ngữ cảnh sạch.
    await waitHistory(page);
    const existingReplies = await countReplyRoots(page);
    if (existingReplies > 0) {
      const newBtn = page.locator(SEL.newThread).first();
      if (typeof newBtn.isVisible === "function" && await newBtn.isVisible().catch(() => false)) {
        wlog("muse", `đang có ${existingReplies} tin cũ → mở thread mới`);
        await newBtn.click({ timeout: 5000 }).catch(() => {});
        await page.waitForTimeout(600);
        await page.locator(SEL.input).first().waitFor({ state: "visible", timeout: 15_000 }).catch(() => {});
      }
    }
    turnState.get(page)?.detachListener?.();
    turnState.delete(page);
  },

  async send(page, prompt, opts) {
    turnState.get(page)?.detachListener?.();
    const beforeCount = await countReplyRoots(page);
    const beforeMedia = new Set(await snapshotMediaUrls(page));
    wlog("muse", `send: prompt ${prompt.length} ký tự, ${opts?.files?.length ?? 0} tệp, url=${page.url()}`);

    try {
      await dismissOverlays(page, "muse");
      if (opts?.files?.length) {
        const attached = await attachFiles(page, opts.files, { input: SEL.input, send: SEL.send });
        if (!attached && opts.beforeSubmit) throw new Error("không đính kèm được ảnh vào Muse nên chưa gửi");
        // Ghi nhận thêm URL ảnh preview của tệp vừa đính kèm để waitMuseMedia không tải nhầm chính ảnh mẫu/storyboard.
        for (const u of await snapshotMediaUrls(page)) beforeMedia.add(u);
      }
      await dismissOverlays(page, "muse");
      await fillMuseInput(page, prompt);
    } catch (err) {
      // Muse có thể đá phiên sau khi ô nhập đã hiện: báo hết phiên thay vì lỗi ô nhập/đính kèm.
      await checkMuseUsable(page);
      throw err;
    }

    const state: MuseTurnState = {
      minRootCount: beforeCount,
      excludeUrls: beforeMedia,
      sentPrompt: prompt,
      netMedia: [],
    };
    attachNetworkMediaTap(page, state);
    turnState.set(page, state);

    const inputLoc = page.locator(SEL.input).first();
    const hasRichLocator = typeof inputLoc.evaluate === "function" && typeof inputLoc.isVisible === "function";

    // Chỉ ô nhập trống mới là đã gửi: tin cũ tải trễ và vòng quay tải ảnh cũng làm trang "có trả lời" hay "đang bận".
    const isSubmitted = async (): Promise<boolean> => {
      if (!hasRichLocator) return true;
      const remaining = await inputLoc.evaluate((el) => {
        if (el.tagName.toLowerCase() === "textarea") return ((el as HTMLTextAreaElement).value || "").trim();
        return (el.textContent || "").trim();
      }).catch(() => "");
      return remaining.length === 0;
    };

    const waitSubmitted = async (ms = 3500): Promise<boolean> => {
      const deadline = Date.now() + ms;
      while (Date.now() < deadline) {
        if (await isSubmitted()) return true;
        await page.waitForTimeout(250);
      }
      return isSubmitted();
    };

    const triggerSend = async (): Promise<void> => {
      const sendBtn = page.locator(SEL.send).first();
      const visible = typeof sendBtn.isVisible === "function"
        ? await sendBtn.isVisible().catch(() => false)
        : false;
      if (visible && typeof sendBtn.click === "function") {
        const enableDeadline = Date.now() + 3000;
        let disabled = true;
        while (Date.now() < enableDeadline) {
          disabled = typeof sendBtn.evaluate === "function"
            ? await sendBtn.evaluate((el) => !!(el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true").catch(() => false)
            : false;
          if (!disabled) break;
          await page.waitForTimeout(250);
        }
        wlog("muse", `nút gửi: visible=${visible} disabled=${disabled}`);
        if (!disabled) {
          const clicked = await sendBtn.click({ timeout: 6000 }).then(() => true, () => false);
          // Đường video (`beforeSubmit`) không được gửi đôi: cú bấm báo lỗi vẫn có thể đã tới trang.
          if (clicked || opts?.beforeSubmit) return;
          await dismissOverlays(page, "muse");
          if (await sendBtn.click({ force: true, timeout: 3000 }).then(() => true, () => false)) return;
        }
      }
      wlog("muse", "dự phòng: gửi bằng Enter");
      if (typeof inputLoc.focus === "function") await inputLoc.focus().catch(() => {});
      await page.keyboard.press("Enter");
    };

    await opts?.beforeSubmit?.();
    await triggerSend();
    // Video tốn lượt: không bấm lại, chỉ chờ lâu hơn rồi để người dùng đối chiếu.
    if (await waitSubmitted(opts?.beforeSubmit ? 15_000 : 3500)) return;

    if (!opts?.beforeSubmit) {
      wlog("muse", "chưa thấy phản hồi sau khi gửi → kiểm tra overlay và thử gửi lại");
      await dismissOverlays(page, "muse");
      await triggerSend();
      if (await waitSubmitted(4000)) return;
    }

    const shot = path.join(os.tmpdir(), `muse-send-fail-${Date.now()}.png`);
    if (typeof page.screenshot === "function") await page.screenshot({ path: shot }).catch(() => {});
    throw new Error(`Không gửi được yêu cầu lên Muse (có thể bị hộp thoại hoặc phiên đăng nhập chặn; ảnh: ${shot})`);
  },

  async readReply(page, opts) {
    const state = turnState.get(page);
    try {
      const text = await stableText(page, () => readLastMuseReply(page, state), {
        isBusy: () => isMuseBusy(page),
        isTransient: isTransientStatusText,
        settleMs: 2500,
        timeoutMs: opts?.timeoutMs,
      });
      await checkMuseUsable(page);
      wlog("muse", `readReply xong: ${text.length} ký tự`);
      return text;
    } finally {
      state?.detachListener?.();
      if (state) state.detachListener = undefined;
    }
  },

  readMedia: (page, kind) => waitMuseMedia(page, kind),
};
