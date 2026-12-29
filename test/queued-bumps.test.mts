// Úp bài: việc đang xếp hàng phải theo lịch hiện tại, và trần ngày không bị vượt.
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

process.env.REVID_DATA_DIR = path.join(os.tmpdir(), `cc-queued-bumps-${process.pid}`);
const store = await import('../dist/backend/infrastructure/store.js');
const { runDueBumps, saveBump, deleteBump, runBumpNow } = await import('../dist/backend/modules/social/social/marketing.js');
const { io } = await import('../dist/backend/modules/social/social/marketing-bumps.js');
const { enqueueTask } = await import('../dist/backend/modules/social/social/publisher.js');

const dbTest = (fn: () => Promise<void>) => withTestDb(async () => {
  await store.initializeStore();
  const real = { ...io };
  try { await fn(); } finally { Object.assign(io, real); await store.flushDb(); }
});

const URL = 'https://www.facebook.com/groups/1/posts/2';
const bump = (id: string, accountId: string) => ({ id, accountId, label: id, postUrl: URL, times: ['08:00'], comments: ['hi'], deleteOld: false, active: true, dryRun: false, history: [] });
const at8 = new Date(2026, 0, 5, 8, 0, 0).getTime();

/** Giữ tài khoản bận cho tới khi gọi hàm trả về; hàm đó chờ mọi việc xếp sau chạy xong. */
function hold(accountId: string) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  enqueueTask(() => gate, accountId);
  return () => { const done = new Promise<void>((resolve) => enqueueTask(async () => resolve(), accountId)); release(); return done; };
}

function seed() {
  const d = store.getDb();
  d.accounts = [{ id: 'a', platform: 'facebook' }, { id: 'b', platform: 'facebook' }] as never;
  const calls: string[] = [];
  io.bumpPost = (async (account: { id: string }) => { calls.push(account.id); return { ok: true, deleted: false, found: false }; }) as never;
  return { d, calls };
}

for (const [name, change] of [
  ['bị xoá', () => deleteBump('x')],
  ['bị tắt', () => saveBump({ id: 'x', active: false })],
  ['đổi tài khoản', () => saveBump({ id: 'x', accountId: 'b' })],
] as const) {
  test(`lịch úp ${name} trong lúc chờ thì không úp`, dbTest(async () => {
    const { d, calls } = seed();
    d.bumps = [bump('x', 'a')] as never;
    const release = hold('a');
    runDueBumps(at8);
    change();
    await release();
    assert.deepEqual(calls, []);
  }));
}

test('chạy tay một lịch đang tắt thì vẫn úp', dbTest(async () => {
  const { d, calls } = seed();
  d.bumps = [{ ...bump('x', 'a'), active: false }] as never;
  const release = hold('a');
  runBumpNow('x');
  await release();
  assert.deepEqual(calls, ['a']);
}));

test('trần ngày 1: hai tài khoản chạy song song chỉ có một lượt, xoá lịch không trả lại lượt', dbTest(async () => {
  const { d, calls } = seed();
  d.settings.bumpDailyCap = 1;
  d.bumps = [bump('x', 'a'), bump('y', 'b')] as never;
  const releaseA = hold('a'), releaseB = hold('b');
  runDueBumps(at8);
  await Promise.all([releaseA(), releaseB()]);
  assert.equal(calls.length, 1);

  deleteBump('x');
  deleteBump('y');
  d.bumps = [bump('z', 'b')] as never;
  const release = hold('b');
  runBumpNow('z');
  await release();
  assert.equal(calls.length, 1);
}));

test('lượt úp lỗi chắc chắn chưa gửi thì trả lại chỗ, lỗi chưa rõ thì vẫn tính', dbTest(async () => {
  const { d } = seed();
  d.settings.bumpDailyCap = 1;
  d.bumps = [bump('x', 'a')] as never;
  let calls = 0, unsure = false;
  io.bumpPost = (async () => { calls++; throw Object.assign(new Error('hỏng'), { unsure }); }) as never;
  const once = async () => { const release = hold('a'); runBumpNow('x'); await release(); };
  await once();
  unsure = true;
  await once();
  await once();
  assert.equal(calls, 2);
}));

test('lịch 23:55, app mở lại lúc 00:05: vẫn úp đúng một lần, quá 20 phút thì bỏ', dbTest(async () => {
  const { d } = seed();
  d.bumps = [{ ...bump('x', 'a'), times: ['23:55'] }] as never;
  const slots: string[] = [];
  const run = (_: unknown, slot: string) => slots.push(slot);
  const night = (h: number, m: number) => new Date(2026, 0, 6, h, m, 0).getTime();
  runDueBumps(night(0, 16), run);
  assert.deepEqual(slots, []);
  runDueBumps(night(0, 5), run);
  runDueBumps(night(0, 6), run);
  assert.deepEqual(slots, ['23:55']);
  runDueBumps(night(23, 56), run);
  runDueBumps(new Date(2026, 0, 7, 0, 5, 0).getTime(), run);
  assert.deepEqual(slots, ['23:55', '23:55'], 'lượt tối hôm sau vẫn chạy, qua nửa đêm không lặp');
}));
