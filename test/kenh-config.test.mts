import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const { ConfigStore, publicConfig, keepIfMasked } = await import('../apps/kenh-chat/dist/config.mjs');

const tempFile = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'kenh-config-'));
  return { dir, file: path.join(dir, 'cau-hinh.json') };
};

test('ConfigStore sinh bí mật còn thiếu, ghi chmod 0600 và giữ ổn định ở lần nạp sau', () => {
  const { dir, file } = tempFile();
  try {
    const first = new ConfigStore(file, {}).get();
    for (const key of ['password', 'sheetSecret', 'ownerCode']) assert.ok(first[key], key);
    assert.ok(first.woocommerce.secret);
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
    const second = new ConfigStore(file, {}).get();
    assert.equal(second.password, first.password);
    assert.equal(second.ownerCode, first.ownerCode);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('ConfigStore áp biến môi trường MAT_KHAU, REVIDAPI_KEY', () => {
  const { dir, file } = tempFile();
  try {
    const cfg = new ConfigStore(file, { MAT_KHAU: 'abc', REVIDAPI_KEY: 'k1' }).get();
    assert.equal(cfg.password, 'abc');
    assert.equal(cfg.apiKey, 'k1');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('patch ghi atomic, đọc lại được và không để file .tmp', () => {
  const { dir, file } = tempFile();
  try {
    const store = new ConfigStore(file, {});
    store.patch({ customDomain: 'a.com' });
    assert.equal(store.get().customDomain, 'a.com');
    assert.equal(new ConfigStore(file, {}).get().customDomain, 'a.com');
    assert.equal(existsSync(file + '.tmp'), false);
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).customDomain, 'a.com');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('publicConfig che bí mật, bỏ password và dangBai', () => {
  const view = publicConfig({
    apiKey: 'abcdefgh', password: 'x', dangBai: { telegram: [{ token: 'secret' }] },
    telegram: { token: '123456789' }, zaloOA: { accessToken: 'tok12345' },
    facebook: { appSecret: 'sec98765', pages: [{ id: '1', token: 'pagetoken' }] }, staff: [{ id: 'n', name: 'A', department: 'x', passwordHash: 'hash' }],
  });
  assert.equal(view.password, undefined);
  assert.equal(view.dangBai, undefined);
  assert.equal(view.apiKey, '••••efgh');
  assert.equal(view.telegram.token, '••••6789');
  assert.equal(view.zaloOA.accessToken, '••••2345');
  assert.equal(view.facebook.appSecret, '••••8765');
  assert.equal(view.facebook.pages[0].token, '••••oken');
  assert.deepEqual(view.staff, [{ id: 'n', name: 'A', department: 'x' }]);
});

test('keepIfMasked giữ giá trị cũ khi ô còn nguyên ••••xxxx', () => {
  assert.equal(keepIfMasked('••••1234', 'goc'), 'goc');
  assert.equal(keepIfMasked('moi', 'goc'), 'moi');
  assert.equal(keepIfMasked(undefined, 'goc'), undefined);
});

