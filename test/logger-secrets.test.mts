import assert from 'node:assert/strict';
import { test } from 'node:test';
import { redact, sanitizeUrl, writeLog } from '../dist/backend/infrastructure/logger.js';

test('message cũng được lọc bí mật trong URL', () => {
  const entry = writeLog('error', 'gọi https://a.test/x?access_token=FAKE-1&ok=1 lỗi');
  assert.equal(entry?.message, 'gọi https://a.test/x?access_token=[ẩn]&ok=1 lỗi');
});

test('lọc client_secret, fb_exchange_token và refresh_token trên URL', () => {
  assert.equal(
    sanitizeUrl('https://a.test/o?client_secret=FAKE-1&fb_exchange_token=FAKE-2&refresh_token=FAKE-3&id=9'),
    'https://a.test/o?client_secret=[ẩn]&fb_exchange_token=[ẩn]&refresh_token=[ẩn]&id=9');
});

test('object sâu quá giới hạn bị thay bằng […] thay vì ghi nguyên', () => {
  const deep = { a: { b: { c: { d: { e: { token: 'FAKE-DEEP', note: 'x' } } } } }, n: { a: { b: { c: { d: 5 } } } } };
  const out = JSON.stringify(redact(deep));
  assert.ok(!out.includes('FAKE-DEEP'), out);
  assert.ok(out.includes('[…]'), out);
  assert.ok(out.includes('"d":5'), out);
  const error = Object.assign(new Error('x'), { stack: 'Error: https://a.test/?token=FAKE-STACK' });
  assert.ok(!JSON.stringify(redact({ error })).includes('FAKE-STACK'));
});
