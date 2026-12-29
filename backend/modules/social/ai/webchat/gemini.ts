import os from "node:os";
import path from "node:path";
import type { Page } from "playwright-core";
import {
  assertUsable,
  attachFiles,
  dismissOverlays,
  extractReplyMarkdown,
  hasVisibleSelector,
  isTransientStatusText,
  stableText,
  waitMedia,
  wlog,
} from "./common.js";
import type { WebChatDriver } from "./types.js";

// Selector cho giao diện Gemini Web (hỗ trợ cả tiếng Anh, tiếng Việt và thẻ code-block JSON mới).
const SEL = {
  input: "rich-textarea .ql-editor, rich-textarea [contenteditable='true']",
  send: 'button[aria-label*="Send" i], button[aria-label*="Gửi" i], button.send-button',
  stop: [
    'button[aria-label*="Stop" i]',
    'button[aria-label*="Dừng" i]',
    'button[aria-label*="Ngừng" i]',
    'button[aria-label*="Cancel" i]',
    'button[aria-label*="Hủy" i]',
    'button[aria-label*="Huỷ" i]',
    'button.stop',
    'button.send-button.stop',
    '[data-test-id="stop-button"]',
    'mat-icon[fonticon="stop"]',
    'mat-icon[data-mat-icon-name="stop"]',
    '.blue-circle.stop-icon',
    '.stop-icon',
    'bard-avatar[data-is-streaming="true"]',
    '.avatar_spinner_animation',
  ].join(", "),
  busyInsideResponse: [
    '[aria-busy="true"]',
    'mat-progress-bar',
    'mat-progress-spinner',
    'mat-spinner',
    '.loading-content-spinner-container',
    '.avatar_spinner_animation',
    'bard-avatar[data-is-streaming="true"]',
    '.response-streaming',
    '.tool-use-loading',
  ].join(", "),
  footer: [
    'message-actions',
    'response-footer',
    '.response-footer',
    'copy-button',
    'button[data-test-id="copy-button"]',
    'button[aria-label*="Good response" i]',
    'button[aria-label*="Phản hồi tốt" i]',
  ].join(", "),
  strip: [
    'style',
    'script',
    'code-block',
    'pre',
    'button',
    'mat-icon',
    'model-thoughts',
    'thought-chunk',
    '.thoughts-container',
    '.thoughts-header',
    '.thinking-indicator',
    '.tool-use-status',
    '.loading-content-spinner-container',
    'mat-progress-bar',
    'mat-progress-spinner',
    'mat-spinner',
    'sources-carousel',
    'sources-carousel-inline',
    'source-footnote',
    '.code-block-decoration',
    '.code-block-footer',
    'message-actions',
    'response-footer',
    '.response-footer',
    'tts-control',
  ].join(", "),
  reply: "model-response, message-content, .response-container",
  // Nút đăng nhập của hai bản giao diện Gemini đang chạy.
  loggedOutDom: '.mavatar-sign-in-button, a[data-test-id="sign-in-button"], a[href*="gemini.google.com/signin"]',
};
const BLOCKED = /too many requests|reached your limit|unusual traffic|đạt giới hạn/i;
const LOGGED_OUT = /accounts\.google\.com/;

const DISCLAIMER_RE = /^(?:sử dụng mã một cách thận trọng\.?|use code with caution\.?|tìm hiểu thêm\.?|learn more\.?|sao chép(?: mã)?|copy(?: code)?|tải xuống|download|json)$/i;

/** Lưu số lượng `model-response` trước khi gửi để `readReply` luôn chờ câu trả lời mới thay vì đọc nhầm lượt cũ. */
const prevResponseCount = new WeakMap<Page, number>();

/** Đăng xuất thì Gemini giữ nguyên URL và cho chat kiểu khách, nên phải nhìn cả nút đăng nhập. */
async function checkGeminiUsable(page: Page): Promise<void> {
  await assertUsable(page, { blocked: BLOCKED, loggedOut: LOGGED_OUT, name: "Gemini" });
  if (await hasVisibleSelector(page, SEL.loggedOutDom)) throw new Error("chưa đăng nhập Gemini (cookie hết hạn)");
}

