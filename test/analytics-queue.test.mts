import assert from 'node:assert/strict';
import { test } from 'node:test';
import { query } from '../dist/backend/infrastructure/db.js';
import { drain, getTask, registerHandler } from '../dist/backend/modules/social/queue/task-queue.js';
import { dueAccounts, requestFacebookSync, requestSync, runFacebookSync, runSync } from '../dist/backend/modules/social/analytics/index.js';
import { NotLoggedInError } from '../dist/backend/modules/social/analytics/tiktok-sync.js';
import { getSummary } from '../dist/backend/modules/social/analytics/store.js';
import { withTestDb } from './helpers/db.mts';

const tiktok = { id: 'acc1', platform: 'tiktok' };
const lookup = (id: string) => (id === 'acc1' ? tiktok : id === 'fb1' ? { id: 'fb1', platform: 'facebook' } : null);
const HOUR = 3600e3;

test('dueAccounts: chưa từng ok hoặc ok quá 20 giờ thì tới hạn', () => {
  const now = new Date('2026-11-25T12:00:00Z');
  const ago = (h: number) => new Date(now.getTime() - h * HOUR).toISOString();
  assert.deepEqual(dueAccounts([{ id: 'a' }, { id: 'b' }, { id: 'c' }], { b: ago(1), c: ago(25) }, now), ['a', 'c']);
  assert.deepEqual(dueAccounts([{ id: 'b' }], { b: ago(5) }, now, 4 * HOUR), ['b']);
});

test('dueAccounts: kênh chưa đăng nhập thì chưa tới hạn', () => {
  const accounts = [{ id: 'a', extraKeys: ['pendingLogin', 'profileId'] }, { id: 'b', extraKeys: ['profileId'] }];
  assert.deepEqual(dueAccounts(accounts, {}, new Date()), ['b']);
});

test('requestSync hai lần liên tiếp chỉ tạo một việc', withTestDb(async () => {
  const a = await requestSync('acc1', 'human', lookup);
  const b = await requestSync('acc1', 'human', lookup);
  assert.equal(a.id, b.id);
  assert.equal(a.kind, 'tiktok.analytics.sync');
  assert.equal(a.accountId, 'acc1');
  assert.equal(a.platform, 'tiktok');
  assert.equal(a.maxAttempts, 2);
  const n = Number((await query<{ n: string }>(`SELECT count(*) AS n FROM cc_tasks WHERE kind = 'tiktok.analytics.sync'`)).rows[0].n);
  assert.equal(n, 1);
}));

test('requestSync từ chối tài khoản không phải TikTok hoặc không tồn tại', withTestDb(async () => {
  await assert.rejects(requestSync('fb1', 'human', lookup), /Không phải tài khoản TikTok/);
  await assert.rejects(requestSync('zzz', 'human', lookup), /Không tìm thấy tài khoản/);
}));

test('runSync gặp NotLoggedInError: ghi lỗi vào an_import, việc không retry', withTestDb(async () => {
  const deps = { getAccount: lookup, syncTikTok: async () => { throw new NotLoggedInError(); } };
  registerHandler('tiktok.analytics.sync', (task) => runSync(task, deps));
  const t = await requestSync('acc1', 'human', lookup);

  const { results: [r] } = await drain({ max: 1 });
  assert.equal(r.ok, false);
  const done = await getTask(t.id);
  assert.equal(done?.attempts, 1, 'không retry khi chưa đăng nhập');
  assert.notEqual(done?.status, 'queued');
  assert.match(done?.error ?? '', /Chưa đăng nhập TikTok/);

  const s = await getSummary('tiktok', 'acc1', 0);
  assert.equal(s.lastImport?.ok, false);
  assert.match(s.lastImport?.error ?? '', /Chưa đăng nhập TikTok/);
}));

test('runSync thành công trả số dòng và số file', withTestDb(async () => {
  const deps = { getAccount: lookup, syncTikTok: async () => ({ rows: 12, files: 7 }) };
  const t = await requestSync('acc1', 'schedule', lookup);
  assert.deepEqual(await runSync(t, deps), { ok: true, result: { rows: 12, files: 7 } });
}));

