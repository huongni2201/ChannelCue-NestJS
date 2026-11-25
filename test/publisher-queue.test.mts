import assert from 'node:assert/strict';
import { test } from 'node:test';
import { query } from '../dist/backend/infrastructure/db.js';
import { listTasks, drain, getTask, registerHandler } from '../dist/backend/modules/social/queue/task-queue.js';
import { queuePost, queueState, tick } from '../dist/backend/modules/social/social/publisher.js';
import { withTestDb } from './helpers/db.mts';

const livePosts = () => listTasks({ kind: 'post.publish', live: true });

test('queuePost hai lần liên tiếp chỉ tạo một việc sống', withTestDb(async () => {
  await queuePost('p1');
  await queuePost('p1', { onlyFailed: true });
  assert.equal((await livePosts()).length, 1);
}));

test('tick: bài tới hạn sinh đúng một việc; bài tương lai, đang chờ hạn mức và không phải scheduled thì không', withTestDb(async () => {
  const past = new Date(Date.now() - 60_000).toISOString();
  const future = new Date(Date.now() + 3600_000).toISOString();
  const posts = [
    { id: 'due', status: 'scheduled', scheduledAt: past },
    { id: 'later', status: 'scheduled', scheduledAt: future },
    { id: 'wait', status: 'scheduled', scheduledAt: past, retryAfter: future },
    { id: 'done', status: 'published', scheduledAt: past },
  ];
  await tick(posts);
  await tick(posts);
  const live = await livePosts();
  assert.deepEqual(live.map((t) => t.refOf), ['due']);
}));

test('handler ném lỗi: việc quay lại queued với notBefore tương lai', withTestDb(async () => {
  registerHandler('post.publish', async () => { throw new Error('mạng lỗi'); });
  await queuePost('p2');
  const out = await drain({ max: 1 });
  assert.equal(out.ran, 1);
  const [t] = await livePosts();
  assert.equal(t.status, 'queued');
  assert.equal(t.error, 'mạng lỗi');
  assert.ok(Date.parse(t.notBefore!) > Date.now());
}));

test('lỗi "không tìm thấy bài" không thử lại', withTestDb(async () => {
  registerHandler('post.publish', async () => { const e: Error & { retryable?: boolean } = new Error('không tìm thấy bài viết'); e.retryable = false; throw e; });
  await queuePost('p3');
  await drain({ max: 1 });
  const [t] = await listTasks({ kind: 'post.publish', limit: 1 });
  assert.equal(t.status, 'failed');
}));

test('queueState đếm việc đang chờ và đang chạy', withTestDb(async () => {
  await queuePost('p4');
  await queuePost('p5');
  assert.equal((await queueState()).waiting, 2);
  await query("UPDATE cc_tasks SET status='running' WHERE ref_of='p4'");
  const s = await queueState();
  assert.equal(s.busy, true);
  assert.equal(s.waiting, 1);
}));
