// Hồi quy cho các mục "Should fix" của đợt review.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

process.env.REVID_DATA_DIR = path.join(os.tmpdir(), `cc-remaining-${process.pid}`);
const store = await import('../dist/backend/infrastructure/store.js');
const media = await import('../dist/backend/infrastructure/media.js');
const posts = await import('../dist/backend/modules/social/social/posts.js');
const board = await import('../dist/backend/modules/social/social/orchestrator.js');
const rotations = await import('../dist/backend/modules/social/social/marketing-rotations.js');
const rate = await import('../dist/backend/modules/social/platforms/tiktok-rate.js');
const { runOp } = await import('../dist/backend/modules/social/queue/runner.js');
const { dispatch } = await import('../dist/backend/modules/social/http/router.js');
await import('../dist/backend/modules/social/http/routes/system.js');
const { serveGeneratedFile } = await import('../dist/backend/modules/social/http/static.js');
const dbTest = (fn: () => Promise<void>) => withTestDb(async () => { await store.initializeStore(); try { await fn(); } finally { await store.flushDb(); } });

test('không xoá được bài đang đăng', dbTest(async () => {
  const d = store.getDb();
  d.posts = [{ id: 'p1', status: 'publishing', targets: [] }];
  assert.throws(() => posts.deletePost('p1'), /đang được đăng/);
  assert.equal(d.posts.length, 1);
}));

test('bảng điều phối hiện chiến dịch đang bật, nội dung tương tác và nhịp job', dbTest(async () => {
  const d = store.getDb();
  d.accounts = [{ id: 'A', platform: 'facebook', label: 'Nick A', cookies: {}, extra: {} }];
  d.campaigns = [{ id: 'on', name: 'Bật', active: true, accountId: 'A', groups: [], intervalMin: 60, lastRunAt: new Date().toISOString() }, { id: 'off', name: 'Tắt', active: false, accountId: 'A', groups: [] }];
  d.engagements = [{ id: 'e', status: 'running', accountIds: ['A'], comments: ['chào shop'], items: [] }];
  d.jobs = [{ id: 'j', name: 'j', status: 'idle', accountIds: ['A'], schedule: { type: 'interval', everySec: 600 } }] as never;
  const rows = board.board().rows as Record<string, any>[];
  const row = (id: string) => rows.find((r) => r.id === id)!;
  assert.deepEqual(rows.filter((r) => r.kind === 'campaign').map((r) => r.id), ['on']);
  assert.equal(row('e').detail, 'chào shop');
  assert.equal(row('e').account.label, 'Nick A');
  assert.match(row('j').detail, /mỗi 10 phút/);
  assert.equal(board.nextUp()?.id, 'on');
}));

test('link ảnh chụp giữ được trên mọi hệ điều hành', () => {
  assert.equal(media.shotPath(path.join(os.tmpdir(), 'shots', '1-loi.png')), 'shots/1-loi.png');
  assert.equal(media.shotPath(undefined), '');
});

test('video WebM đã lưu thì mở được', async () => {
  const saved = media.saveMediaBuffer(Buffer.from('x'), 'video/webm');
  const server = createServer((req, res) => { if (!serveGeneratedFile(res, req.url!)) res.writeHead(404).end(); });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  try {
    const res = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}${saved.url}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'video/webm');
  } finally { server.close(); }
});

test('lượt đăng nhóm mất tệp ảnh thì tạm dừng và ghi lý do, không lỗi mãi', dbTest(async () => {
  const d = store.getDb();
  d.accounts = [{ id: 'A', platform: 'facebook', label: 'A', cookies: {}, extra: {} }];
  const r: Record<string, any> = { id: 'r', accountId: 'A', status: 'running', format: 'photo', variants: ['hi'], images: ['/media/khong-co.png'], groups: [{ id: 'g1', name: 'G1' }], results: {}, history: [] };
  await rotations.rotationStep(r, { createPost: (async () => assert.fail('không được đăng')) as never });
  assert.equal(r.status, 'paused');
  assert.match(r.history[0].error, /đã bị xoá/);
}));

async function serve(handler: Parameters<typeof createServer>[1], run: (base: string) => Promise<void>) {
  const server = createServer(handler as never);
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  try { await run(`http://127.0.0.1:${(server.address() as { port: number }).port}`); } finally { server.close(); }
}

test('TikTok: thao tác sát nhau thì chờ đủ nhịp, hết lượt ngày thì không gọi', dbTest(() => {
  let hits = 0;
  return serve((_q: unknown, r: any) => { hits++; r.end('{}'); }, async (base) => {
    rate.resetRateState();
    const d = store.getDb();
    d.accounts = [{ id: 'T', platform: 'tiktok', label: 'T', cookies: {}, extra: {} }];
    d.customOps = [{ id: 'doc', platform: 'tiktok', label: 'đọc', method: 'GET', url: `${base}/x`, params: [] }] as never;
    const last = Date.now();
    const gap = rate.RATE_LIMITS.read.minGapMs + rate.jitterFor('T', 'doc', last - 100_000);
    rate.noteAction('T', { action: 'doc', now: last - 100_000 });   // lần trước đã lâu: chạy ngay
    await runOp({ accountId: 'T', opId: 'doc' });
    assert.equal(hits, 1);
    assert.ok(gap > 0);

    rate.resetRateState();
    for (let i = 0; i < rate.RATE_LIMITS.read.dailyCap; i++) rate.noteAction('T', { action: 'doc' });
    const out = await runOp({ accountId: 'T', opId: 'doc' }) as { ok: boolean; error?: string; limit?: boolean };
    assert.equal(out.ok, false);
    assert.equal(out.limit, true);
    assert.match(out.error!, /trong ngày/);
    assert.equal(hits, 1);

    // Vừa thao tác xong: phải chờ nốt phần còn thiếu rồi mới gọi.
    rate.resetRateState();
    const at = Date.now();
    const seeded = at - (rate.RATE_LIMITS.read.minGapMs - 400);
    rate.noteAction('T', { action: 'doc', now: seeded });
    const wait = rate.checkRate('T', { action: 'doc', now: at }).waitMs;
    await runOp({ accountId: 'T', opId: 'doc' });
    assert.ok(Date.now() - at >= wait - 50, `chờ ${Date.now() - at}ms, cần ${wait}ms`);
    assert.equal(hits, 2);
  });
}));

test('cài đặt: số gõ sai thì giữ giá trị cũ, không lưu NaN', dbTest(() => serve((req: any, res: any) => {
  const url = new URL(req.url, 'http://x');
  if (!dispatch(req, res, url.pathname, url)) res.writeHead(404).end();
}, async (base) => {
  const d = store.getDb();
  Object.assign(d.settings, { runDelayMs: 1500, requestTimeoutMs: 20000, maxLogs: 300 });
  const res = await fetch(`${base}/api/settings`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ runDelayMs: 'abc', requestTimeoutMs: 'x', maxLogs: 'y' }) });
  assert.equal(res.status, 200);
  assert.deepEqual([d.settings.runDelayMs, d.settings.requestTimeoutMs, d.settings.maxLogs], [1500, 20000, 300]);
})));
