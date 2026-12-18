import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ANGLES, angleUserPrompt, anglesSchema } from '../dist/backend/modules/video-studio/angles.mjs';

test('anglesSchema: từ chối góc lạ và mảng rỗng', () => {
  assert.equal(anglesSchema.safeParse({ scripts: [] }).success, false);
  assert.equal(anglesSchema.safeParse({ scripts: [{ angle: 'x', hook: 'a', body: 'b', cta: 'c' }] }).success, false);
  const ok = anglesSchema.safeParse({ scripts: [{ angle: 'review', hook: 'a', body: 'b', cta: 'c' }] });
  assert.equal(ok.success, true);
  assert.equal(ANGLES.review, 'Review thật');
});

test('angleUserPrompt: có tên, giá, nhãn từng góc, thời lượng và câu cấm bịa', () => {
  const s = angleUserPrompt(
    { title: 'Kem X', price: 199000, currency: 'VND', description: 'SPF50', images: [], rating: 4.8, reviewCount: 120, url: 'u' },
    ['review', 'deal'],
    30,
  );
  for (const part of ['Kem X', '199.000', 'Review thật', 'Săn deal', '30 giây', 'Không bịa đánh giá']) {
    assert.ok(s.includes(part), part);
  }
  assert.equal(s.includes('So sánh'), false);
});
