import type pg from 'pg';
import { query, tx } from '../../../infrastructure/db.js';
import { createLogger, errorMeta } from '../../../infrastructure/logger.js';
import { lockAccount, unlockAccount, LOCK_LEASE_MS } from './account-locks.js';
import { id } from '../../../infrastructure/util.js';

const qLog = createLogger('task-queue');

export const PRIORITY = { high: 0, normal: 1, low: 2 } as const;
export const CREATED_BY = ['human', 'ai', 'schedule'] as const;
export const STATUSES = ['queued', 'running', 'blocked', 'done', 'failed', 'dead', 'cancelled'] as const;

const LIVE = "('queued','running','blocked')";
const DEFAULT_MAX_ATTEMPTS = 3;
const RETRY_BACKOFF_MS = [0, 60_000, 5 * 60_000, 15 * 60_000];
const KEEP_FINISHED = 500;

export type Task = {
  id: string; seq: number; kind: string; what: string; createdBy: string; priority: number;
  accountId: string | null; platform: string | null; payload: Record<string, unknown>;
  notBefore: string | null; refOf: string | null; dedupeKey: string | null; status: string;
  attempts: number; maxAttempts: number; queuedAt: string; startedAt: string | null; finishedAt: string | null;
  result: unknown; error: string | null; blockedReason: string | null;
};
export type EnqueueInput = {
  kind: string; what: string; createdBy?: string; priority?: number | keyof typeof PRIORITY; accountId?: string | null;
  platform?: string | null; payload?: Record<string, unknown>; notBefore?: string | null; refOf?: string | null;
  maxAttempts?: number; dedupeKey?: string | null;
};

const iso = (d: Date | null) => (d ? d.toISOString() : null);
function rowToTask(r: pg.QueryResultRow): Task {
  return {
    id: r.id, seq: Number(r.seq), kind: r.kind, what: r.what, createdBy: r.created_by, priority: r.priority,
    accountId: r.account_id, platform: r.platform, payload: r.payload, notBefore: iso(r.not_before), refOf: r.ref_of,
    dedupeKey: r.dedupe_key, status: r.status, attempts: r.attempts, maxAttempts: r.max_attempts,
    queuedAt: iso(r.queued_at)!, startedAt: iso(r.started_at), finishedAt: iso(r.finished_at),
    result: r.result, error: r.error, blockedReason: r.blocked_reason,
  };
}

function normPriority(p: EnqueueInput['priority']): number {
  if (typeof p === 'number' && Number.isFinite(p)) return Math.max(0, Math.min(9, Math.trunc(p)));
  if (typeof p === 'string' && p in PRIORITY) return PRIORITY[p];
  return PRIORITY.normal;
}

/** Đưa một việc vào hàng đợi. Có `dedupeKey` đang sống thì trả về việc đó thay vì tạo mới. */
export async function enqueue(t: EnqueueInput): Promise<Task> {
  const what = String(t?.what || '').trim();
  if (!what) throw new Error('việc mới phải có mô tả (what)');
  const kind = String(t.kind || '').trim();
  if (!kind) throw new Error('việc mới phải có loại (kind)');
  const created = (CREATED_BY as readonly string[]).includes(t.createdBy ?? '') ? t.createdBy : 'human';
  const key = t.dedupeKey ? String(t.dedupeKey) : null;
  const { rows } = await query(
    `INSERT INTO cc_tasks(id, kind, what, created_by, priority, account_id, platform, payload, not_before, ref_of, dedupe_key, max_attempts)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9::timestamptz, now()),$10,$11,$12)
     ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ${LIVE} DO NOTHING RETURNING *`,
    [id('task'), kind, what, created, normPriority(t.priority), t.accountId ? String(t.accountId) : null,
      t.platform ? String(t.platform) : null, JSON.stringify(t.payload && typeof t.payload === 'object' ? t.payload : {}),
      t.notBefore || null, t.refOf || null, key, Math.max(1, Math.trunc(Number(t.maxAttempts) || DEFAULT_MAX_ATTEMPTS))],
  );
  if (!rows.length) {
    const live = await query(`SELECT * FROM cc_tasks WHERE dedupe_key = $1 AND status IN ${LIVE}`, [key]);
    if (live.rows.length) return rowToTask(live.rows[0]);
    return enqueue(t); // việc trùng vừa kết thúc giữa hai câu lệnh: thử lại
  }
  await query(
    `DELETE FROM cc_tasks WHERE id IN (SELECT id FROM cc_tasks WHERE status NOT IN ${LIVE} ORDER BY seq DESC OFFSET $1)`, [KEEP_FINISHED]);
  return rowToTask(rows[0]);
}

