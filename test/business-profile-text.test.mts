import assert from 'node:assert/strict';
import { test } from 'node:test';

// Hồ sơ shop trong prompt: có nhãn, không cắt mất điều cấm (audit AI prompt, PROMPT-002, 020, 021).
const { formatBusinessProfile } = await import('../dist/backend/infrastructure/business-profile-text.js');
const { askReplyModel } = await import('../dist/backend/modules/chat-hub/domain/reply-model.mjs');

const profile = { name: 'Shop Mây', industry: 'Thời trang', products: 'Áo thun', audience: 'Nữ 18-35', usp: 'Cotton dày', tone: 'Thân thiện', avoid: 'Hứa giao trong ngày' };

test('mỗi mục có nhãn, điều cấm được gọi là điều cấm', () => {
  assert.equal(formatBusinessProfile(profile), ['Doanh nghiệp: Shop Mây', 'Ngành: Thời trang', 'Sản phẩm/dịch vụ: Áo thun',
    'Khách hàng: Nữ 18-35', 'Điểm khác biệt: Cotton dày', 'Giọng văn: Thân thiện', 'Không được nói hoặc hứa: Hứa giao trong ngày'].join('\n'));
  assert.equal(formatBusinessProfile(null), '');
  assert.equal(formatBusinessProfile({ name: 'A' }), 'Doanh nghiệp: A');
});

test('sản phẩm dài bị cắt, giọng văn và điều cấm còn nguyên', () => {
  const text = formatBusinessProfile({ ...profile, products: 'áo '.repeat(500) }, 600);
  assert.ok(text.length <= 600, String(text.length));
  assert.match(text, /Giọng văn: Thân thiện\nKhông được nói hoặc hứa: Hứa giao trong ngày$/);
  assert.match(text, /Sản phẩm\/dịch vụ: áo [^\n]*…\n/);
});

test('bot Kênh Chat nhận đủ hồ sơ có nhãn', async () => {
  let body: Record<string, unknown> = {};
  await askReplyModel({ config: { persona: 'Xưng em.', businessProfile: profile, model: 'm' }, images: [], channel: 'web', memory: {}, history: [], passages: [], hasKnowledge: false, text: 'chào' },
    async (_c: unknown, _p: string, b: Record<string, unknown>) => { body = b; return { text: 'x', tokens: 0 }; });
  const role = String(body.vai_tro);
  for (const line of ['Khách hàng: Nữ 18-35', 'Điểm khác biệt: Cotton dày', 'Không được nói hoặc hứa: Hứa giao trong ngày']) assert.ok(role.includes(line), line);
});
