import { openSession, assertLoggedIn, dismissPopups, jitter, type BrowserAccount } from "./browser-session.js";

/**
 * Joined groups, all of them: Facebook only embeds the first ~20 in the HTML, the rest load on scroll.
 * Scrolls until the count stays flat 4 rounds, `limit` is reached or `maxMs` runs out. [{ id, name, url }]
 */
export async function scrollJoinedGroups(account: BrowserAccount, { headless = true, actAs = "", limit = 2000, maxMs = 240_000 } = {}) {
  const s = await openSession(account, { headless, actAs });
  const { page } = s;
  try {
    await page.goto("https://www.facebook.com/groups/joins/?nav_source=tab", { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(3000, 4500);
    await dismissPopups(page);
    const seen = new Map();
    const t0 = Date.now();
    let flat = 0;
    while (seen.size < limit && flat < 4 && Date.now() - t0 < maxMs) {
      const before = seen.size;
      const batch = await page.evaluate(() => {
        const out: { id: string; name: string; url: string; meta?: string }[] = [];
        for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href*="/groups/"]')) {
          const m = a.href.match(/facebook\.com\/groups\/([\w.-]+)\/?(\?|$|#)/);
          if (!m || ["joins", "feed", "discover", "create"].includes(m[1])) continue;
          const name = (a.innerText || a.getAttribute("aria-label") || "").split("\n")[0].trim();
          if (name.length < 2 || name.length > 120 || /^(Xem nhóm|Xem thêm|Tham gia|Join|Xem tất cả)$/i.test(name)) continue;
          out.push({ id: m[1], name, url: `https://www.facebook.com/groups/${m[1]}` });
        }
        return out;
      });
      for (const g of batch) if (!seen.has(g.id)) seen.set(g.id, g);
      flat = seen.size === before ? flat + 1 : 0;
      await page.mouse.wheel(0, 3000);
      await jitter(1200, 2000);
    }
    return [...seen.values()].slice(0, limit);
  } finally {
    await s.close();
  }
}

/** Search Facebook groups by keyword: [{ id, name, url, meta }]. */
export async function searchGroups(account: BrowserAccount, q: string, { headless = true, limit = 30 } = {}) {
  const s = await openSession(account, { headless });
  const { page } = s;
  try {
    await page.goto(`https://www.facebook.com/search/groups/?q=${encodeURIComponent(q)}`, { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(3500, 5000);
    await dismissPopups(page);
    const seen = new Map();
    for (let i = 0; i < 5 && seen.size < limit; i++) {
      const batch = await page.evaluate(() => {
        const out: { id: string; name: string; url: string; meta?: string }[] = [];
        for (const a of document.querySelectorAll<HTMLAnchorElement>('[role="feed"] a[href*="/groups/"], [role="main"] a[href*="/groups/"]')) {
          const m = a.href.match(/\/groups\/([^/?#]+)\/?(\?|$|#)/);
          if (!m || ["feed", "discover", "joins", "create"].includes(m[1])) continue;
          const name = (a.innerText || "").trim();
          if (!name || name.length < 3) continue;
          const card = a.closest<HTMLElement>('[role="article"]') || a.parentElement?.parentElement?.parentElement?.parentElement;
          const meta = (card?.innerText || "").replace(name, "").split("\n").map((x) => x.trim()).filter((x) => /thành viên|members|bài viết|posts|Công khai|Riêng tư|Public|Private/i.test(x)).slice(0, 2).join(" · ");
          out.push({ id: m[1], name, url: `https://www.facebook.com/groups/${m[1]}`, meta });
        }
        return out;
      });
      for (const g of batch) if (!seen.has(g.id)) seen.set(g.id, g);
      await page.mouse.wheel(0, 2200);
      await jitter(1500, 2500);
    }
    return [...seen.values()].slice(0, limit);
  } finally {
    await s.close();
  }
}

/**
 * Trạng thái nút tham gia nhóm, đọc từ nhãn các nút trên trang nhóm.
 * Tách riêng để kiểm thử không cần trình duyệt.
 */
export function joinStateFromLabels(labels: string[] = []) {
  const t = labels.map((x) => String(x || "").trim()).filter(Boolean);
  if (t.some((x) => /^(Đã tham gia|Joined)$/i.test(x))) return "joined";
  if (t.some((x) => /^(Hủy yêu cầu|Huỷ yêu cầu|Cancel request|Đã gửi yêu cầu|Requested)\b/i.test(x))) return "pending";
  if (t.some((x) => /^(Tham gia nhóm|Join group|Tham gia|Join)$/i.test(x))) return "open";
  return "unknown";
}

const JOIN_BTN = /^(Tham gia nhóm|Join group|Tham gia|Join)$/i;

/**
 * Tham gia một nhóm. Trả { state: joined | pending | open(dryRun) , questions }.
 * Nhóm có câu hỏi thành viên: FB mở hộp câu hỏi — ta KHÔNG tự trả lời, chỉ bấm
 * gửi nếu hộp cho gửi trống; không gửi được thì báo "cần trả lời câu hỏi".
 */
export async function joinGroup(account: BrowserAccount, groupUrl: string, { dryRun = false, headless = true } = {}) {
  const url = /^https?:\/\//.test(String(groupUrl)) ? String(groupUrl) : `https://www.facebook.com/groups/${groupUrl}`;
  const s = await openSession(account, { headless });
  const { page } = s;
  const labels = async () => page.locator('[role="button"], button').evaluateAll((els) => els.slice(0, 200).map((e) => (e.getAttribute("aria-label") || (e instanceof HTMLElement ? e.innerText : e.textContent) || "").trim().split("\n")[0]));
  try {
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await assertLoggedIn(page);
    await jitter(3500, 5000);
    await dismissPopups(page);
    const before = joinStateFromLabels(await labels());
    if (before === "joined" || before === "pending") return { state: before, already: true };
    if (before === "unknown") {
      const err: Error & {shot?: string} = new Error("không thấy nút Tham gia nhóm (link sai, nhóm bị ẩn hoặc tài khoản bị chặn)");
      err.shot = await s.shot("join-khong-thay-nut");
      throw err;
    }
    if (dryRun) return { state: "open", dryRun: true };
    const btn = page.getByRole("button", { name: JOIN_BTN }).first();
    await btn.scrollIntoViewIfNeeded().catch(() => {});
    await btn.click({ timeout: 8000 });
    await jitter(2500, 4000);
    const blocked = await page.getByText(/tạm thời bị chặn|temporarily blocked|can't use this feature|không thể dùng tính năng này|đã bị hạn chế/i).first().isVisible().catch(() => false);
    if (blocked) { const err: Error & {shot?: string} = new Error("Facebook tạm thời chặn tham gia nhóm"); err.shot = await s.shot("join-bi-chan"); throw err; }
    // Hộp câu hỏi thành viên.
    const dialog = page.getByRole("dialog").filter({ hasText: /câu hỏi|questions|trả lời|answer/i }).first();
    let questions = false;
    if (await dialog.isVisible().catch(() => false)) {
      questions = true;
      const send = dialog.getByRole("button", { name: /^(Gửi|Submit|Gửi câu trả lời)$/i }).first();
      if (await send.isEnabled().catch(() => false)) { await send.click().catch(() => {}); await jitter(2000, 3000); }
      else { await page.keyboard.press("Escape").catch(() => {}); }
    }
    const after = joinStateFromLabels(await labels());
    if (after === "joined" || after === "pending") return { state: after, questions };
    if (questions) return { state: "questions", questions };
    const err: Error & {shot?: string} = new Error("đã bấm Tham gia nhưng chưa thấy xác nhận");
    err.shot = await s.shot("join-chua-xac-nhan");
    throw err;
  } finally {
    await s.close();
  }
}
