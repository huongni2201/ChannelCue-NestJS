import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withChatDb, type ChatDb } from './helpers/db.mts';

const { openJournal } = await import('../dist/backend/modules/chat-hub/domain/journal.mjs');

const withJournal = (fn: (nk: ReturnType<typeof openJournal>, db: ChatDb) => Promise<void>) =>
  withChatDb(db => fn(openJournal(db), db));

test('ghi rồi gan trả mới nhất trước', withJournal(async (nk) => {
  await nk.write({ channel: 'zalo', error: 'một' });
  await nk.write({ channel: 'zalo', error: 'hai' });
  const rows = await nk.recent();
  assert.deepEqual(rows.map((r: { error: string }) => r.error), ['hai', 'một']);
  assert.ok(rows[0].timestamp);
}));

test('vào và ra bị cắt 300 ký tự', withJournal(async (nk) => {
  await nk.write({ channel: 'web', input: 'a'.repeat(500), out: 'b'.repeat(500) });
  const [r] = await nk.recent(1);
  assert.equal(r.input.length, 300);
  assert.equal(r.out.length, 300);
}));

test('ghi đồng thời 2100 dòng thì còn đúng 2000', withJournal(async (nk, db) => {
  for (let i = 0; i < 2100; i += 50) await Promise.all(Array.from({ length: 50 }, (_, j) => nk.write({ channel: 'x', error: String(i + j) })));
  assert.equal((await db.get('SELECT count(*)::int AS n FROM journal')).n, 2000);
}));
