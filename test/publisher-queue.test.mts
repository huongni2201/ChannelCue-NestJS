import assert from 'node:assert/strict';
import { test } from 'node:test';
import { query } from '../dist/backend/infrastructure/db.js';
import { listTasks, drain, getTask, registerHandler } from '../dist/backend/modules/social/queue/task-queue.js';
import { queuePost, queueState, tick, enqueueTask, maxConcurrentBrowsers } from '../dist/backend/modules/social/social/publisher.js';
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

test('enqueueTask: chạy song song tối đa 4 tài khoản khác nhau, tuần tự trong cùng 1 tài khoản', withTestDb(async () => {
  assert.equal(maxConcurrentBrowsers(), 4);

  let active = 0;
  let maxActive = 0;
  const activePerAcc = new Map<string, number>();
  let sameAccOverlap = false;
  const done: Promise<void>[] = [];

  const run = (accId: string, ms: number) =>
    new Promise<void>((resolve) => {
      enqueueTask(async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        const cur = (activePerAcc.get(accId) || 0) + 1;
        activePerAcc.set(accId, cur);
        if (cur > 1) sameAccOverlap = true;
        await new Promise((r) => setTimeout(r, ms));
        activePerAcc.set(accId, (activePerAcc.get(accId) || 1) - 1);
        active -= 1;
        resolve();
      }, accId);
    });

  // 5 tài khoản khác nhau + 2 việc cùng tài khoản acc_1
  done.push(run('acc_1', 45), run('acc_1', 45), run('acc_2', 45), run('acc_3', 45), run('acc_4', 45), run('acc_5', 45));
  await Promise.all(done);

  assert.equal(sameAccOverlap, false, 'cùng 1 tài khoản không được chạy song song');
  assert.equal(maxActive, 4, 'không vượt quá giới hạn mặc định 4 tài khoản song song');
}));

test('drain với concurrency > 1: chạy song song các bài của tài khoản khác nhau', withTestDb(async () => {
  let active = 0;
  let maxActive = 0;
  const activePerAcc = new Map<string, number>();
  let sameAccOverlap = false;
  registerHandler('post.publish', async (task) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    const acc = task.accountId || 'none';
    const cur = (activePerAcc.get(acc) || 0) + 1;
    activePerAcc.set(acc, cur);
    if (cur > 1) sameAccOverlap = true;
    await new Promise((r) => setTimeout(r, 35));
    activePerAcc.set(acc, (activePerAcc.get(acc) || 1) - 1);
    active -= 1;
    return { ok: true };
  });
  await queuePost('pa1', { accountId: 'acc_a' });
  await queuePost('pa2', { accountId: 'acc_a' });
  await queuePost('pb1', { accountId: 'acc_b' });
  await queuePost('pc1', { accountId: 'acc_c' });
  const out = await drain({ max: 4, concurrency: 4 });
  assert.equal(out.ran, 4);
  assert.equal(sameAccOverlap, false, 'hai bài của acc_a không được chạy cùng lúc');
  assert.equal(maxActive, 3, 'ba tài khoản khác nhau (acc_a, acc_b, acc_c) chạy song song');
}));

test('enqueueTask: bài A+B và bài B không dùng phiên B đồng thời', withTestDb(async () => {
  const order: string[] = [];
  const run = (keys: string[], label: string) => new Promise<void>(resolve => {
    enqueueTask(async () => {
      order.push(label + '+');
      await new Promise(done => setImmediate(done));
      order.push(label + '-');
      resolve();
    }, keys);
  });
  await Promise.all([run(['A', 'B'], 'ab'), run(['B'], 'b')]);
  assert.deepEqual(order, ['ab+', 'ab-', 'b+', 'b-']);
}));
