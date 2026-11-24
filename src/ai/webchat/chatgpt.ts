import { assertUsable, stableText } from "./common.js";
import type { WebChatDriver } from "./types.js";

// TODO(verify-selector): selector chưa kiểm chứng với tài khoản thật — sửa tại đây nếu ChatGPT đổi giao diện.
const SEL = {
  input: "#prompt-textarea",
  send: '[data-testid="send-button"]',
  stop: '[data-testid="stop-button"]',
  reply: '[data-message-author-role="assistant"]',
};
const BLOCKED = /just a moment|verify you are human|too many requests|reached (our|the) limit|đạt giới hạn/i;

export const chatgpt: WebChatDriver = {
  url: "https://chatgpt.com/",
  async newChat(page) {
    await page.goto(this.url, { waitUntil: "domcontentloaded" });
    await assertUsable(page, { blocked: BLOCKED, loggedOut: /\/auth\/login/, name: "ChatGPT" });
    await page.locator(SEL.input).waitFor({ state: "visible", timeout: 30_000 });
  },
  async send(page, prompt) {
    await page.locator(SEL.input).fill(prompt);
    const send = page.locator(SEL.send);
    if (await send.isVisible().catch(() => false)) await send.click();
    else await page.keyboard.press("Enter");
  },
  async readReply(page) {
    const text = await stableText(page, () => page.locator(SEL.reply).last().innerText(), { isBusy: () => page.locator(SEL.stop).isVisible() });
    await assertUsable(page, { blocked: BLOCKED, loggedOut: /\/auth\/login/, name: "ChatGPT" });
    return text;
  },
};
