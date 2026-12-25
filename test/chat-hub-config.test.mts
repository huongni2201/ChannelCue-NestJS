import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const { ConfigStore, publicConfig, keepIfMasked } = await import('../dist/backend/modules/chat-hub/config.mjs');

const tempFile = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'kenh-config-'));
  return { dir, file: path.join(dir, 'config.json') };
};

test('ConfigStore sinh bí mật còn thiếu, ghi chmod 0600 và giữ ổn định ở lần nạp sau', () => {
  const { dir, file } = tempFile();
  try {
    const first = new ConfigStore(file, {}).get();
    for (const key of ['sheetSecret', 'ownerCode']) assert.ok(first[key], key);
    assert.ok(first.woocommerce.secret);
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
    const second = new ConfigStore(file, {}).get();
    assert.equal(first.password, undefined);   // không còn mật khẩu đăng nhập
    assert.equal(second.ownerCode, first.ownerCode);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('ConfigStore áp BUFFER_API_KEY (thắng giá trị đã lưu, giữ cấu hình đăng bài khác) và bỏ mật khẩu cũ trong tệp', () => {
  const { dir, file } = tempFile();
  try {
    writeFileSync(file, JSON.stringify({ password: 'stale', publishing: { bufferKey: 'stale', buffer: [{ id: 'c1' }] } }));
    const cfg = new ConfigStore(file, { BUFFER_API_KEY: 'k1' }).get();
    assert.equal(cfg.password, undefined);
    assert.equal(cfg.publishing.bufferKey, 'k1');
    assert.deepEqual(cfg.publishing.buffer, [{ id: 'c1' }]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('khoá cửa nhận Sheet đăng bài: tự sinh, tách khỏi sheetSecret, giữ nguyên và không ra giao diện', () => {
  const { dir, file } = tempFile();
  try {
    const first = new ConfigStore(file, {}).get();
    assert.ok(first.postSheetSecret);
    assert.notEqual(first.postSheetSecret, first.sheetSecret);
    assert.equal(new ConfigStore(file, {}).get().postSheetSecret, first.postSheetSecret);
    assert.equal(publicConfig(first).postSheetSecret, undefined);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('patch ghi atomic, đọc lại được và không để file .tmp', () => {
  const { dir, file } = tempFile();
  try {
    const store = new ConfigStore(file, {});
    store.patch({ persona: 'a' });
    assert.equal(store.get().persona, 'a');
    assert.equal(new ConfigStore(file, {}).get().persona, 'a');
    assert.equal(existsSync(file + '.tmp'), false);
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).persona, 'a');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('publicConfig che bí mật, bỏ password và dangBai', () => {
  const view = publicConfig({
    apiKey: 'abcdefgh', password: 'x', publishing: { telegram: [{ token: 'secret' }] },
    telegram: { token: '123456789' }, zaloOA: { accessToken: 'tok12345' },
    facebook: { appSecret: 'sec98765', pages: [{ id: '1', token: 'pagetoken' }] }, staff: [{ id: 'n', name: 'A', department: 'x', passwordHash: 'hash' }],
  });
  assert.equal(view.password, undefined);
  assert.equal(view.publishing, undefined);
  assert.equal(view.apiKey, '••••efgh');
  assert.equal(view.telegram.token, '••••6789');
  assert.equal(view.zaloOA.accessToken, '••••2345');
  assert.equal(view.facebook.appSecret, '••••8765');
  assert.equal(view.facebook.pages[0].token, '••••oken');
  assert.deepEqual(view.staff, [{ id: 'n', name: 'A', department: 'x' }]);
});

test('keepIfMasked giữ giá trị cũ khi ô còn nguyên ••••xxxx', () => {
  assert.equal(keepIfMasked('••••1234', 'original'), 'original');
  assert.equal(keepIfMasked('moi', 'original'), 'moi');
  assert.equal(keepIfMasked(undefined, 'original'), undefined);
});

