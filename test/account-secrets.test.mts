// Phản hồi tài khoản không mang token, khoá phiên hay mật khẩu proxy ra giao diện.
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-account-secrets-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import('../dist/backend/infrastructure/store.js');
const { updateAccount, listAccounts } = await import('../dist/backend/modules/social/accounts/accounts.js');

test('sửa và liệt kê tài khoản: không lộ bí mật, proxy che vẫn giữ mật khẩu cũ', withTestDb(async () => {
  await store.initializeStore();
  store.getDb().accounts = [{ id: 'a1', platform: 'facebook', label: 'A', cookies: { xs: 'cookiegia' }, proxy: 'http://user:matkhau@proxy.test:8080', extra: { accessToken: 'token-gia-123' } }] as never;
  const out = updateAccount('a1', { proxy: 'http://***@proxy2.test:9090' });
  const shown = JSON.stringify([out, listAccounts()]);
  assert.doesNotMatch(shown, /token-gia-123|matkhau|cookiegia/);
  assert.equal(store.getDb().accounts[0].proxy, 'http://user:matkhau@proxy2.test:9090');
  await store.flushDb();
}));
