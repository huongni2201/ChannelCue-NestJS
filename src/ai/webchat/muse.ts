import { assertUsable, stableText } from "./common.js";
import type { WebChatDriver } from "./types.js";

// TODO(verify-selector): Muse (Meta AI) chưa có tài khoản thật để đối chiếu — toàn bộ selector và URL là đoán, sửa tại đây.
const SEL = {
  input: "textarea, [contenteditable='true'][role='textbox']",
  reply: "[data-testid*='message' i], [role='article']",
};
const BLOCKED = /too many requests|try again later|unusual activity|đạt giới hạn/i;
const LOGGED_OUT = /\/(login|accounts)/;

export const muse: WebChatDriver = {
  url: "https://www.meta.ai/",
  async newChat(page) {
    await page.goto(this.url, { waitUntil: "domcontentloaded" });
    await assertUsable(page, { blocked: BLOCKED, loggedOut: LOGGED_OUT, name: "Muse" });
    await page.locator(SEL.input).first().waitFor({ state: "visible", timeout: 30_000 });
  },
  async send(page, prompt) {
    await page.locator(SEL.input).first().fill(prompt);
    await page.keyboard.press("Enter");
  },
  async readReply(page) {
    const text = await stableText(page, () => page.locator(SEL.reply).last().innerText());
    await assertUsable(page, { blocked: BLOCKED, loggedOut: LOGGED_OUT, name: "Muse" });
    return text;
  },
};