export async function getTask(taskId: string): Promise<Task | null> {
  const { rows } = await query('SELECT * FROM cc_tasks WHERE id = $1', [String(taskId || '')]);
  return rows.length ? rowToTask(rows[0]) : null;
}

export async function listTasks({ status, createdBy, kind, accountId, live, limit = 100 }:
  { status?: string | string[]; createdBy?: string; kind?: string; accountId?: string; live?: boolean; limit?: number } = {}): Promise<Task[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
  if (live) where.push(`status IN ${LIVE}`);
  if (status) add('status = ANY(?)', Array.isArray(status) ? status : [status]);
  if (createdBy) add('created_by = ?', createdBy);
  if (kind) add('kind = ?', kind);
  if (accountId) add('account_id = ?', String(accountId));
  params.push(Math.max(1, Math.trunc(Number(limit) || 100)));
  const { rows } = await query(
    `SELECT * FROM cc_tasks ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY seq DESC LIMIT $${params.length}`, params);
  return rows.map(rowToTask);
}

export async function stats() {
  const { rows } = await query('SELECT status, created_by, kind, count(*)::int AS n FROM cc_tasks GROUP BY 1,2,3');
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<string, number>;
  const byCreatedBy = Object.fromEntries(CREATED_BY.map((s) => [s, 0])) as Record<string, number>;
  const byKind: Record<string, number> = {};
  let total = 0;
  for (const r of rows) {
    total += r.n;
    if (r.status in byStatus) byStatus[r.status] += r.n;
    if (r.created_by in byCreatedBy) byCreatedBy[r.created_by] += r.n;
    byKind[r.kind] = (byKind[r.kind] || 0) + r.n;
  }
  const locks = await query('SELECT count(*)::int AS n FROM cc_account_locks WHERE locked_until > now()');
  return {
    total, live: byStatus.queued + byStatus.running + byStatus.blocked, byStatus, byCreatedBy, byKind,
    lockedAccounts: locks.rows[0].n as number, at: new Date().toISOString(),
  };
}

/* ------------------------------ Bộ thực thi ------------------------------ */

const handlers = new Map<string, (task: Task) => Promise<unknown>>();
export function registerHandler(kind: string, fn: (task: Task) => Promise<unknown>) {
  if (typeof fn !== 'function') throw new Error(`handler "${kind}": fn phải là hàm`);
  handlers.set(String(kind), fn);
  return { kind: String(kind) };
}
export const handlerNames = () => [...handlers.keys()].sort();

/** Nhận việc kế tiếp: ưu tiên nhỏ trước, rồi tới hạn trước, rồi tạo trước; bỏ qua account đang bị khóa. */
export async function claimNext(): Promise<Task | null> {
  const { rows } = await query(
    `UPDATE cc_tasks SET status='running', attempts=attempts+1, started_at=now(), finished_at=NULL, blocked_reason=NULL,
       locked_by=$1, locked_until=now() + $2 * interval '1 millisecond'
     WHERE id = (SELECT t.id FROM cc_tasks t
       WHERE t.status IN ('queued','blocked') AND t.not_before <= now()
         AND (t.account_id IS NULL OR NOT EXISTS (SELECT 1 FROM cc_account_locks l WHERE l.account_id = t.account_id AND l.locked_until > now()))
       ORDER BY t.priority, t.not_before, t.seq LIMIT 1 FOR UPDATE SKIP LOCKED)
     RETURNING *`, [String(process.pid), LOCK_LEASE_MS]);
  if (!rows.length) return null;
  const task = rowToTask(rows[0]);
  if (task.accountId) {
    const got = await lockAccount(task.accountId, { taskId: task.id, what: task.what });
    if (!got.ok) { // hai việc cùng account đua nhau: trả việc này về hàng đợi
      await query(`UPDATE cc_tasks SET status='queued', attempts=attempts-1, locked_by=NULL, locked_until=NULL WHERE id=$1`, [task.id]);
      return null;
    }
  }
  return task;
}

