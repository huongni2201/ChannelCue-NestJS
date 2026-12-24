import type { Page } from "playwright-core";
import {
  assertUsable,
  attachFiles,
  extractReplyMarkdown,
  hasVisibleSelector,
  isTransientStatusText,
  stableText,
  waitMedia,
} from "./common.js";
import type { WebChatDriver } from "./types.js";

// Selector cho giao diện ChatGPT Web (hỗ trợ cả tiếng Anh và tiếng Việt).
const SEL = {
  input: "#prompt-textarea",
  send: '[data-testid="send-button"]',
  stop: [
    '[data-testid="stop-button"]',
    'button[aria-label*="Stop" i]',
    'button[aria-label*="Dừng" i]',
    'button[aria-label*="Ngừng" i]',
  ].join(", "),
  reply: '[data-message-author-role="assistant"]',
  strip: "style, script, pre, button, svg, [data-testid*='thought' i], [data-testid*='search' i]",
};
const BLOCKED = /just a moment|verify you are human|too many requests|reached (our|the) limit|đạt giới hạn/i;
const prevReplyCount = new WeakMap<Page, number>();

async function readLastChatGptReply(page: Page, minRootCount: number): Promise<string> {
  const raw = await extractReplyMarkdown(page, {
    rootSelector: SEL.reply,
    minRootCount,
    contentSelector: ".markdown, .prose",
    stripSelector: SEL.strip,
  });
  const text = raw.fullText.trim();
  if (!raw.codeBlocks.length) return text;
  const fenced = raw.codeBlocks
    .map((b) => {
      const lang = b.lang || (/^\s*[\[{]/.test(b.code) ? "json" : "");
      return `\`\`\`${lang}\n${b.code}\n\`\`\``;
    })
    .join("\n\n");
  return text ? `${text}\n\n${fenced}` : fenced;
}

export const chatgpt: WebChatDriver = {
  url: "https://chatgpt.com/",
  async newChat(page) {
    await page.goto(this.url, { waitUntil: "domcontentloaded" });
    await assertUsable(page, { blocked: BLOCKED, loggedOut: /\/auth\/login/, name: "ChatGPT" });
    await page.locator(SEL.input).waitFor({ state: "visible", timeout: 30_000 });
    prevReplyCount.set(page, 0);
  },
  async send(page, prompt, opts) {
    prevReplyCount.set(page, await page.locator(SEL.reply).count().catch(() => 0));
    if (opts?.files?.length) {
      const attached = await attachFiles(page, opts.files, { input: SEL.input, send: SEL.send });
      if (!attached && opts.beforeSubmit) throw new Error("Không đính kèm được ảnh nên chưa gửi");
    }
    await page.locator(SEL.input).fill(prompt);
    const send = page.locator(SEL.send);
    const visible = await send.isVisible().catch(() => false);
    await opts?.beforeSubmit?.();
    if (visible) await send.click();
    else await page.keyboard.press("Enter");
  },
  async readReply(page, opts) {
    const minCount = prevReplyCount.get(page) ?? 0;
    const text = await stableText(page, () => readLastChatGptReply(page, minCount), {
      isBusy: () => hasVisibleSelector(page, SEL.stop),
      isTransient: isTransientStatusText,
      settleMs: 2500,
      timeoutMs: opts?.timeoutMs,
    });
    await assertUsable(page, { blocked: BLOCKED, loggedOut: /\/auth\/login/, name: "ChatGPT" });
    return text;
  },
  readMedia: (page, kind) => waitMedia(page, kind, {
    reply: SEL.reply,
    isBusy: () => hasVisibleSelector(page, SEL.stop),
    checkUsable: () => assertUsable(page, { blocked: BLOCKED, loggedOut: /\/auth\/login/, name: "ChatGPT" }),
  }),
};
