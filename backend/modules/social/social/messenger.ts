/**
 * Gửi một tin Messenger bằng hồ sơ trình duyệt của tài khoản.
 * Bắt buộc kiểm người nhận TRƯỚC khi gõ: tin đã gửi không thu hồi được.
 */
import { asError } from "../../../infrastructure/errors.js";
import { openSession, assertLoggedIn, dismissPopups, jitter, type BrowserAccount } from "./browser-session.js";

/** `maybeSent`: đã bấm gửi nhưng chưa xác nhận được, không được gửi lại khi chưa kiểm tay. */
type DmResult = { ok: boolean; sent: boolean; maybeSent?: boolean; error?: string; to?: string };

const fold = (s: string) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Đúng hội thoại cần gửi chưa? Đường dẫn phải chứa id/username; có tên khách thì tiêu đề phải khớp. */
export function verifyRecipient(pathname: string, title: string, expect: string, expectName = ""): { ok: boolean; reason?: string } {
  let have = pathname;
  try { have = decodeURIComponent(pathname); } catch { /* giữ nguyên */ }
  const want = String(expect || "").toLowerCase();
  if (!want || !/^\/messages\/(e2ee\/)?t\/[^/]+/.test(have) || !have.toLowerCase().split("/").includes(want)) {
    return { ok: false, reason: `đang mở "${pathname}" nhưng cần hội thoại "${expect}"` };
  }
  const a = fold(expectName);
  const b = fold(title);
  if (a && b && !b.includes(a) && !a.includes(b)) return { ok: false, reason: `hội thoại đang mở là "${title}", không phải "${expectName}"` };
  return { ok: true };
}

export async function sendDm(account: BrowserAccount, { userId, text, author = "" }: { userId: string; text: string; author?: string }, { headless = true } = {}): Promise<DmResult> {
  const txt = String(text || "").replace(/\s+/g, " ").trim();
  if (!txt) throw new Error("nội dung tin nhắn trống");
  if (!userId) throw new Error("thiếu người nhận nên không mở được hội thoại Messenger");
  const s = await openSession(account, { headless });
  const { page } = s;
  try {
    await page.goto(`https://www.facebook.com/messages/t/${encodeURIComponent(userId)}`, { waitUntil: "domcontentloaded", timeout: 45000 });
    await assertLoggedIn(page);
    const box = page.locator('[role="main"] div[contenteditable="true"][role="textbox"]').first();
    if (!(await box.waitFor({ timeout: 25000 }).then(() => true, () => false))) throw new Error("không thấy ô soạn tin (hội thoại chưa tải xong?)");
    await jitter(1500, 3000);
    await dismissPopups(page);
    const title = await page.evaluate(() => {
      for (const sel of ["h2", "h1", '[role="heading"]']) {
        for (const el of document.querySelectorAll(`[role="main"] ${sel}`)) {
          const t = String(el.textContent || "").replace(/\s+/g, " ").trim();
          if (el.getClientRects().length && t && t.length <= 120) return t;
        }
      }
      return "";
    });
    const who = verifyRecipient(new URL(page.url()).pathname, title, userId, author);
    if (!who.ok) throw new Error(`không gửi vì ${who.reason}`);

    const boxText = () => box.innerText().then((v) => v.replace(/\s+/g, " ").trim());
    await box.click();
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Backspace");
    await page.keyboard.type(txt, { delay: 25 + Math.random() * 40 });
    if (!(await boxText())) throw new Error("không gõ được nội dung vào ô soạn tin");
    // Từ lúc bấm Enter tin có thể đã đi: mọi lỗi sau đây đều là "chưa rõ".
    const unsure = (error: string): DmResult => ({ ok: false, sent: false, maybeSent: true, error });
    try {
      await page.keyboard.press("Enter");

      // Gửi xong thì ô soạn tin trống lại.
      let cleared = false;
      for (let i = 0; i < 24 && !cleared; i++) {
        await page.waitForTimeout(500);
        cleared = !(await boxText().catch(() => "?"));
      }
      if (!cleared) return unsure("đã gõ nhưng chưa thấy ô soạn tin trống — kiểm tra tay trước khi chạy tiếp");
      const blocked = await page.getByText(/tạm thời bị chặn|temporarily blocked|can't use this feature|không thể dùng tính năng này/i).first().isVisible().catch(() => false);
      if (blocked) return unsure("Facebook tạm thời bị chặn nhắn tin");
      return { ok: true, sent: true, to: title || undefined };
    } catch (caught) {
      return unsure(`lỗi sau khi bấm gửi, kiểm tra Messenger trước khi gửi lại: ${asError(caught).message}`);
    }
  } finally {
    // Đóng lỗi không được đè kết quả đã có.
    await s.close().catch(() => {});
  }
}
