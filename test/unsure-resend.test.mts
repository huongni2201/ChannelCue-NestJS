// Lệnh ghi chưa rõ kết quả không tự gửi lại; bình luận đầu gặp hạn mức thì lùi lại, không mất lượt.
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-unsure-resend-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import('../dist/backend/infrastructure/store.js');
const { http } = await import('../dist/backend/infrastructure/http.js');
const tasks = await import('../dist/backend/modules/social/queue/task-queue.js');
await import('../dist/backend/modules/social/queue/jobs.js');
const { runFirstComment } = await import('../dist/backend/modules/social/social/first-comment.js');

const withStore = (fn: () => Promise<void>) => withTestDb(async () => {
  await store.initializeStore();
  const real = http.request;
  try { await fn(); } finally { http.request = real; await store.flushDb(); }
});

test('việc "op" bản cũ còn sót, đứt giữa lúc gửi: mở lại app không gửi lần nữa', withStore(async () => {
  store.getDb().accounts = [{ id: 'a1', platform: 'facebook', label: 'A', cookies: { c_user: '1', xs: 'x' } }];
  store.getDb().customOps = [{ id: 'x.write', platform: 'facebook', label: 'writeRules', method: 'POST', url: 'https://www.facebook.com/x' }] as never;
  let sent = 0;
  http.request = (async () => { sent++; throw new Error('mất mạng'); }) as never;
  const task = await tasks.enqueue({ kind: 'op', what: 'writeRules', accountId: 'a1', platform: 'facebook', payload: { opId: 'x.write', params: {} } });
  await tasks.claimNext();   // lần trước đang gửi thì app tắt
  await tasks.recoverStale({ all: true });
  await tasks.drain();
  assert.equal(sent, 0);
  assert.equal((await tasks.getTask(task.id))?.status, 'dead');
}));

test('bình luận đầu gặp hạn mức: lùi lại, không tính lượt', withStore(async () => {
  const db = store.getDb();
  db.accounts = [{ id: 'a1', platform: 'facebook', label: 'A', cookies: {}, blockedUntil: new Date(Date.now() + 3_600_000).toISOString() }];
  tasks.registerHandler('t.first', (t) => runFirstComment(t.payload as never, { comment: async () => assert.fail('không được gửi') } as never, t.queuedAt));
  const task = await tasks.enqueue({ kind: 't.first', what: 'bình luận', maxAttempts: 1, payload: { postId: 'p', targetKey: 'k', accountId: 'a1', url: 'u', text: 'x' } });
  await tasks.drain();
  const saved = await tasks.getTask(task.id);
  assert.equal(saved?.status, 'queued');
  assert.equal(saved?.attempts, 0);
  assert.ok(Date.parse(saved!.notBefore!) > Date.now() + 25 * 60_000);
}));
