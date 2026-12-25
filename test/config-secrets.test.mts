// Token kênh và khoá API không được nằm dạng chữ thường trong config.json.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

process.env.CHANNELCUE_SECRET_KEY = 'khoa-gia-cho-test';
const { ConfigStore } = await import('../dist/backend/modules/chat-hub/config.mjs');
const { listConnectedFacebookPages } = await import('../dist/backend/modules/chat-hub/public-api.mjs');

const temp = (run: (file: string) => void) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'kenh-secret-'));
  try { run(path.join(dir, 'config.json')); } finally { rmSync(dir, { recursive: true, force: true }); }
};
const plain = {
  apiKey: 'bi-mat-api',
  facebook: { appSecret: 'bi-mat-app', verifyToken: 'bi-mat-verify', pages: [{ id: '1', name: 'Shop', token: 'bi-mat-page' }] },
  telegram: { token: 'bi-mat-tele' },
  zaloOA: { secretKey: 'bi-mat-oa', accessToken: 'bi-mat-access', refreshToken: 'bi-mat-refresh' },
  publishing: { bufferKey: 'bi-mat-buffer', wordpress: [{ id: 'w', url: 'https://x.test', user: 'u', appPassword: 'bi-mat-wp' }] },
};

test('tệp cũ chữ thường được mã hoá ngay khi nạp, app vẫn đọc ra giá trị thật', () => temp((file) => {
  writeFileSync(file, JSON.stringify(plain));
  const cfg = new ConfigStore(file, {}).get();
  assert.doesNotMatch(readFileSync(file, 'utf8'), /bi-mat/);
  assert.equal(cfg.telegram.token, 'bi-mat-tele');
  const again = new ConfigStore(file, {}).get();
  assert.equal(again.facebook.pages[0].token, 'bi-mat-page');
  assert.equal(again.publishing.wordpress[0].appPassword, 'bi-mat-wp');
  assert.equal(again.zaloOA.refreshToken, 'bi-mat-refresh');
  assert.deepEqual(listConnectedFacebookPages(file), [{ id: '1', name: 'Shop', token: 'bi-mat-page' }]);
}));

test('không giải được (khoá máy khác): bỏ trống để nhập lại, giữ bản gốc bên cạnh', () => temp((file) => {
  writeFileSync(file, JSON.stringify({ telegram: { token: 'enc1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' } }));
  const cfg = new ConfigStore(file, {}).get();
  assert.equal(cfg.telegram.token, '');
  assert.ok(existsSync(`${file}.undecryptable`));
  assert.match(readFileSync(`${file}.undecryptable`, 'utf8'), /enc1:AAAA/);
}));
