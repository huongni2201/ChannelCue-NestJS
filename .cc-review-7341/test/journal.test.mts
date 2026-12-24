import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb, voiSchema } from './helpers/db.mts';

const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { openJournal } = await import('../dist/backend/modules/chat-hub/domain/journal.mjs');

const voiNhatKy = (fn: (nk: ReturnType<typeof openJournal>, db: Awaited<ReturnType<typeof openDatabase>>) => Promise<void>) =>
  withTestDb(async (schema) => {
    await voiSchema(schema, async () => {
      const db = await openDatabase();
      try { await fn(openJournal(db), db); } finally { await db.close(); }
    });
  });

test('ghi rồi gan trả mới nhất trước', voiNhatKy(async (nk) => {
  await nk.write({ kenh: 'zalo', loi: 'một' });
  await nk.write({ kenh: 'zalo', loi: 'hai' });
  const rows = await nk.recent();
  assert.deepEqual(rows.map((r: { loi: string }) => r.loi), ['hai', 'một']);
  assert.ok(rows[0].luc);
}));

test('vào và ra bị cắt 300 ký tự', voiNhatKy(async (nk) => {
  await nk.write({ kenh: 'web', vao: 'a'.repeat(500), ra: 'b'.repeat(500) });
  const [r] = await nk.recent(1);
  assert.equal(r.vao.length, 300);
  assert.equal(r.ra.length, 300);
}));

test('ghi đồng thời 2100 dòng thì còn đúng 2000', voiNhatKy(async (nk, db) => {
  for (let i = 0; i < 2100; i += 50) await Promise.all(Array.from({ length: 50 }, (_, j) => nk.write({ kenh: 'x', loi: String(i + j) })));
  assert.equal((await db.get('SELECT count(*)::int AS n FROM journal')).n, 2000);
}));
