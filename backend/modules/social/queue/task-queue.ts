import { query, tx } from '../../../infrastructure/db.js';
import { createLogger, errorMeta } from '../../../infrastructure/logger.js';
import { lockAccount, startHeartbeat, reviveLiveLocks, LOCK_LEASE_MS } from './account-locks.js';
import { randomUUID } from 'node:crypto';
import { id } from '../../../infrastructure/util.js';

const qLog = createLogger('task-queue');

const PRIORITY = { high: 0, normal: 1, low: 2 } as const;
const CREATED_BY = ['human', 'ai', 'schedule'] as const;
const STATUSES = ['queued', 'running', 'blocked', 'done', 'failed', 'dead', 'cancelled'] as const;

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

const json = (s: string | null) => (s == null ? null : JSON.parse(s));
function rowToTask(r: Record<string, any>): Task {
  return {
    id: r.id, seq: Number(r.seq), kind: r.kind, what: r.what, createdBy: r.created_by, priority: r.priority,
    accountId: r.account_id, platform: r.platform, payload: json(r.payload) ?? {}, notBefore: r.not_before, refOf: r.ref_of,
    dedupeKey: r.dedupe_key, status: r.status, attempts: r.attempts, maxAttempts: r.max_attempts,
    queuedAt: r.queued_at, startedAt: r.started_at, finishedAt: r.finished_at,
    result: json(r.result), error: r.error, blockedReason: r.blocked_reason,
  };
}

