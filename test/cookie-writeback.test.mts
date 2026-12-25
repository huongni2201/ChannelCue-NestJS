// Kiểm tra phiên không được ghi đè cookie vừa cập nhật, và không trộn cookie của tên miền lạ.
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-cookie-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import('../dist/backend/infrastructure/store.js');
const { http } = await import('../dist/backend/infrastructure/http.js');
const { checkAccount } = await import('../dist/backend/modules/social/accounts/accounts.js');

const withStore = (fn: () => Promise<void>) => withTestDb(async () => {
  await store.initializeStore();
  const real = http.request;
  try { await fn(); } finally { http.request = real; await store.flushDb(); }
});

test('đăng nhập lại giữa lúc đang kiểm tra: giữ cookie mới, chỉ gộp cookie máy chủ đặt', withStore(async () => {
  const account = { id: 'a1', platform: 'tiktok', label: 'A', cookies: { uid_tt: '1', sessionid: 'stale' } as Record<string, string> };
  store.getDb().accounts = [account];
  http.request = (async () => {
    account.cookies = { uid_tt: '1', sessionid: 'moi' };
    return { status: 200, statusText: 'OK', headers: { 'set-cookie': ['fr=1; path=/'] }, data: Buffer.from('ok') };
  }) as never;
  await checkAccount('a1');
  assert.deepEqual(account.cookies, { uid_tt: '1', sessionid: 'moi', fr: '1' });
}));

test('chuyển hướng sang tên miền lạ: không nhận cookie của nó', withStore(async () => {
  const account = { id: 'a1', platform: 'tiktok', label: 'A', cookies: { uid_tt: '1', sessionid: 'stale' } };
  store.getDb().accounts = [account];
  http.request = (async () => ({ status: 200, statusText: 'OK', headers: { 'set-cookie': ['sid=foreign'] }, data: Buffer.from('ok'), request: { res: { responseUrl: 'https://evil.example/x' } } })) as never;
  await checkAccount('a1');
  assert.deepEqual(account.cookies, { uid_tt: '1', sessionid: 'stale' });
}));
