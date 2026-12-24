// Việc ghi ra ngoài không được tự chạy lại khi lỗi giữa chừng hoặc app tắt.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

process.env.REVID_DATA_DIR = path.join(os.tmpdir(), `cc-no-repeat-${process.pid}`);
const store = await import('../dist/backend/infrastructure/store.js');
const jobs = await import('../dist/backend/modules/social/queue/jobs.js');
const queue = await import('../dist/backend/modules/social/queue/task-queue.js');
const engage = await import('../dist/backend/modules/social/social/engage.js');
const rotations = await import('../dist/backend/modules/social/social/marketing-rotations.js');
const campaigns = await import('../dist/backend/modules/social/social/campaigns.js');
const dbTest = (fn: () => Promise<void>) => withTestDb(async () => { try { await fn(); } finally { await store.flushDb(); } });

async function withJob(accountIds: string[], run: (hits: () => number) => Promise<void>) {
  await store.initializeStore();
  let hits = 0;
  const server = createServer((_q, r) => { hits++; r.end('{}'); });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address() as { port: number };
  const d = store.getDb();
  d.settings.runDelayMs = 0;
  d.accounts = [{ id: 'A', platform: 'facebook', label: 'A', cookies: {}, extra: {} }];
  d.customOps = [{ id: 'cx', platform: 'facebook', label: 'cx', method: 'GET', url: `http://127.0.0.1:${port}/x`, params: [] }] as never;
  d.jobs = [{ id: 'j', name: 'j', platform: 'facebook', opId: 'cx', accountIds, paramSets: [{}], status: 'idle', schedule: { type: 'manual' } }] as never;
  try { await run(() => hits); } finally { server.close(); }
}

test('job: một tài khoản lỗi thì ghi lỗi và chạy tiếp, không báo hỏng cả job', dbTest(() => withJob(['đã-xoá', 'A'], async (hits) => {
  const s = await jobs.runJob('j') as { ok: number; fail: number; error?: string };
  assert.deepEqual([s.ok, s.fail, s.error, hits()], [1, 1, undefined, 1]);
})));

test('job đang chạy thì app tắt: mở lại không chạy lại từ đầu', dbTest(() => withJob(['A'], async (hits) => {
  await queue.enqueue({ kind: 'job.run', what: 'job', refOf: 'j' });
  await queue.claimNext(); // đang chạy dở thì tiến trình chết
  await queue.recoverStale({ all: true });
  await queue.drain({ max: 1 });
  assert.equal(hits(), 0);
  assert.equal((await queue.listTasks({ kind: 'job.run' }))[0].status, 'failed');
})));

test('tương tác đang chạy dở thì app tắt: không tự bình luận lại', dbTest(async () => {
  await store.initializeStore();
  const d = store.getDb();
  d.engagements = [{ id: 'e', status: 'running', dryRun: false, accountIds: ['A'], comments: ['hi'], items: [{ accountId: 'A', url: 'https://facebook.com/1', status: 'running' }] }];
  engage.resumeEngagements();
  assert.equal(d.engagements[0].items[0].status, 'failed');
  assert.match(d.engagements[0].items[0].error, /kiểm tra/);
}));

test('đăng nhóm: ghi dấu trước khi đăng, mở lại không đăng lại nhóm đó', dbTest(async () => {
  await store.initializeStore();
  const d = store.getDb();
  d.accounts = [{ id: 'A', platform: 'facebook', label: 'A', cookies: {}, extra: {} }];
  d.settings.automationPaused = true; // chốt an toàn: test không bao giờ được mở trình duyệt
  const rotation = () => ({ id: 'r', accountId: 'A', status: 'running', format: 'status', variants: ['hi'], images: [], groups: [{ id: 'g1', name: 'G1' }, { id: 'g2', name: 'G2' }], results: {}, history: [], gapMin: 60, gapMax: 60 });
  const r: Record<string, any> = rotation();
  let during: unknown;
  await rotations.rotationStep(r, { createPost: (async () => { during = structuredClone(r.results.g1); throw new Error('hỏng'); }) as never });
  assert.equal((during as { status: string }).status, 'unsure');

  // App tắt giữa lúc đăng: chỉ còn dấu "unsure" → nhịp sau đăng nhóm kế.
  const restarted: Record<string, any> = { ...rotation(), results: { g1: during } };
  const targets: string[] = [];
  await rotations.rotationStep(restarted, { createPost: (async (_a: unknown, where: { targetId: string }) => { targets.push(where.targetId); return { url: 'u' }; }) as never });
  assert.deepEqual(targets, ['g2']);
}));

test('chiến dịch: ghi "đã làm" trước khi đăng; app tắt giữa chừng thì không bình luận lại', dbTest(async () => {
  await store.initializeStore();
  const d = store.getDb();
  d.settings.careMode = 'tu-dong';
  d.accounts = [{ id: 'A', platform: 'facebook', label: 'A', cookies: {}, extra: {} }];
  const url = 'https://www.facebook.com/groups/1/posts/2';
  const campaign = (done: Record<string, string> = {}) => ({ id: 'c', name: 'c', accountId: 'A', autoApprove: true, groups: [{ id: '1', name: 'G' }], keywords: [], comments: ['hi'], actAs: [], images: [], dailyLimit: 5, done, history: [] });
  // Trình đọc và đăng đều giả: test không mở trình duyệt.
  const io = (engagePost: () => Promise<unknown>) => ({ readGroupFeed: (async () => [{ url, text: 'cần mua' }]) as never, engagePost: engagePost as never, jitter: (async () => {}) as never });

  const first = campaign();
  let during: Record<string, string> = {};
  await campaigns.runCampaign(first, io(async () => { during = structuredClone(first.done); throw new Error('hỏng'); }));
  assert.ok(during[url], 'phải ghi trước khi đăng');
  assert.equal(first.done[url], undefined, 'app còn sống mà đăng lỗi thì lượt sau thử lại như cũ');

  let posted = 0;
  await campaigns.runCampaign(campaign(during), io(async () => { posted++; }));
  assert.equal(posted, 0);
}));
