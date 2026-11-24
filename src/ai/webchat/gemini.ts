import { assertUsable, stableText } from "./common.js";
import type { WebChatDriver } from "./types.js";

// TODO(verify-selector): selector chưa kiểm chứng với tài khoản thật — sửa tại đây nếu Gemini đổi giao diện.
const SEL = {
  input: "rich-textarea .ql-editor, rich-textarea [contenteditable='true']",
  stop: 'button[aria-label*="Stop" i], button[aria-label*="Dừng" i]',
  reply: "model-response message-content",
};
const BLOCKED = /too many requests|reached your limit|unusual traffic|đạt giới hạn/i;
const LOGGED_OUT = /accounts\.google\.com/;

export const gemini: WebChatDriver = {
  url: "https://gemini.google.com/app",
  async newChat(page) {
    await page.goto(this.url, { waitUntil: "domcontentloaded" });
    await assertUsable(page, { blocked: BLOCKED, loggedOut: LOGGED_OUT, name: "Gemini" });
    await page.locator(SEL.input).first().waitFor({ state: "visible", timeout: 30_000 });
  },
  async send(page, prompt) {
    await page.locator(SEL.input).first().fill(prompt);
    await page.keyboard.press("Enter");
  },
  async readReply(page) {
    const text = await stableText(page, () => page.locator(SEL.reply).last().innerText(), { isBusy: () => page.locator(SEL.stop).first().isVisible() });
    await assertUsable(page, { blocked: BLOCKED, loggedOut: LOGGED_OUT, name: "Gemini" });
    return text;
  },
};
