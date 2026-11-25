import { query } from '../../../infrastructure/db.js';

// shortcut: khóa và việc running không được gia hạn (heartbeat); việc chạy quá 15 phút có thể bị coi là kẹt sau khi tắt/bật app — thêm heartbeat khi có handler chạy lâu hơn.
export const LOCK_LEASE_MS = 15 * 60_000;

export type LockInfo = { accountId: string; taskId: string | null; what: string; since: string };
type LockRow = { account_id: string; task_id: string | null; what: string; since: Date };
const toInfo = (r: LockRow): LockInfo => ({ accountId: r.account_id, taskId: r.task_id, what: r.what, since: r.since.toISOString() });

export async function lockAccount(accountId: string, { taskId = null, what = '' }: { taskId?: string | null; what?: string } = {}):
  Promise<{ ok: true } | { ok: false; reason: string; heldBy: LockInfo | null }> {
  const key = String(accountId || '');
  if (!key) return { ok: false, reason: 'thiếu accountId', heldBy: null };
  // Khóa hết hạn (tiến trình chết khi đang giữ) bị thu hồi ở đây, nên tài khoản không kẹt vĩnh viễn.
  await query('DELETE FROM cc_account_locks WHERE account_id = $1 AND locked_until <= now()', [key]);
  const got = await query(
    `INSERT INTO cc_account_locks(account_id, task_id, what, locked_until)
     VALUES ($1, $2, $3, now() + $4 * interval '1 millisecond') ON CONFLICT (account_id) DO NOTHING RETURNING account_id`,
    [key, taskId, String(what), LOCK_LEASE_MS],
  );
  if (got.rowCount) return { ok: true };
  const held = (await query<LockRow>('SELECT account_id, task_id, what, since FROM cc_account_locks WHERE account_id = $1', [key])).rows[0];
  const info = held ? toInfo(held) : null;
  return { ok: false, reason: `kênh đang bận: ${info?.what || info?.taskId || 'việc khác'} (từ ${info?.since})`, heldBy: info };
}

export async function unlockAccount(accountId: string): Promise<boolean> {
  return Boolean((await query('DELETE FROM cc_account_locks WHERE account_id = $1', [String(accountId || '')])).rowCount);
}

export async function isAccountLocked(accountId: string): Promise<boolean> {
  return Boolean((await query('SELECT 1 FROM cc_account_locks WHERE account_id = $1 AND locked_until > now()', [String(accountId || '')])).rowCount);
}

export async function accountLockSnapshot(): Promise<LockInfo[]> {
  return (await query<LockRow>('SELECT account_id, task_id, what, since FROM cc_account_locks WHERE locked_until > now() ORDER BY since')).rows.map(toInfo);
}

/** Chạy `fn` khi giữ khóa; luôn mở khóa. Kênh bận thì trả `skipped` (tạm hoãn, không phải thất bại). */
export async function withAccountLock<T>(accountId: string, what: string, fn: () => Promise<T>):
  Promise<{ ok: true; value: T } | { ok: false; skipped: true; reason: string }> {
  const got = await lockAccount(accountId, { what });
  if (!got.ok) return { ok: false, skipped: true, reason: got.reason };
  try {
    return { ok: true, value: await fn() };
  } finally {
    await unlockAccount(accountId);
  }
}
