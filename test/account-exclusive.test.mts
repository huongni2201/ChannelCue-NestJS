// Một tài khoản chỉ chạy một việc: hàng đợi trong RAM và hàng đợi bền dùng chung khoá.
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

process.env.REVID_DATA_DIR = path.join(os.tmpdir(), `cc-exclusive-${process.pid}`);
const store = await import('../dist/backend/infrastructure/store.js');
const { query } = await import('../dist/backend/infrastructure/db.js');
const queue = await import('../dist/backend/modules/social/queue/task-queue.js');
const { lockAccount, unlockAccount, isAccountLocked, renewLease } = await import('../dist/backend/modules/social/queue/account-locks.js');
const jobs = await import('../dist/backend/modules/social/queue/jobs.js');
const { runOpLocked } = await import('../dist/backend/modules/social/queue/runner.js');
const { enqueueTask } = await import('../dist/backend/modules/social/social/publisher.js');

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Việc RAM giữ tài khoản tới khi gọi `release`. */
function ramJob(accounts: string | string[]) {
  let release!: () => void, started = false, finish!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const done = new Promise<void>((resolve) => { finish = resolve; });
  enqueueTask(async () => { started = true; await gate; finish(); }, accounts);
  return { release, done, started: () => started };
}

test('việc RAM đang chạy thì hàng đợi bền không nhận việc cùng tài khoản', withTestDb(async () => {
  const job = ramJob('a');
  await sleep(50);
  assert.equal(job.started(), true);
  await queue.enqueue({ kind: 'k', what: 'việc bền', accountId: 'a' });
  assert.equal(await queue.claimNext(), null);
  job.release();
  await job.done;
  await sleep(50);
  assert.ok(await queue.claimNext());
}));

test('việc bền đang giữ tài khoản thì việc RAM chờ, xong mới chạy', withTestDb(async () => {
  await queue.enqueue({ kind: 'k', what: 'việc bền', accountId: 'a' });
  const claim = await queue.claimNext();
  const job = ramJob(['a', 'b']);
  await sleep(50);
  assert.equal(job.started(), false);
  assert.equal(await isAccountLocked('b'), false, 'đang chờ thì không giữ tài khoản khác');
  await queue.finishTask(claim!, { ok: true });
  job.release();
  await job.done;
}));

test('khoá quá hạn của việc đã chết không làm hàng đợi RAM đứng', withTestDb(async () => {
  await lockAccount('a');
  await query('UPDATE cc_account_locks SET locked_until=now_plus(-1000)');
  const job = ramJob('a');
  job.release();
  await job.done;
}));

test('job.run khoá đủ mọi tài khoản; chạy tay và gọi thẳng cũng tôn trọng khoá', withTestDb(async () => {
  await store.initializeStore();
  try {
    store.getDb().jobs = [{ id: 'j', name: 'j', accountIds: ['a', 'b'], paramSets: [{}], status: 'idle' }] as never;
    await queue.enqueue({ kind: 'job.run', what: 'job', refOf: 'j' });
    const claim = await queue.claimNext();
    assert.deepEqual(claim!.accounts, ['a', 'b']);
    await queue.finishTask(claim!, { ok: true });

    const held = await lockAccount('b', { what: 'đăng bài' });
    assert.ok(held.ok);
    const manual = await jobs.runJobNow('j') as { skipped?: boolean; reason?: string };
    assert.equal(manual.skipped, true);
    assert.match(manual.reason!, /đăng bài/);
    const direct = await runOpLocked({ accountId: 'b', opId: 'x' });
    assert.deepEqual([direct.ok, direct.limit], [false, true]);
    await unlockAccount(held.owner);
  } finally {
    await store.flushDb();
  }
}));

test('khoá quá hạn mà chưa ai lấy thì gia hạn được', withTestDb(async () => {
  const lock = await lockAccount('a');
  assert.ok(lock.ok);
  await query('UPDATE cc_account_locks SET locked_until=now_plus(-1000)');
  await renewLease(lock.owner);
  assert.equal(await isAccountLocked('a'), true);
}));

test('máy ngủ quá hạn khoá: việc còn chạy không bị việc khác giành tài khoản', withTestDb(async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  queue.registerHandler('ngu', async () => { await gate; return { ok: true }; });
  await queue.enqueue({ kind: 'ngu', what: 'đang đăng', accountId: 'a' });
  const running = queue.drain({ max: 1 });
  await sleep(50);
  await queue.enqueue({ kind: 'ngu', what: 'việc sau', accountId: 'a' });
  await query('UPDATE cc_account_locks SET locked_until=now_plus(-1000)');
  assert.equal(await queue.claimNext(), null);
  await query('UPDATE cc_account_locks SET locked_until=now_plus(-1000)');
  assert.equal((await lockAccount('a')).ok, false);
  release();
  await running;
}));
