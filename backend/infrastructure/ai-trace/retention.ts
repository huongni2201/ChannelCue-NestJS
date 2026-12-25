// Dọn trace: xoá hết hạn trước, rồi xoá cũ nhất tới khi dưới trần dung lượng. Xoá theo lô nhỏ, nhường event loop giữa các lô.
import { AsyncLocalStorage } from 'node:async_hooks';
import { query } from '../db.js';
import { getSettings, warnInspector } from './settings.js';

const BATCH = 100;
const detached = AsyncLocalStorage.snapshot();
const pause = () => new Promise((resolve) => setImmediate(resolve));
let timer: ReturnType<typeof setInterval> | null = null;
let running: Promise<number> | null = null;

export async function storageStats() {
  const row = (await query<{ bytes: number; count: number }>('SELECT coalesce(sum(bytes), 0) AS bytes, count(*) AS count FROM ai_traces')).rows[0];
  return { storageBytes: row.bytes, traceCount: row.count };
}

async function clean(now: number): Promise<number> {
  let deleted = 0;
  for (;;) {
    const n = (await query('DELETE FROM ai_traces WHERE id IN (SELECT id FROM ai_traces WHERE expires_at <= $1 LIMIT $2)', [now, BATCH])).rowCount;
    deleted += n;
    if (n < BATCH) break;
    await pause();
  }
  const max = getSettings().maxTotalMB * 1024 * 1024;
  let total = (await storageStats()).storageBytes;
  while (total > max) {
    const oldest = (await query<{ id: string; bytes: number }>("SELECT id, bytes FROM ai_traces WHERE status <> 'running' ORDER BY started_at, id LIMIT $1", [BATCH])).rows;
    if (!oldest.length) break;
    const ids: string[] = [];
    for (const row of oldest) {
      if (total <= max) break;
      ids.push(row.id);
      total -= row.bytes;
    }
    deleted += (await query('DELETE FROM ai_traces WHERE id IN (SELECT value FROM json_each($1))', [ids])).rowCount;
    await pause();
  }
  return deleted;
}

/** Trả số trace đã xoá. Không bao giờ ném lỗi; hai lượt không chạy chồng nhau. */
export function cleanupTraces(now = Date.now()): Promise<number> {
  running ??= detached(() => clean(now))
    .catch((error) => { warnInspector('Dọn trace AI lỗi', error); return 0; })
    .finally(() => { running = null; });
  return running;
}

/** Đổi thời gian lưu áp cho cả trace cũ. */
export async function applyRetention() {
  await query('UPDATE ai_traces SET expires_at = started_at + $1', [getSettings().retentionDays * 86_400_000]);
}

export function scheduleCleanup() {
  stopCleanup();
  timer = detached(() => setInterval(() => void cleanupTraces(), getSettings().cleanupMinutes * 60_000));
  timer.unref();
}

export function stopCleanup() {
  if (timer) clearInterval(timer);
  timer = null;
}
