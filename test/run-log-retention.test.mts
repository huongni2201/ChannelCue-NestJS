import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const store = await import('../dist/backend/infrastructure/store.js');
const { appendRun, tailRuns } = await import('../dist/backend/infrastructure/state-store.js');
const { query } = await import('../dist/backend/infrastructure/db.js');

test('nhật ký lần chạy cũ hơn 30 ngày bị xoá khi ghi lần mới', withTestDb(async () => {
  await store.initializeStore();
  try {
    const daysAgo = (n: number) => new Date(Date.now() - n * 86400e3).toISOString();
    await query('INSERT INTO cc_runs(payload) VALUES($1)', [JSON.stringify({ id: 'stale', at: daysAgo(31) })]);
    await query('INSERT INTO cc_runs(payload) VALUES($1)', [JSON.stringify({ id: 'gan', at: daysAgo(29) })]);
    await appendRun({ id: 'moi', at: daysAgo(0) });
    assert.deepEqual((await tailRuns()).map((r: { id: string }) => r.id), ['moi', 'gan']);
  } finally { await store.flushDb(); }
}));
