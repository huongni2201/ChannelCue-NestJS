import type { Page } from "playwright-core";
import { RateLimitError } from "./types.js";

/** Chờ tới khi văn bản phản hồi không đổi `settleMs` và trang không còn "đang trả lời". */
export async function stableText(
  page: Page,
  read: () => Promise<string>,
  { isBusy, settleMs = 2500, timeoutMs = 120_000 }: { isBusy?: () => Promise<boolean>; settleMs?: number; timeoutMs?: number } = {},
): Promise<string> {
  const end = Date.now() + timeoutMs;
  let last = "";
  let since = Date.now();
  while (Date.now() < end) {
    const busy = isBusy ? await isBusy().catch(() => false) : false;
    const cur = (await read().catch(() => "")).trim();
    if (cur !== last || busy) { last = cur; since = Date.now(); }
    else if (cur && Date.now() - since >= settleMs) return cur;
    await page.waitForTimeout(500);
  }
  throw new Error("AI không trả lời kịp (quá 2 phút)");
}

/** Banner/hộp thoại báo lỗi của trang; KHÔNG đọc thân trang vì ở đó có chính bài đăng và phản hồi của AI. */
const NOTICES = '[role="alert"], [role="dialog"], [data-testid*="error" i], [data-testid*="rate" i]';

/** Ném RateLimitError nếu tiêu đề hoặc banner báo giới hạn/chặn, Error nếu chưa đăng nhập. */
export async function assertUsable(page: Page, { blocked, loggedOut, name }: { blocked: RegExp; loggedOut: RegExp; name: string }): Promise<void> {
  if (loggedOut.test(page.url())) throw new Error(`chưa đăng nhập ${name} (cookie hết hạn)`);
  const notices = await page.locator(NOTICES).allInnerTexts().catch(() => [] as string[]);
  if (blocked.test([await page.title().catch(() => ""), ...notices].join(" | "))) throw new RateLimitError(`${name} đang chặn hoặc giới hạn tốc độ`);
}
