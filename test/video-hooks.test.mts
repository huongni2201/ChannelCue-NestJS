import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clampVariantCount, hooksSchema, withHook } from '../dist/backend/modules/video-studio/hook-variants.mjs';

const scenes = [
  { id: 's0', duration: 3, narration: 'cũ', mediaType: 'image', mediaFileName: 'a.png' },
  { id: 's1', duration: 4, narration: 'thân', mediaType: 'image' },
];

test('withHook: thay lời cảnh đầu, bỏ duration cảnh đầu, giữ nguyên cảnh khác, không sửa mảng gốc', () => {
  const out = withHook(scenes, { text: 'Đừng mua kem chống nắng khi chưa xem cái này', title: 'ĐỪNG MUA VỘI' });
  assert.equal(out[0].narration, 'Đừng mua kem chống nắng khi chưa xem cái này');
  assert.equal(out[0].duration, undefined);
  assert.deepEqual(out[1], scenes[1]);
  assert.equal(scenes[0].narration, 'cũ');
});

test('clampVariantCount', () => {
  assert.deepEqual([clampVariantCount(1), clampVariantCount(99), clampVariantCount('x')], [3, 10, 5]);
});

test('hooksSchema: title dài hơn 40 ký tự bị từ chối', () => {
  assert.equal(hooksSchema.safeParse({ hooks: [{ text: 'a', title: 'x'.repeat(41) }] }).success, false);
  assert.equal(hooksSchema.safeParse({ hooks: [{ text: 'Đừng mua vội', title: 'ĐỪNG MUA VỘI' }] }).success, true);
});
