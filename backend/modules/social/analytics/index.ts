import { query } from "../../../infrastructure/db.js";
import { enqueue, registerHandler, type Task } from "../queue/task-queue.js";
import { registerTicker } from "../queue/tasks.js";
import { getAccount, listAccounts } from "../accounts/accounts.js";
import { syncTikTok } from "./tiktok-sync.js";
import { listFacebookPages, type FacebookPage } from "./facebook-pages.js";
import { syncFacebook } from "./facebook-sync.js";
import { redact } from "./facebook-parse.js";
import { recordFailure } from "./store.js";

export const TIKTOK_SYNC_KIND = "tiktok.analytics.sync";
export const FACEBOOK_SYNC_KIND = "facebook.analytics.sync";
const SIX_HOURS = 6 * 3600e3;
const DEFAULT_MIN_AGE_MS = 20 * 3600e3;

/** Xếp việc lấy số liệu TikTok. Đã có việc đang sống cho tài khoản này thì trả lại việc đó (dedupeKey). */
export async function requestSync(accountId: string, createdBy: "human" | "schedule" = "human", lookup: (id: string) => { id: string; platform: string } | null = getAccount): Promise<Task> {
  const account = lookup(accountId);
  if (!account) throw new Error("Không tìm thấy tài khoản");
  if (account.platform !== "tiktok") throw new Error("Không phải tài khoản TikTok");
  return enqueue({
    kind: TIKTOK_SYNC_KIND, what: "Lấy số liệu TikTok", accountId, platform: "tiktok",
    dedupeKey: `tiktok.analytics:${accountId}`, maxAttempts: 2, createdBy,
  });
}

/** Id tài khoản đã đăng nhập mà chưa có lần đồng bộ ok nào, hoặc lần ok cuối cũ hơn `minAgeMs`. */
export function dueAccounts(accounts: { id: string; extraKeys?: string[] }[], lastOkAt: Record<string, string | undefined>, now: Date, minAgeMs = DEFAULT_MIN_AGE_MS): string[] {
  return accounts
    .filter(({ id, extraKeys }) => !extraKeys?.includes("pendingLogin") && (!lastOkAt[id] || now.getTime() - new Date(lastOkAt[id]!).getTime() > minAgeMs))
    .map(({ id }) => id);
}

type Deps = { getAccount: (id: string) => any; syncTikTok: typeof syncTikTok };

/** Chạy một việc đồng bộ. Lỗi cuối cùng thì ghi vào `an_import`; luôn ném lại (giữ nguyên `retryable` của lỗi gốc). */
export async function runSync(task: Pick<Task, "accountId"> & Partial<Pick<Task, "attempts" | "maxAttempts">>, deps: Deps = { getAccount, syncTikTok }) {
  const accountId = String(task.accountId || "");
  try {
    const account = deps.getAccount(accountId);
    if (!account) throw Object.assign(new Error("Không tìm thấy tài khoản"), { retryable: false });
    return { ok: true, result: await deps.syncTikTok(account) };
  } catch (err) {
    // Chỉ báo lỗi khi đã là kết quả cuối; lần thử đầu còn retry thì chưa làm người dùng hoang mang.
    const final = (err as { retryable?: boolean }).retryable === false || (task.attempts ?? 1) >= (task.maxAttempts ?? 1);
    if (final) await recordFailure("tiktok", accountId, (err as Error).message).catch(() => {});
    throw err;
  }
}

registerHandler(TIKTOK_SYNC_KIND, (task) => runSync(task));

/** Xếp việc lấy số liệu Facebook cho một Page đã nối trong Kênh Chat. */
export async function requestFacebookSync(pageId: string, createdBy: "human" | "schedule" = "human", pages: () => { id: string }[] = listFacebookPages): Promise<Task> {
  if (!pages().some((p) => p.id === pageId)) throw new Error("Không tìm thấy Page");
  return enqueue({
    kind: FACEBOOK_SYNC_KIND, what: "Lấy số liệu Facebook", accountId: pageId, platform: "facebook",
    dedupeKey: `facebook.analytics:${pageId}`, maxAttempts: 2, createdBy,
  });
}

type FacebookDeps = { pages: () => FacebookPage[]; syncFacebook: typeof syncFacebook };

/** Giống runSync: lỗi cuối cùng mới ghi vào `an_import`, và luôn che token trước khi ghi. */
export async function runFacebookSync(task: Pick<Task, "accountId"> & Partial<Pick<Task, "attempts" | "maxAttempts">>, deps: FacebookDeps = { pages: listFacebookPages, syncFacebook }) {
  const pageId = String(task.accountId || "");
  const page = deps.pages().find((p) => p.id === pageId);
  try {
    if (!page) throw Object.assign(new Error("Không tìm thấy Page (đã gỡ khỏi Kênh Chat?)"), { retryable: false });
    return { ok: true, result: await deps.syncFacebook(page) };
  } catch (err) {
    const final = (err as { retryable?: boolean }).retryable === false || (task.attempts ?? 1) >= (task.maxAttempts ?? 1);
    const message = redact((err as Error).message, page ? [page.token] : []);
    if (final) await recordFailure("facebook", pageId, message).catch(() => {});
    (err as Error).message = message;
    throw err;
  }
}
registerHandler(FACEBOOK_SYNC_KIND, (task) => runFacebookSync(task));

async function lastOkByAccount(platform: string): Promise<Record<string, string>> {
  const { rows } = await query<{ account: string; at: string }>(
    `SELECT account, max(imported_at) AS at FROM an_import WHERE platform = $1 AND ok GROUP BY account`, [platform]);
  return Object.fromEntries(rows.map((r) => [r.account, new Date(r.at).toISOString()]));
}

async function dailyTick() {
  const accounts = listAccounts({ platform: "tiktok" });
  if (accounts.length) {
    for (const id of dueAccounts(accounts, await lastOkByAccount("tiktok"), new Date())) await requestSync(id, "schedule").catch(() => {});
  }
  const pages = listFacebookPages();
  if (pages.length) {
    for (const id of dueAccounts(pages, await lastOkByAccount("facebook"), new Date())) await requestFacebookSync(id, "schedule").catch(() => {});
  }
}
registerTicker("analytics.tiktok.daily", SIX_HOURS, dailyTick);   // tên cũ giữ nguyên; nay lo cả TikTok và Facebook