// Dừng khẩn cấp: boot.ts gắn hàm kiểm; không nhặt việc mới, việc đang xếp giữ nguyên.
let paused: () => boolean = () => false;
export const setPauseCheck = (fn: () => boolean) => { paused = fn; };
export const isPaused = () => paused();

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
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9, now()),$10,$11,$12)
     ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ${LIVE} DO NOTHING RETURNING *`,
    [id('task'), kind, what, created, normPriority(t.priority), t.accountId ? String(t.accountId) : null,
      t.platform ? String(t.platform) : null, JSON.stringify(t.payload && typeof t.payload === 'object' ? t.payload : {}),
      t.notBefore ? new Date(t.notBefore).toISOString() : null, t.refOf || null, key, Math.max(1, Math.trunc(Number(t.maxAttempts) || DEFAULT_MAX_ATTEMPTS))],
  );
  if (!rows.length) {
    const live = await query(`SELECT * FROM cc_tasks WHERE dedupe_key = $1 AND status IN ${LIVE}`, [key]);
    if (live.rows.length) return rowToTask(live.rows[0]);
    return enqueue(t); // việc trùng vừa kết thúc giữa hai câu lệnh: thử lại
  }
  await query(
    `DELETE FROM cc_tasks WHERE id IN (SELECT id FROM cc_tasks WHERE status NOT IN ${LIVE} ORDER BY seq DESC LIMIT -1 OFFSET $1)`, [KEEP_FINISHED]);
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
  if (status) add('status IN (SELECT value FROM json_each(?))', Array.isArray(status) ? status : [status]);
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

const handlers = new Map<string, (task: Claim) => Promise<unknown>>();
export function registerHandler(kind: string, fn: (task: Claim) => Promise<unknown>) {
  if (typeof fn !== 'function') throw new Error(`handler "${kind}": fn phải là hàm`);
  handlers.set(String(kind), fn);
  return { kind: String(kind) };
}
export const handlerNames = () => [...handlers.keys()].sort();

type Claim = Task & { owner: string; accounts: string[] };
const accountResolvers = new Map<string, (task: Task) => string[]>();

export function registerTaskAccounts(kind: string, resolve: (task: Task) => string[]) {
  accountResolvers.set(kind, resolve);
}

/** Chọn và khóa toàn bộ tài khoản trong cùng giao dịch, kể cả bài đã sửa sau khi xếp lịch. */
export async function claimNext(): Promise<Claim | null> {
  return tx(async () => {
    await reviveLiveLocks();
    const busy = new Set((await query<{ account_id: string }>(
      'SELECT account_id FROM cc_account_locks WHERE locked_until > now()'
    )).rows.map(row => row.account_id));
    for (let offset = 0; ; offset += 32) {
      const { rows } = await query(
        "SELECT * FROM cc_tasks WHERE status IN ('queued','blocked') AND not_before <= now() ORDER BY priority, not_before, seq LIMIT 32 OFFSET $1",
        [offset]);
      for (const row of rows) {
        const task = rowToTask(row);
        const resolved = accountResolvers.get(task.kind)?.(task) ?? [];
        const accounts = [...new Set([...resolved, ...(task.accountId ? [task.accountId] : [])])];
        if (accounts.some(key => busy.has(key))) continue;
        const owner = randomUUID();
        for (const account of accounts) {
          const lock = await lockAccount(account, { owner, taskId: task.id, what: task.what });
          if (!lock.ok) throw new Error(lock.reason);
        }
        const updated = await query(
          "UPDATE cc_tasks SET status='running', attempts=attempts+1, started_at=now(), finished_at=NULL, blocked_reason=NULL, locked_by=$2, locked_until=now_plus($3) WHERE id=$1 RETURNING *",
          [task.id, owner, LOCK_LEASE_MS]);
        return { ...rowToTask(updated.rows[0]), owner, accounts };
      }
      if (rows.length < 32) return null;
    }
  });
}

/** Ghi kết quả. Lỗi thì thử lại có giãn cách; hết lượt thì `dead` (không tự hồi sinh). */
/** `deferMs`: chưa làm được gì (ví dụ hết hạn mức) — xếp lại sau chừng đó, không tính lượt. */
type Outcome = { ok: boolean; result?: unknown; error?: string | null; retryable?: boolean; deferMs?: number };

export async function finishTask(claim: Claim, outcome: Outcome): Promise<Task | null> {
  const { id, owner, attempts, maxAttempts } = claim;
  const { ok, result, error, retryable = true, deferMs } = outcome;
  const defer = !ok && Boolean(deferMs);
  const retry = !ok && (defer || (retryable && attempts < maxAttempts));
  const status = ok ? 'done' : retry ? 'queued' : attempts >= maxAttempts ? 'dead' : 'failed';
  const wait = deferMs || RETRY_BACKOFF_MS[Math.min(attempts, RETRY_BACKOFF_MS.length - 1)];
  const { rows } = await query(
    `UPDATE cc_tasks SET status=$3, result=$4, error=$5, locked_by=NULL, locked_until=NULL, attempts=attempts-$7,
       finished_at=CASE WHEN $3='queued' THEN NULL ELSE now() END,
       not_before=CASE WHEN $3='queued' THEN now_plus($6) ELSE not_before END
     WHERE id=$1 AND locked_by=$2 AND status='running' RETURNING *`,
    [id, owner, status, result == null ? null : JSON.stringify(result), ok ? null : String(error || 'lỗi không rõ'), wait, defer ? 1 : 0]);
  if (rows.length) return rowToTask(rows[0]);
  // Việc đã huỷ lúc đang chạy: handler xong rồi mới nhả khoá (trigger theo locked_by).
  await query("UPDATE cc_tasks SET locked_by=NULL, locked_until=NULL WHERE id=$1 AND locked_by=$2 AND status='cancelled'", [id, owner]);
  return getTask(id);
}

const cancelHandlers = new Map<string, (task: Task) => void>();
/** Loại việc mà ý định còn lưu ở nơi khác (bài đăng): huỷ việc thì rút cả ý định đó. */
export function registerCancelHandler(kind: string, fn: (task: Task) => void) {
  cancelHandlers.set(kind, fn);
}

export async function cancelTask(taskId: string, { reason = 'người dùng huỷ' }: { reason?: string } = {}):
  Promise<{ ok: boolean; task?: Task; reason?: string; warning?: string }> {
  // shortcut: huỷ không ngắt được trình duyệt đang chạy, chỉ chặn chạy lại và cảnh báo; thêm tín hiệu dừng khi cần ngắt thật.
  // Việc đang chạy giữ nguyên locked_by (nên chưa nhả khoá tài khoản) tới khi finishTask.
  const wasRunning = (await getTask(taskId))?.status === 'running';
  // Điều kiện trạng thái nằm trong UPDATE: việc vừa kết thúc ở giữa chừng không bị huỷ đè.
  const { rows } = await query(
    `UPDATE cc_tasks SET status='cancelled', error=$2, finished_at=now(),
       locked_by=CASE WHEN status='running' THEN locked_by END, locked_until=CASE WHEN status='running' THEN locked_until END
       WHERE id=$1 AND status IN ('queued','running','blocked') RETURNING *`,
    [taskId, String(reason)]);
  if (rows.length) {
    const task = rowToTask(rows[0]);
    cancelHandlers.get(task.kind)?.(task);
    return { ok: true, task, ...(wasRunning ? { warning: 'Việc đang chạy nên lượt này vẫn chạy nốt, chỉ không chạy lại. Kiểm tra trên nền tảng.' } : {}) };
  }
  const task = await getTask(taskId);
  if (!task) throw new Error('không tìm thấy việc');
  return { ok: false, reason: `việc đã kết thúc (${task.status}), không huỷ được`, task };
}

/** Bỏ mọi việc còn chờ của một đối tượng đã xoá (bài đăng). Việc đang chạy phải tự kiểm tra trước khi ghi ra ngoài. */
export async function cancelByRef(refOf: string, reason = 'bài đã xoá') {
  await query("UPDATE cc_tasks SET status='cancelled', error=$2, finished_at=now() WHERE ref_of=$1 AND status IN ('queued','blocked')", [refOf, reason]);
}

async function executeTask(task: Claim) {
  const stop = startHeartbeat(task.owner);
  try {
    return await runHandler(task);
  } finally {
    stop();
  }
}

async function runHandler(task: Claim): Promise<Record<string, unknown>> {
  const started = Date.now();
  const handler = handlers.get(task.kind);
  if (!handler) {
    const error = `chưa có bộ xử lý cho loại việc "${task.kind}"`;
    await query(`UPDATE cc_tasks SET status='dead', error=$2, finished_at=now(), locked_by=NULL, locked_until=NULL WHERE id=$1 AND locked_by=$3`, [task.id, error, task.owner]);
    qLog.error(`Việc ${task.id} (${task.kind}) dead: ${error}`, { taskId: task.id, kind: task.kind, accountId: task.accountId });
    return { id: task.id, kind: task.kind, ok: false, error };
  }
  qLog.debug(`Bắt đầu việc ${task.id} (${task.kind})`, { taskId: task.id, what: task.what, accountId: task.accountId, attempts: task.attempts });
  try {
    const out = (await handler(task)) as { ok?: boolean; result?: unknown; error?: string | null; retryable?: boolean } | null | undefined;
    const ok = out?.ok !== false;
    const saved = await finishTask(task, {
      ok, result: out?.result ?? out ?? null, error: out?.error ?? (ok ? null : 'handler trả ok:false'), retryable: out?.retryable !== false,
    });
    const durationMs = Date.now() - started;
    if (ok) qLog.debug(`Xong việc ${task.id} (${task.kind}) trong ${durationMs}ms`, { taskId: task.id, status: saved?.status });
    else qLog.warn(`Việc ${task.id} (${task.kind}) thất bại (${saved?.status}) sau ${durationMs}ms: ${saved?.error}`, { taskId: task.id, attempts: task.attempts });
    return { id: task.id, kind: task.kind, ok, status: saved?.status };
  } catch (err) {
    const e = err as Error & { retryable?: boolean; deferMs?: number };
    const saved = await finishTask(task, { ok: false, error: e.message, retryable: e.retryable !== false, deferMs: e.deferMs });
    const durationMs = Date.now() - started;
    qLog.error(`Việc "${task.what}" (${task.kind}) lỗi sau ${durationMs}ms: ${e.message}`, errorMeta(e, { taskId: task.id, status: saved?.status, attempts: task.attempts }));
    return { id: task.id, kind: task.kind, ok: false, status: saved?.status, error: e.message };
  }
}

/** Chạy tối đa `max` việc (tối đa `concurrency` việc song song trên các tài khoản khác nhau). */
export async function drain({ max = 5, concurrency = 1 }: { max?: number; concurrency?: number } = {}) {
  const results: Record<string, unknown>[] = [];
  const budget = Math.max(1, Math.trunc(Number(max) || 1));
  const workers = Math.max(1, Math.min(budget, Math.trunc(Number(concurrency) || 1)));
  const inFlight = new Set<Promise<void>>();
  let claimed = 0;
  while (claimed < budget) {
    if (inFlight.size >= workers) await Promise.race(inFlight);
    const task = await claimNext();
    if (!task) {
      if (inFlight.size > 0) {
        await Promise.race(inFlight);
        continue;
      }
      break;
    }
    claimed += 1;
    const p = executeTask(task)
      .then((r) => { results.push(r); })
      .finally(() => { inFlight.delete(p); });
    inFlight.add(p);
  }
  if (inFlight.size) await Promise.all(inFlight);
  return { ran: results.length, results };
}

let activePumped = 0;
let pumping = false;

/**
 * Nhặt và chạy nền tối đa `concurrency` việc song song (mỗi tài khoản tối đa 1 việc do cc_account_locks).
 * Trả về ngay sau khi đã khởi chạy để vòng lặp nền không bị chặn khi có việc chạy dài.
 */
export async function pump({ concurrency = 1 }: { concurrency?: number | (() => number) } = {}) {
  if (pumping) return { started: 0, active: activePumped };
  pumping = true;
  let started = 0;
  try {
    const resolveLimit = () => Math.max(1, Math.trunc(Number(typeof concurrency === 'function' ? concurrency() : concurrency) || 1));
    while (!paused() && activePumped < resolveLimit()) {
      const task = await claimNext();
      if (!task) break;
      activePumped += 1;
      started += 1;
      executeTask(task).finally(() => {
        activePumped -= 1;
        void pump({ concurrency });
      });
    }
  } finally {
    pumping = false;
  }
  return { started, active: activePumped };
}

/**
 * Đưa việc đang `running` về `queued`; việc đã hết lượt thì `failed`, vì lượt dở dang có thể đã ghi ra ngoài. `all: true` dùng lúc khởi động (khóa độc quyền của SQLite bảo đảm chỉ có một tiến trình)
 * và xoá luôn mọi khóa tài khoản; mặc định chỉ lấy việc quá hạn `locked_until`.
 */
export async function recoverStale({ all = false }: { all?: boolean } = {}): Promise<number> {
  return tx(async (c) => {
    const stale = `status='running' ${all ? '' : 'AND locked_until < now()'}`;
    await c.query(
      `UPDATE cc_tasks SET status='failed', error=$1, finished_at=now(), locked_by=NULL, locked_until=NULL WHERE ${stale} AND attempts >= max_attempts`,
      ['bị đứt giữa chừng và đã hết lượt: kiểm tra kết quả trên nền tảng trước khi làm lại']);
    const r = await c.query(`UPDATE cc_tasks SET status='queued', locked_by=NULL, locked_until=NULL WHERE ${stale}`);
    await c.query(all ? 'DELETE FROM cc_account_locks' : 'DELETE FROM cc_account_locks WHERE locked_until <= now()');
    return r.rowCount ?? 0;
  });
}

/** Số việc theo trạng thái, cho /api/health. */
export async function queueCounts() {
  const { byStatus } = await stats();
  return { queued: byStatus.queued, running: byStatus.running, blocked: byStatus.blocked, dead: byStatus.dead };
}