/** Ghi kết quả. Lỗi thì thử lại có giãn cách; hết lượt thì `dead` (không tự hồi sinh). */
export async function finishTask(taskId: string, { ok, result = null, error = null, retryable = true }:
  { ok: boolean; result?: unknown; error?: string | null; retryable?: boolean }): Promise<Task | null> {
  const task = await getTask(taskId);
  if (!task) return null;
  const res = result == null ? null : JSON.stringify(result);
  let sql: string;
  let params: unknown[];
  if (ok) {
    sql = `UPDATE cc_tasks SET status='done', result=$2, error=NULL, finished_at=now(), locked_by=NULL, locked_until=NULL WHERE id=$1 AND status='running' RETURNING *`;
    params = [taskId, res];
  } else {
    const msg = String(error || 'lỗi không rõ');
    if (retryable && task.attempts < task.maxAttempts) {
      const wait = RETRY_BACKOFF_MS[Math.min(task.attempts, RETRY_BACKOFF_MS.length - 1)];
      sql = `UPDATE cc_tasks SET status='queued', result=$2, error=$3, finished_at=NULL, locked_by=NULL, locked_until=NULL,
             not_before=now() + $4 * interval '1 millisecond' WHERE id=$1 AND status='running' RETURNING *`;
      params = [taskId, res, msg, wait];
    } else {
      sql = `UPDATE cc_tasks SET status=$4, result=$2, error=$3, finished_at=now(), locked_by=NULL, locked_until=NULL WHERE id=$1 AND status='running' RETURNING *`;
      params = [taskId, res, msg, task.attempts >= task.maxAttempts ? 'dead' : 'failed'];
    }
  }
  // Chỉ ghi đè việc còn `running`: việc đã bị huỷ giữa chừng giữ nguyên, và không được mở khóa account của việc khác.
  const { rows } = await query(sql, params);
  if (!rows.length) return task;
  if (task.accountId) await unlockAccount(task.accountId);
  return rowToTask(rows[0]);
}

/** Tạm hoãn (hạn mức, kênh bận): vẫn sống, sẽ được nhặt lại sau. */
export async function blockTask(taskId: string, { reason, retryAfterMs = 60_000 }: { reason?: string; retryAfterMs?: number } = {}): Promise<Task | null> {
  const { rows } = await query(
    `UPDATE cc_tasks SET status='blocked', blocked_reason=$2, locked_by=NULL, locked_until=NULL,
       not_before=now() + $3 * interval '1 millisecond' WHERE id=$1 RETURNING *`,
    [taskId, String(reason || 'tạm hoãn'), Math.max(1000, Number(retryAfterMs) || 60_000)]);
  if (!rows.length) return null;
  const task = rowToTask(rows[0]);
  if (task.accountId) await unlockAccount(task.accountId);
  return task;
}

export async function cancelTask(taskId: string, { reason = 'người dùng huỷ' }: { reason?: string } = {}):
  Promise<{ ok: boolean; task?: Task; reason?: string }> {
  // Điều kiện trạng thái nằm trong UPDATE: việc vừa kết thúc ở giữa chừng không bị huỷ đè.
  const { rows } = await query(
    `UPDATE cc_tasks SET status='cancelled', error=$2, finished_at=now(), locked_by=NULL, locked_until=NULL
       WHERE id=$1 AND status IN ('queued','running','blocked') RETURNING *`,
    [taskId, String(reason)]);
  if (rows.length) {
    const task = rowToTask(rows[0]);
    if (task.accountId) await unlockAccount(task.accountId);
    return { ok: true, task };
  }
  const task = await getTask(taskId);
  if (!task) throw new Error('không tìm thấy việc');
  return { ok: false, reason: `việc đã kết thúc (${task.status}), không huỷ được`, task };
}

