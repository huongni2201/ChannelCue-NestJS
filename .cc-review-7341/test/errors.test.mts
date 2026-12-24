import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asError } from '../dist/backend/infrastructure/errors.js';

test('asError giữ nguyên lỗi gốc, stack và thông tin tác vụ', () => {
  const original = Object.assign(new Error('limit'), { limit: true, shot: 'a.png' });
  assert.equal(asError(original), original);
  assert.equal(asError(original).shot, 'a.png');
});

test('asError chuẩn hóa giá trị bị throw và chỉ nhận metadata đúng kiểu', () => {
  const cause = { message: 429, status: 429, fatal: 'false', code: 'LIMIT', limit: true };
  const error = asError(cause);
  assert.equal(error.message, '429');
  assert.equal(error.status, 429);
  assert.equal(error.limit, true);
  assert.equal(error.code, 'LIMIT');
  assert.equal(error.fatal, undefined);
  assert.equal(error.cause, cause);
  assert.equal(asError('offline').message, 'offline');
  assert.equal(asError(null).message, 'null');
});