test('runSync chỉ ghi lỗi vào an_import khi lỗi đã là kết quả cuối (hết lượt hoặc không retry)', withTestDb(async () => {
  const boom = { getAccount: lookup, syncTikTok: async () => { throw new Error('mạng chập chờn'); } };
  const final = { getAccount: lookup, syncTikTok: async () => { throw new NotLoggedInError(); } };
  const lastImport = async () => (await getSummary('tiktok', 'acc1', 0)).lastImport;

  await assert.rejects(runSync({ accountId: 'acc1', attempts: 1, maxAttempts: 2 }, boom), /mạng chập chờn/);
  assert.equal(await lastImport(), null, 'lần thử đầu còn retry thì chưa báo lỗi');

  await assert.rejects(runSync({ accountId: 'acc1', attempts: 1, maxAttempts: 2 }, final), /Chưa đăng nhập/);
  assert.equal((await lastImport())?.ok, false, 'lỗi không retry thì báo ngay');

  await query(`DELETE FROM an_import`);
  await assert.rejects(runSync({ accountId: 'acc1', attempts: 2, maxAttempts: 2 }, boom), /mạng chập chờn/);
  assert.equal((await lastImport())?.ok, false, 'hết lượt thì báo');
}));

// ---- Facebook ----
const FB_TOKEN = 'EAABsecrettoken123456';
const fbPages = () => [{ id: 'p1', name: 'Shop A', token: FB_TOKEN }, { id: 'p2', name: 'Shop B', token: 'EAABsecrettoken999999' }];

test('requestFacebookSync hai lần chỉ một việc; hai Page là hai việc; Page lạ bị từ chối', withTestDb(async () => {
  const a = await requestFacebookSync('p1', 'human', fbPages);
  const b = await requestFacebookSync('p1', 'human', fbPages);
  const c = await requestFacebookSync('p2', 'schedule', fbPages);
  assert.equal(a.id, b.id);
  assert.notEqual(a.id, c.id);
  assert.deepEqual([a.kind, a.platform, a.accountId, a.maxAttempts], ['facebook.analytics.sync', 'facebook', 'p1', 2]);
  await assert.rejects(requestFacebookSync('zzz', 'human', fbPages), /Không tìm thấy Page/);
}));

test('runFacebookSync thành công trả số dòng; Page đã bị gỡ thì lỗi không retry', withTestDb(async () => {
  const ok = { pages: fbPages, syncFacebook: async () => ({ rows: 9, warnings: [] }) };
  assert.deepEqual(await runFacebookSync({ accountId: 'p1' }, ok), { ok: true, result: { rows: 9, warnings: [] } });
  await assert.rejects(runFacebookSync({ accountId: 'gone', attempts: 1, maxAttempts: 2 }, ok), (e: Error & { retryable?: boolean }) => /Không tìm thấy Page/.test(e.message) && e.retryable === false);
}));

test('runFacebookSync: lỗi cuối ghi vào an_import đã che token; lần thử đầu còn retry thì chưa ghi', withTestDb(async () => {
  const leaky = { pages: fbPages, syncFacebook: async () => { throw new Error(`Graph hỏng ${FB_TOKEN}`); } };
  const lastImport = async () => (await getSummary('facebook', 'p1', 0)).lastImport;

  await assert.rejects(runFacebookSync({ accountId: 'p1', attempts: 1, maxAttempts: 2 }, leaky), (e: Error) => !e.message.includes(FB_TOKEN));
  assert.equal(await lastImport(), null);

  await assert.rejects(runFacebookSync({ accountId: 'p1', attempts: 2, maxAttempts: 2 }, leaky), /Graph hỏng/);
  const li = await lastImport();
  assert.equal(li?.ok, false);
  assert.ok(!li?.error?.includes(FB_TOKEN), 'token lọt vào an_import');
}));

test('dueAccounts dùng được cho Page Facebook (chưa từng ok thì tới hạn)', () => {
  assert.deepEqual(dueAccounts([{ id: 'p1' }, { id: 'p2' }], { p2: new Date().toISOString() }, new Date()), ['p1']);
});
