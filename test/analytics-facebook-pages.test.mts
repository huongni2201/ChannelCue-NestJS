import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { listFacebookPages, publicPages } from '../dist/backend/modules/social/analytics/facebook-pages.js';
import { redact } from '../dist/backend/modules/social/analytics/facebook-parse.js';

async function withConfig(content: string | null, fn: (file: string) => Promise<void> | void) {
  const dir = await mkdtemp(path.join(tmpdir(), 'an-fbcfg-'));
  const file = path.join(dir, 'cau-hinh.json');
  try { if (content !== null) await writeFile(file, content); await fn(file); } finally { await rm(dir, { recursive: true, force: true }); }
}

test('listFacebookPages chỉ lấy Page có id và token; tên lấy từ `name` (chat-hub ghi khoá này), rồi `ten`, rồi id', () => withConfig(JSON.stringify({
  facebook: { pages: [{ id: '111', name: 'Shop A', token: 'EAAB-secret-1' }, { id: '222', token: 'EAAB-secret-2' }, { id: '444', ten: 'Tên cũ', token: 'EAAB-secret-4' }, { id: '333', name: 'Thiếu token' }, { name: 'Thiếu id', token: 'x' }] },
}), (file) => {
  assert.deepEqual(listFacebookPages(file), [
    { id: '111', name: 'Shop A', token: 'EAAB-secret-1' }, { id: '222', name: '222', token: 'EAAB-secret-2' }, { id: '444', name: 'Tên cũ', token: 'EAAB-secret-4' }]);
}));

test('listFacebookPages trả [] khi file không tồn tại, JSON hỏng, hoặc chưa nối Page', async () => {
  await withConfig(null, (file) => assert.deepEqual(listFacebookPages(file), []));
  await withConfig('{ không phải json', (file) => assert.deepEqual(listFacebookPages(file), []));
  await withConfig('{}', (file) => assert.deepEqual(listFacebookPages(file), []));
  await withConfig(JSON.stringify({ facebook: { pages: [] } }), (file) => assert.deepEqual(listFacebookPages(file), []));
});

test('publicPages bỏ khoá token', () => {
  const out = publicPages([{ id: '1', name: 'A', token: 'EAAB-secret' }]);
  assert.deepEqual(out, [{ id: '1', name: 'A' }]);
  assert.ok(!JSON.stringify(out).includes('EAAB-secret'));
});

test('redact che token và access_token trong URL của thông báo lỗi', () => {
  const msg = 'Request failed: https://graph.facebook.com/v27.0/1/insights?metric=x&access_token=EAAB123456789&since=1 (token EAAB123456789)';
  const out = redact(msg, ['EAAB123456789']);
  assert.ok(!out.includes('EAAB123456789'));
  assert.match(out, /\[đã ẩn\]/);
  assert.match(out, /since=1/);
});

test('redact không động tới chuỗi ngắn (dưới 8 ký tự) để khỏi cắt nhầm chữ thường', () => {
  assert.equal(redact('lỗi abc', ['abc']), 'lỗi abc');
});
