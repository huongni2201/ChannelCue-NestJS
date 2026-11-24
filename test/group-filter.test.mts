import assert from 'node:assert/strict';
import { test } from 'node:test';

// File thuần của giao diện, Node chạy thẳng .ts (không import gì khác).
const { foldVi, filterGroups, pickRandom } = await import('../apps/dashboard/web/src/lib/group-filter.ts');

test('foldVi: bỏ dấu, đ→d, thường hoá', () => {
  assert.equal(foldVi('Du lịch ĐÀ Nẵng'), 'du lich da nang');
});

test('filterGroups: khớp không dấu/không hoa thường; rỗng thì trả hết', () => {
  const groups = [{ name: 'Du lịch Đà Nẵng' }, { name: 'Săn vé rẻ' }, { name: 'Phượt Hà Giang' }];
  assert.deepEqual(filterGroups(groups, 'da nang').map((g) => g.name), ['Du lịch Đà Nẵng']);
  assert.deepEqual(filterGroups(groups, 'ĐÀ NẴNG').length, 1);
  assert.equal(filterGroups(groups, '').length, 3);
  assert.equal(filterGroups(groups, '   ').length, 3);
  assert.equal(filterGroups(groups, 'khong co').length, 0);
});

test('pickRandom: không lặp, n lớn hơn số có thì trả hết, rand cố định cho kết quả lặp lại', () => {
  const items = Array.from({ length: 100 }, (_, i) => i);
  const a = pickRandom(items, 20);
  assert.equal(a.length, 20);
  assert.equal(new Set(a).size, 20);
  assert.equal(pickRandom([1, 2, 3, 4, 5], 10).length, 5);
  assert.equal(new Set(pickRandom([1, 2, 3, 4, 5], 10)).size, 5);
  assert.deepEqual(pickRandom([], 10), []);
  assert.deepEqual(pickRandom(items, 5, () => 0.5), pickRandom(items, 5, () => 0.5));
  assert.equal(items.length, 100); // không sửa mảng gốc
});
