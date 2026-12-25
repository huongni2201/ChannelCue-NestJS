// Hàng đợi ghi có giới hạn, chạy sau luồng nghiệp vụ và ngoài mọi giao dịch đang mở.
import { AsyncLocalStorage } from 'node:async_hooks';
import { query, tx, type Client } from '../db.js';
import { buildRecords, headerRow } from './record.js';
import { getSettings, warnInspector } from './settings.js';
import type { TraceBuffer } from './types.js';
import { userRates } from './usage.js';
import { attachPromptVersions } from './versions.js';

const MAX_QUEUE = 200;
// Chụp ngữ cảnh lúc nạp module (chưa có giao dịch hay trace nào) để việc ghi không "ké" ngữ cảnh của người gọi.
const detached = AsyncLocalStorage.snapshot();
const queue: (() => Promise<void>)[] = [];
let draining: Promise<void> | null = null;
let dropped = 0;

export const droppedTraces = () => dropped;

async function drain() {
  try {
    while (queue.length) {
      await new Promise((resolve) => setImmediate(resolve));
      try { await queue.shift()!(); } catch (error) { warnInspector('Không ghi được trace AI', error); }
    }
  } finally {
    draining = null;
  }
}

function enqueue(job: () => Promise<void>) {
  if (queue.length >= MAX_QUEUE) {
    if (dropped++ % 50 === 0) warnInspector('Hàng đợi ghi trace đầy, bỏ bớt trace', new Error(`đã bỏ ${dropped}`));
    return;
  }
  queue.push(job);
  draining ??= detached(drain);
}

export async function flushTraces(): Promise<void> {
  while (draining) await draining;
}

export function insert(client: Client, table: string, row: Record<string, unknown>) {
  const columns = Object.keys(row);
  return client.query(`INSERT INTO ${table}(${columns.join(',')}) VALUES(${columns.map((_, i) => `$${i + 1}`).join(',')})`, columns.map((c) => row[c]));
}

/** Hàng 'running' chỉ có mã định danh và thời gian, không có nội dung. */
export function saveRunning(buffer: TraceBuffer) {
  const row = { ...headerRow(buffer, getSettings()), status: 'running' };
  enqueue(async () => {
    await tx((client) => insert(client, 'ai_traces', row));
    buffer.persisted = true;
  });
}

export function saveTrace(buffer: TraceBuffer) {
  enqueue(async () => {
    await attachPromptVersions(buffer);
    const records = buildRecords(buffer, getSettings(), userRates());
    await tx(async (client) => {
      // Hàng 'running' đã biến mất nghĩa là trace hoặc cuộc trò chuyện vừa bị xoá: không dựng lại.
      if (buffer.persisted && !(await query('SELECT 1 FROM ai_traces WHERE id = $1', [buffer.id])).rows.length) return;
      await client.query('DELETE FROM ai_traces WHERE id = $1', [buffer.id]);
      await insert(client, 'ai_traces', records.trace);
      for (const row of records.calls) await insert(client, 'ai_model_calls', row);
      for (const row of records.segments) await insert(client, 'ai_prompt_segments', row);
      for (const row of records.diagnostics) await insert(client, 'ai_diagnostics', row);
    });
  });
}
