import fs from "node:fs/promises";
import path from "node:path";
import { openSession, jitter } from "../social/browser.js";
import { readZip } from "./zip.js";
import { assertComplete, parseTikTokFiles } from "./tiktok-parse.js";
import { saveBundle } from "./store.js";

const STUDIO = "https://www.tiktok.com/tiktokstudio/analytics";
const DATE_RANGE = encodeURIComponent(JSON.stringify({ type: "fixed", pastDay: 60 }));
const PAGES = ["", "/content", "/viewers", "/followers"];

/** Mọi chữ trên trang TikTok Studio nằm ở đây: đổi giao diện thì chỉ sửa chỗ này. Có cả tiếng Anh và tiếng Việt. */
const SELECTORS = {
  openDialog: /^(Download data|Tải dữ liệu về)$/,
  csvRadio: 'input[type="radio"][value="CSV"]',   // giá trị không bị dịch
  confirm: /^(Download|Tải về)$/,                  // nút nằm sau nút mở hộp thoại → lấy .last()
};

export class NotLoggedInError extends Error {
  retryable = false;
  constructor() { super("Chưa đăng nhập TikTok — đăng nhập lại ở mục Tài khoản"); }
}

const SHOT_NAME = "tiktok-analytics-error";

/** Ảnh lỗi chứa trang số liệu riêng tư: chỉ giữ `keep` ảnh mới nhất (tên bắt đầu bằng mốc thời gian nên sắp theo tên là theo thời gian). */
export async function pruneShots(dir: string, keep = 3): Promise<void> {
  const names = (await fs.readdir(dir).catch(() => [] as string[])).filter((n) => n.endsWith(`-${SHOT_NAME}.png`)).sort((a, b) => Number.parseInt(a) - Number.parseInt(b));
  for (const name of names.slice(0, Math.max(0, names.length - keep))) await fs.rm(path.join(dir, name), { force: true }).catch(() => {});
}

type DownloadLike = { path(): Promise<string | null>; delete(): Promise<void> };

/** TikTok Studio đôi khi nuốt cú bấm (trang chưa sẵn sàng): chưa có file thì cứ `retryMs` bấm lại, tới khi `download` xong hoặc hết giờ. */
export async function clickUntilDownload<T>(download: Promise<T>, click: () => Promise<unknown>, retryMs = 15000): Promise<T> {
  const timer = setInterval(() => void click().catch(() => {}), retryMs);   // hộp thoại đã đóng thì bấm hụt, bỏ qua
  try {
    const [file] = await Promise.all([download, click()]);
    return file;
  } finally {
    clearInterval(timer);
  }
}

/** Đọc file tải về rồi xoá, kể cả khi đọc lỗi. Playwright cũng tự dọn khi phiên đóng, đây là lớp xoá sớm. */
export async function withDownload<T>(download: DownloadLike, read: (buf: Buffer) => T): Promise<T> {
  let file: string | null = null;
  try {
    file = await download.path();
    if (!file) throw new Error("Trình duyệt không lưu file tải về");
    return read(await fs.readFile(file));
  } finally {
    await download.delete().catch(() => {});
    if (file) await fs.rm(file, { force: true }).catch(() => {});
  }
}

/** Tải 4 bộ CSV Analytics 60 ngày, đọc, ghi DB, xoá file. Trả số dòng đã lưu và số CSV đã đọc. */
export async function syncTikTok(
  account: { id: string; platform: string; [k: string]: unknown },
  { headless = true, exportedOn = new Date() }: { headless?: boolean; exportedOn?: Date } = {},
): Promise<{ rows: number; files: number }> {
  if (account.platform !== "tiktok") throw new Error("Không phải tài khoản TikTok");
  const session = await openSession(account, { headless, locale: "en-US" });   // locale chỉ giảm rủi ro; nút vẫn nhận cả tiếng Việt
  const { page } = session;
  const files: { name: string; data: Buffer }[] = [];
  const zipNames: string[] = [];
  try {
    for (const [i, sub] of PAGES.entries()) {
      if (i) await jitter(4000, 9000);
      await page.goto(`${STUDIO}${sub}?dateRange=${DATE_RANGE}`, { waitUntil: "domcontentloaded", timeout: 45000 });

      const opener = page.getByText(SELECTORS.openDialog).first();
      await Promise.race([opener.waitFor({ state: "visible", timeout: 30000 }), page.waitForURL(/\/login/, { timeout: 30000 })]).catch(() => {});
      if (/\/login/.test(page.url())) throw new NotLoggedInError();

      try {
        await opener.click();
        await page.locator(SELECTORS.csvRadio).check({ force: true, timeout: 15000 });
        const download = await clickUntilDownload(
          page.waitForEvent("download", { timeout: 60000 }),
          () => page.getByText(SELECTORS.confirm).last().click({ timeout: 10000 }),
        );
        zipNames.push(download.suggestedFilename());
        files.push(...(await withDownload(download, (buf) => readZip(buf))));
      } catch (err) {
        if (!(err instanceof NotLoggedInError)) {
          const shot = await session.shot(SHOT_NAME).catch(() => "");
          if (shot) await pruneShots(path.dirname(shot));
        }
        throw err;
      }
    }
    assertComplete(files);
    const bundle = parseTikTokFiles(files, exportedOn);
    const { rows } = await saveBundle("tiktok", account.id, bundle, { fileName: zipNames.join(", ") });
    return { rows, files: files.length };
  } finally {
    await session.close().catch(() => {});
  }
}
