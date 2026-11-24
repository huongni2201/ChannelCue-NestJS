import { query } from "../core/db.js";
import { enqueue, registerHandler, type Task } from "../queue/task-queue.js";
import { registerTicker } from "../queue/tasks.js";
import { getAccount, listAccounts } from "../accounts/accounts.js";
import { syncTikTok } from "./tiktok-sync.js";
import { recordFailure } from "./store.js";

export const TIKTOK_SYNC_KIND = "tiktok.analytics.sync";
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

/** Id tài khoản chưa có lần đồng bộ ok nào, hoặc lần ok cuối cũ hơn `minAgeMs`. */
export function dueAccounts(accounts: { id: string }[], lastOkAt: Record<string, string | undefined>, now: Date, minAgeMs = DEFAULT_MIN_AGE_MS): string[] {
  return accounts
    .filter(({ id }) => !lastOkAt[id] || now.getTime() - new Date(lastOkAt[id]!).getTime() > minAgeMs)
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

async function dailyTick() {
  const accounts = listAccounts({ platform: "tiktok" });
  if (!accounts.length) return;
  const { rows } = await query<{ account: string; at: Date }>(
    `SELECT account, max(imported_at) AS at FROM an_import WHERE platform = 'tiktok' AND ok GROUP BY account`);
  const lastOk = Object.fromEntries(rows.map((r) => [r.account, r.at.toISOString()]));
  for (const id of dueAccounts(accounts, lastOk, new Date())) await requestSync(id, "schedule").catch(() => {});
}
registerTicker("analytics.tiktok.daily", SIX_HOURS, dailyTick);