/** Chuẩn hoá văn bản đọc từ thẻ code-block JSON của Gemini Web (kể cả khi chỉ có `JSON\n{...}`). */
export function formatGeminiReply(raw: { fullText: string; codeBlocks: { lang: string; code: string }[] }): string {
  const blocks = (raw.codeBlocks || [])
    .map((b) => ({ lang: (b.lang || "").trim().toLowerCase(), code: (b.code || "").replace(/\u00a0/g, " ").trim() }))
    .filter((b) => b.code.length > 0);

  const cleanedOutside = (raw.fullText || "")
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .filter((line) => !DISCLAIMER_RE.test(line.trim()))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!blocks.length) return cleanedOutside;

  if (blocks.length === 1) {
    const b = blocks[0];
    const lang = b.lang || (/^\s*[\[{]/.test(b.code) ? "json" : "");
    if (!cleanedOutside) return lang ? `\`\`\`${lang}\n${b.code}\n\`\`\`` : b.code;
    return `${cleanedOutside}\n\n\`\`\`${lang}\n${b.code}\n\`\`\``;
  }

  const fenced = blocks.map((b) => {
    const lang = b.lang || (/^\s*[\[{]/.test(b.code) ? "json" : "");
    return `\`\`\`${lang}\n${b.code}\n\`\`\``;
  }).join("\n\n");
  return cleanedOutside ? `${cleanedOutside}\n\n${fenced}` : fenced;
}

/** Kiểm tra phản hồi có vẻ đang stream dở một khối JSON chưa đóng đủ ngoặc hay không. */
export function looksLikeIncompleteJson(text: string): boolean {
  const trimmed = text.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)(?:```|$)/i.exec(trimmed);
  const candidate = (fenced ? fenced[1] : trimmed).trim();
  if (!candidate.startsWith("{") && !candidate.startsWith("[")) return false;
  try {
    JSON.parse(candidate);
    return false;
  } catch {
    return true;
  }
}

async function isGeminiBusy(page: Page): Promise<boolean> {
  if (await hasVisibleSelector(page, SEL.stop)) return true;
  return hasVisibleSelector(page, SEL.busyInsideResponse, "model-response");
}

/** Đọc nội dung câu trả lời cuối trên Gemini Web: giữ cấu trúc Markdown, bỏ khung trạng thái/tư duy và tách riêng `<code-block>`. */
async function readLastResponse(page: Page, minRootCount = 0): Promise<string> {
  const raw = await extractReplyMarkdown(page, {
    rootSelector: "model-response",
    fallbackRootSelector: "message-content, .response-container, [data-response-id]",
    minRootCount,
    contentSelector: "message-content .markdown, message-content, .model-response-text, .markdown",
    requireContentWhenMatchedRoot: true,
    stripSelector: SEL.strip,
  });
  return formatGeminiReply(raw);
}

/** Dự phòng cho trường hợp Gemini Web virtualize nội dung code-block: bấm nút Sao chép của thẻ JSON và bắt chuỗi ghi vào clipboard. */
async function tryCopyJsonBlock(page: Page): Promise<string> {
  try {
    await page.evaluate(() => {
      const w = window as unknown as { __ccCopied?: string; __ccOrigWrite?: typeof navigator.clipboard.writeText };
      w.__ccCopied = "";
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function" && !w.__ccOrigWrite) {
        w.__ccOrigWrite = navigator.clipboard.writeText.bind(navigator.clipboard);
        navigator.clipboard.writeText = async (text: string) => {
          w.__ccCopied = String(text || "");
          return Promise.resolve();
        };
      }
    });

    const copyBtn = page.locator([
      'model-response:last-of-type code-block button[aria-label*="Copy" i]',
      'model-response:last-of-type code-block button[aria-label*="Sao chép" i]',
      'model-response:last-of-type code-block button.copy-button',
      'model-response:last-of-type code-block .code-block-decoration button:last-of-type',
      'model-response:last-of-type button[aria-label*="Copy code" i]',
      'model-response:last-of-type button[aria-label*="Sao chép mã" i]',
    ].join(", ")).last();

    if (await copyBtn.isVisible().catch(() => false)) {
      await copyBtn.click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(300);
    }

    const copied = await page.evaluate(() => {
      const w = window as unknown as { __ccCopied?: string; __ccOrigWrite?: typeof navigator.clipboard.writeText };
      const out = w.__ccCopied || "";
      if (w.__ccOrigWrite && navigator.clipboard) {
        navigator.clipboard.writeText = w.__ccOrigWrite;
        delete w.__ccOrigWrite;
      }
      delete w.__ccCopied;
      return out;
    });
    return copied.trim();
  } catch {
    return "";
  }
}

export const gemini: WebChatDriver = {
  url: "https://gemini.google.com/app",
  async newChat(page) {
    await page.goto(this.url, { waitUntil: "domcontentloaded" });
    await checkGeminiUsable(page);
    await page.locator(SEL.input).first().waitFor({ state: "visible", timeout: 30_000 }).catch(async (err) => {
      await checkGeminiUsable(page);
      throw err;
    });
    await checkGeminiUsable(page);
    prevResponseCount.set(page, 0);
  },
  async send(page, prompt, opts) {
    const beforeCount = await page.locator("model-response").count().catch(() => 0);
    prevResponseCount.set(page, beforeCount);
    wlog("gemini", `send: prompt ${prompt.length} ký tự, ${opts?.files?.length ?? 0} tệp, url=${page.url()}`);
    const inputLoc = page.locator(SEL.input).first();
    try {
      await dismissOverlays(page, "gemini");
      if (opts?.files?.length) {
        const attached = await attachFiles(page, opts.files, { input: SEL.input, send: SEL.send });
        if (!attached && opts.beforeSubmit) throw new Error("Không đính kèm được tệp nên chưa gửi");
      }
      await dismissOverlays(page, "gemini");
      await inputLoc.fill(prompt);
    } catch (err) {
      // Phiên có thể rớt sau khi ô nhập đã hiện: báo hết phiên thay vì lỗi ô nhập/đính kèm.
      await checkGeminiUsable(page);
      throw err;
    }

    const isSubmitted = async (): Promise<boolean> => {
      if (await isGeminiBusy(page)) return true;
      const count = await page.locator("model-response").count().catch(() => 0);
      if (count > beforeCount) return true;
      const remaining = (await inputLoc.innerText().catch(() => "")).trim();
      return remaining.length === 0;
    };

    const waitSubmitted = async (ms = 3000): Promise<boolean> => {
      const deadline = Date.now() + ms;
      while (Date.now() < deadline) {
        if (await isSubmitted()) return true;
        await page.waitForTimeout(250);
      }
      return isSubmitted();
    };

    const triggerSend = async (): Promise<void> => {
      const sendBtn = page.locator(SEL.send).first();
      const visible = await sendBtn.isVisible().catch(() => false);
      const disabled = visible && await sendBtn.evaluate((el) => !!(el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true").catch(() => false);
      wlog("gemini", `nút gửi: visible=${visible} disabled=${disabled}`);
      await opts?.beforeSubmit?.();
      if (visible && !disabled) {
        try {
          await sendBtn.click({ timeout: 8000 });
          wlog("gemini", "đã bấm nút gửi");
          return;
        } catch (e) {
          if (opts?.beforeSubmit) throw e;
          const shot = path.join(os.tmpdir(), `gemini-send-fail-${Date.now()}.png`);
          await page.screenshot({ path: shot }).catch(() => {});
          wlog("gemini", `bấm nút gửi lỗi: ${String((e as Error).message).split("\n")[0]} (ảnh: ${shot})`);
          const cleared = await dismissOverlays(page, "gemini");
          if (cleared && await sendBtn.click({ timeout: 4000 }).then(() => true, () => false)) {
            wlog("gemini", "đã bấm nút gửi sau khi đóng overlay");
            return;
          }
          // Bấm ép: bỏ qua kiểm tra bị chắn, sự kiện click vẫn tới nút.
          if (await sendBtn.click({ force: true, timeout: 3000 }).then(() => true, () => false)) {
            wlog("gemini", "đã bấm ép nút gửi");
            return;
          }
        }
      }
      wlog("gemini", "dự phòng: gửi bằng Enter");
      await inputLoc.press("Enter");
    };

    await triggerSend();
    if (await waitSubmitted(opts?.beforeSubmit ? 15_000 : 3500)) return;
    if (opts?.beforeSubmit) throw new Error("Chưa xác nhận được Gemini đã nhận yêu cầu video");

    // Nếu hộp thoại xác nhận bật lên đúng lúc gửi làm nuốt cú click/Enter, xử lý overlay rồi thử gửi lại 1 lần.
    wlog("gemini", "chưa thấy phản hồi sau khi gửi → kiểm tra overlay và thử gửi lại");
    await dismissOverlays(page, "gemini");
    await triggerSend();
    if (await waitSubmitted(4000)) return;

    const shot = path.join(os.tmpdir(), `gemini-send-fail-${Date.now()}.png`);
    await page.screenshot({ path: shot }).catch(() => {});
    throw new Error(`Không gửi được yêu cầu lên Gemini (có thể bị hộp thoại hoặc phiên đăng nhập chặn; ảnh: ${shot})`);
  },
  async readReply(page, opts) {
    const minCount = prevResponseCount.get(page) ?? 0;
    const isBusy = () => isGeminiBusy(page);
    let text = await stableText(page, () => readLastResponse(page, minCount), {
      isBusy,
      isTransient: isTransientStatusText,
      settleMs: 2500,
      settleFor: async (cur) => {
        if (looksLikeIncompleteJson(cur)) return 10_000;
        const doneFooter = await hasVisibleSelector(page, SEL.footer, "model-response");
        return doneFooter ? 2000 : 10_000;
      },
      timeoutMs: opts?.timeoutMs,
    });
    await checkGeminiUsable(page);

    // Nếu thẻ code JSON bị cắt/virtualize trong DOM, thử lấy bản đầy đủ qua nút Sao chép của chính thẻ code-block.
    if (looksLikeIncompleteJson(text) || !text) {
      const copied = await tryCopyJsonBlock(page);
      if (copied && !looksLikeIncompleteJson(copied)) {
        text = /^\s*[\[{]/.test(copied) ? `\`\`\`json\n${copied}\n\`\`\`` : copied;
      }
    }
    wlog("gemini", `readReply xong: ${text.length} ký tự`);
    return text;
  },
  readMedia: (page, kind) => {
    const minCount = prevResponseCount.get(page) ?? 0;
    return waitMedia(page, kind, {
      reply: SEL.reply,
      minRootCount: minCount,
      isBusy: () => isGeminiBusy(page),
      isDone: () => hasVisibleSelector(page, SEL.footer, "model-response"),
      readText: () => readLastResponse(page, minCount),
      checkUsable: () => checkGeminiUsable(page),
    });
  },
};
