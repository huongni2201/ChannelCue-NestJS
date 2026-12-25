import { randomUUID } from 'node:crypto';
import { query, tx } from '../../../infrastructure/db.js';

export const LOCK_LEASE_MS = 15 * 60_000;

export type LockInfo = { accountId: string; taskId: string | null; what: string; since: string };
type LockRow = { account_id: string; task_id: string | null; what: string; since: string };
const toInfo = (r: LockRow): LockInfo => ({ accountId: r.account_id, taskId: r.task_id, what: r.what, since: r.since });

export async function lockAccount(accountId: string, { taskId = null, what = '', owner = randomUUID() }: { owner?: string; taskId?: string | null; what?: string } = {}):
  Promise<{ ok: true; owner: string } | { ok: false; reason: string; heldBy: LockInfo | null }> {
  const key = String(accountId || '');
  if (!key) return { ok: false, reason: 'thiếu accountId', heldBy: null };
  await reviveLiveLocks();
  // Khóa hết hạn (tiến trình chết khi đang giữ) bị thu hồi ở đây, nên tài khoản không kẹt vĩnh viễn.
  await query('DELETE FROM cc_account_locks WHERE account_id = $1 AND locked_until <= now()', [key]);
  const got = await query(
    `INSERT INTO cc_account_locks(account_id, task_id, what, locked_until, owner)
     VALUES ($1, $2, $3, now_plus($4), $5) ON CONFLICT (account_id) DO NOTHING RETURNING account_id`,
    [key, taskId, String(what), LOCK_LEASE_MS, owner],
  );
  if (got.rowCount) return { ok: true, owner };
  const held = (await query<LockRow>('SELECT account_id, task_id, what, since FROM cc_account_locks WHERE account_id = $1', [key])).rows[0];
  const info = held ? toInfo(held) : null;
  return { ok: false, reason: `kênh đang bận: ${info?.what || info?.taskId || 'việc khác'} (từ ${info?.since})`, heldBy: info };
}

export async function unlockAccount(owner: string): Promise<boolean> {
  return Boolean((await query('DELETE FROM cc_account_locks WHERE owner = $1', [owner])).rowCount);
}

// Chỉ có một tiến trình: khoá quá hạn mà chưa ai lấy thì vẫn là của lượt này (máy vừa ngủ dậy).
export async function renewLease(owner: string) {
  await tx(async () => {
    await query('UPDATE cc_account_locks SET locked_until=now_plus($2) WHERE owner=$1', [owner, LOCK_LEASE_MS]);
    await query("UPDATE cc_tasks SET locked_until=now_plus($2) WHERE locked_by=$1 AND status='running'", [owner, LOCK_LEASE_MS]);
  });
}

/** Chủ khoá đang chạy trong tiến trình này. */
const alive = new Set<string>();

/** Gọi trước khi xét khoá: sau khi máy ngủ, việc còn chạy được gia hạn trước khi ai kịp lấy tài khoản của nó. */
export async function reviveLiveLocks() {
  for (const owner of alive) await renewLease(owner);
}

export function startHeartbeat(owner: string) {
  alive.add(owner);
  const timer = setInterval(() => {
    renewLease(owner).catch((error) => console.error('Không gia hạn được khóa', error));
  }, LOCK_LEASE_MS / 3);
  timer.unref();
  return () => { clearInterval(timer); alive.delete(owner); };
}

export async function isAccountLocked(accountId: string): Promise<boolean> {
  return Boolean((await query('SELECT 1 FROM cc_account_locks WHERE account_id = $1 AND locked_until > now()', [String(accountId || '')])).rowCount);
}

export async function accountLockSnapshot(): Promise<LockInfo[]> {
  return (await query<LockRow>('SELECT account_id, task_id, what, since FROM cc_account_locks WHERE locked_until > now() ORDER BY since')).rows.map(toInfo);
}

/** Chạy `fn` khi giữ khóa mọi tài khoản (lấy đủ hoặc không lấy); luôn mở khóa. Kênh bận thì trả `skipped` (tạm hoãn, không phải thất bại). */
export async function withAccountLock<T>(accounts: string | string[], what: string, fn: () => Promise<T>):
  Promise<{ ok: true; value: T } | { ok: false; skipped: true; reason: string }> {
  const owner = randomUUID();
  const busy = await tx(async () => {
    for (const accountId of new Set([accounts].flat())) {
      const got = await lockAccount(accountId, { owner, what });
      if (got.ok) continue;
      await unlockAccount(owner);
      return got.reason;
    }
    return '';
  });
  if (busy) return { ok: false, skipped: true, reason: busy };
  const stop = startHeartbeat(owner);
  try {
    return { ok: true, value: await fn() };
  } finally {
    stop();
    await unlockAccount(owner);
  }
}
