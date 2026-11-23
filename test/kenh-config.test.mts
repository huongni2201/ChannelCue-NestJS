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
    for (const key of ['matKhau', 'sheetBiMat', 'maChu']) assert.ok(first[key], key);
    assert.ok(first.woocommerce.biMat);
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
    const second = new ConfigStore(file, {}).get();
    assert.equal(second.matKhau, first.matKhau);
    assert.equal(second.maChu, first.maChu);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('ConfigStore áp biến môi trường MAT_KHAU, REVIDAPI_KEY, WEBHOOK_GOC', () => {
  const { dir, file } = tempFile();
  try {
    const cfg = new ConfigStore(file, { MAT_KHAU: 'abc', REVIDAPI_KEY: 'k1', WEBHOOK_GOC: 'https://bot.example.com/x' }).get();
    assert.equal(cfg.matKhau, 'abc');
    assert.equal(cfg.khoa, 'k1');
    assert.equal(cfg.tenMien, 'bot.example.com');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('patch ghi atomic, đọc lại được và không để file .tmp', () => {
  const { dir, file } = tempFile();
  try {
    const store = new ConfigStore(file, {});
    store.patch({ tenMien: 'a.com' });
    assert.equal(store.get().tenMien, 'a.com');
    assert.equal(new ConfigStore(file, {}).get().tenMien, 'a.com');
    assert.equal(existsSync(file + '.tmp'), false);
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).tenMien, 'a.com');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('publicConfig che bí mật, bỏ matKhau và dangBai', () => {
  const view = publicConfig({
    khoa: 'abcdefgh', matKhau: 'x', dangBai: { telegram: [{ token: 'secret' }] },
    telegram: { token: '123456789' }, zaloOA: { accessToken: 'tok12345' },
    facebook: { appSecret: 'sec98765', trang: [{ id: '1', token: 'pagetoken' }] }, nhanVien: [{ id: 'n', ten: 'A', boPhan: 'x', mk: 'hash' }],
  });
  assert.equal(view.matKhau, undefined);
  assert.equal(view.dangBai, undefined);
  assert.equal(view.khoa, '••••efgh');
  assert.equal(view.telegram.token, '••••6789');
  assert.equal(view.zaloOA.accessToken, '••••2345');
  assert.equal(view.facebook.appSecret, '••••8765');
  assert.equal(view.facebook.trang[0].token, '••••oken');
  assert.deepEqual(view.nhanVien, [{ id: 'n', ten: 'A', boPhan: 'x' }]);
});

test('keepIfMasked giữ giá trị cũ khi ô còn nguyên ••••xxxx', () => {
  assert.equal(keepIfMasked('••••1234', 'goc'), 'goc');
  assert.equal(keepIfMasked('moi', 'goc'), 'moi');
  assert.equal(keepIfMasked(undefined, 'goc'), undefined);
});
