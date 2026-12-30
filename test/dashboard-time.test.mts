import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dateTime, fullDate, shortDate, shortDateTime, timeOfDay } from '../frontend/src/shared/lib/time.ts';

test('ngày giờ trên dashboard dùng một kiểu', () => {
  const at = new Date(2026, 0, 5, 9, 7).toISOString();
  assert.deepEqual([dateTime(at), shortDateTime(at), fullDate(at), shortDate(at), timeOfDay(at)],
    ['09:07 05/01/2026', '09:07 05/01', '05/01/2026', '05/01', '09:07']);
});

test('thiếu hoặc sai ngày thì hiện gạch ngang', () => {
  for (const bad of [undefined, null, '', 0, 'không phải ngày']) assert.equal(dateTime(bad), '—');
});
