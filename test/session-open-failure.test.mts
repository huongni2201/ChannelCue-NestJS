// Mở phiên hỏng sau khi Chrome đã chạy: phải đóng Chrome và nhả hồ sơ.
import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { chromium } from 'playwright-core';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-session-open-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import('../dist/backend/infrastructure/store.js');
const { openSession } = await import('../dist/backend/modules/social/social/browser-session.js');
const { profileDir, profileInUse } = await import('../dist/backend/modules/social/accounts/profiles.js');

test('newPage ném lỗi: Chrome được đóng và hồ sơ dùng lại được', async (t) => withTestDb(async () => {
  await store.initializeStore();
  mkdirSync(profileDir('p1'), { recursive: true });
  let closed = 0;
  t.mock.method(chromium, 'launchPersistentContext', async () => ({
    addInitScript: async () => {},
    cookies: async () => [],
    addCookies: async () => {},
    pages: () => [],
    newPage: async () => { throw new Error('Chrome sập'); },
    close: async () => { closed++; },
  }) as never);
  await assert.rejects(openSession({ id: 'a1', platform: 'tiktok', extra: { profileId: 'p1' }, cookies: {} } as never), /Chrome sập/);
  assert.equal(closed, 1);
  assert.equal(profileInUse('p1'), false);
  await store.flushDb();
})());

const { openAccountBrowser } = await import('../dist/backend/modules/social/accounts/login.js');

test('mở trình duyệt của kênh mà newPage lỗi: đóng Chrome xong mới nhả hồ sơ', async (t) => withTestDb(async () => {
  await store.initializeStore();
  store.getDb().accounts = [{ id: 'a2', platform: 'tiktok', label: 'Shop', extra: { profileId: 'p2' }, cookies: {} }];
  const lockedAtClose: boolean[] = [];
  t.mock.method(chromium, 'launchPersistentContext', async () => ({
    once: () => {},
    pages: () => [],
    newPage: async () => { throw new Error('Chrome sập'); },
    close: async () => { lockedAtClose.push(profileInUse('p2')); },
  }) as never);
  await assert.rejects(openAccountBrowser('a2'), /Chrome sập/);
  assert.deepEqual(lockedAtClose, [true]);
  assert.equal(profileInUse('p2'), false);
  await store.flushDb();
})());

const { assertLoggedIn } = await import('../dist/backend/modules/social/social/browser-session.js');

test('assertLoggedIn: hết phiên khi mất cookie c_user hoặc hiện form đăng nhập, dù URL bình thường', async () => {
  const fakePage = ({ url = 'https://www.facebook.com/groups/feed/', loginForm = false, cookies = ['c_user'] }) => ({
    url: () => url,
    context: () => ({ cookies: async () => cookies.map((name) => ({ name, value: '1' })) }),
    locator: () => ({ first: () => ({ isVisible: async () => loginForm }) }),
  }) as never;
  const expired = { message: /phiên đăng nhập đã hết/, fatal: true };
  await assert.rejects(assertLoggedIn(fakePage({ loginForm: true })), expired);
  await assert.rejects(assertLoggedIn(fakePage({ cookies: [] })), expired); // form chưa kịp hiện
  await assertLoggedIn(fakePage({}));
  await assertLoggedIn(fakePage({ url: 'https://www.tiktok.com/', cookies: [] })); // cookie này chỉ của Facebook
});
