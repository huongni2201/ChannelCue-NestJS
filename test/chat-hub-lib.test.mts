import assert from 'node:assert/strict';
import { test } from 'node:test';

const { stripDiacritics, foldText } = await import('../backend/chat-hub/dist/lib/text.mjs');
const { isSafeUrl } = await import('../backend/chat-hub/dist/lib/web-content.mjs');

test('stripDiacritics bỏ dấu và đổi đ thành d', () => {
  assert.equal(stripDiacritics("Đường Hà Nội"), "Duong Ha Noi");
  assert.equal(foldText("Đường Hà Nội"), "duong ha noi");
});

test('isSafeUrl chặn mạng nội bộ và giao thức lạ', async () => {
  assert.equal(await isSafeUrl('http://127.0.0.1/x'), false);
  assert.equal(await isSafeUrl('http://10.0.0.5'), false);
  assert.equal(await isSafeUrl('ftp://example.com'), false);
});