/** Chạy tối đa `max` việc, lần lượt. Loại việc không có handler bị đánh `dead` (lỗi lập trình, không phải lỗi tạm). */
export async function drain({ max = 5 }: { max?: number } = {}) {
  const results: Record<string, unknown>[] = [];
  const budget = Math.max(1, Math.trunc(Number(max) || 1));
  for (let i = 0; i < budget; i += 1) {
    const task = await claimNext();
    if (!task) break;
    const started = Date.now();
    const handler = handlers.get(task.kind);
    if (!handler) {
      const error = `chưa có bộ xử lý cho loại việc "${task.kind}"`;
      if (task.accountId) await unlockAccount(task.accountId);
      await query(`UPDATE cc_tasks SET status='dead', error=$2, finished_at=now(), locked_by=NULL, locked_until=NULL WHERE id=$1`, [task.id, error]);
      qLog.error(`Việc ${task.id} (${task.kind}) dead: ${error}`, { taskId: task.id, kind: task.kind, accountId: task.accountId });
      results.push({ id: task.id, kind: task.kind, ok: false, error });
      continue;
    }
    qLog.debug(`Bắt đầu việc ${task.id} (${task.kind})`, { taskId: task.id, what: task.what, accountId: task.accountId, attempts: task.attempts });
    try {
      const out = (await handler(task)) as { ok?: boolean; result?: unknown; error?: string | null; retryable?: boolean } | null | undefined;
      const ok = out?.ok !== false;
      const saved = await finishTask(task.id, {
        ok, result: out?.result ?? out ?? null, error: out?.error ?? (ok ? null : 'handler trả ok:false'), retryable: out?.retryable !== false,
      });
      const durationMs = Date.now() - started;
      if (ok) qLog.debug(`Xong việc ${task.id} (${task.kind}) trong ${durationMs}ms`, { taskId: task.id, status: saved?.status });
      else qLog.warn(`Việc ${task.id} (${task.kind}) thất bại (${saved?.status}) sau ${durationMs}ms: ${saved?.error}`, { taskId: task.id, attempts: task.attempts });
      results.push({ id: task.id, kind: task.kind, ok, status: saved?.status });
    } catch (err) {
      const e = err as Error & { retryable?: boolean };
      const saved = await finishTask(task.id, { ok: false, error: e.message, retryable: e.retryable !== false });
      const durationMs = Date.now() - started;
      qLog.error(`Việc "${task.what}" (${task.kind}) lỗi sau ${durationMs}ms: ${e.message}`, errorMeta(e, { taskId: task.id, status: saved?.status, attempts: task.attempts }));
      results.push({ id: task.id, kind: task.kind, ok: false, status: saved?.status, error: e.message });
    }
  }
  return { ran: results.length, results };
}

/**
 * Đưa việc đang `running` về `queued`. `all: true` dùng lúc khởi động (advisory lock bảo đảm chỉ có một tiến trình)
 * và xoá luôn mọi khóa tài khoản; mặc định chỉ lấy việc quá hạn `locked_until`.
 */
export async function recoverStale({ all = false }: { all?: boolean } = {}): Promise<number> {
  return tx(async (c) => {
    const r = await c.query(
      `UPDATE cc_tasks SET status='queued', locked_by=NULL, locked_until=NULL WHERE status='running' ${all ? '' : 'AND locked_until < now()'}`);
    await c.query(all ? 'DELETE FROM cc_account_locks' : 'DELETE FROM cc_account_locks WHERE locked_until <= now()');
    return r.rowCount ?? 0;
  });
}

export async function clearQueue({ keepLive = false }: { keepLive?: boolean } = {}) {
  const removed = await query(`DELETE FROM cc_tasks ${keepLive ? `WHERE status NOT IN ${LIVE}` : ''}`);
  await query('DELETE FROM cc_account_locks');
  const left = await query('SELECT count(*)::int AS n FROM cc_tasks');
  return { removed: removed.rowCount ?? 0, left: left.rows[0].n as number };
}

/** Số việc theo trạng thái, cho /api/health. */
export async function queueCounts() {
  const { byStatus } = await stats();
  return { queued: byStatus.queued, running: byStatus.running, blocked: byStatus.blocked, dead: byStatus.dead };
}
