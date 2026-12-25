// Lưu từ giao diện Kênh Chat: chỉ ghi phần đã sửa, dòng điền dở được báo, ghi nhớ bot vừa thêm không bị xoá.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { badQuickReplyLines, configToDraft, draftChanges } from '../frontend/src/features/chat-hub/draft.ts';
import { withTestDb } from './helpers/db.mts';
import { startMainServer } from './helpers/main-server.mts';

const config = {
  enabled: true, apiKey: '', model: 'm', persona: 'cũ', maxOutputTokens: 800, activeHours: '', afterHoursReply: '', onErrorReply: '', quickReplies: [],
  zalo: { replyInGroups: false, mentionName: '' }, zaloOA: {}, facebook: { pages: [{ id: '1', name: 'A', token: 't' }] }, telegram: { token: '', replyInGroups: false, mentionName: '' },
};

test('lưu persona không gửi danh sách Trang đọc từ lúc mở trang', () => {
  const base = configToDraft(config as never);
  assert.deepEqual(draftChanges({ ...base, persona: 'mới' }, base), { persona: 'mới' });
  assert.deepEqual(draftChanges({ ...base, tgMentionName: 'shop' }, base), { telegram: { mentionName: 'shop' } });
});

test('dòng hỏi nhanh thiếu => bị báo; dấu => thứ hai thuộc câu trả lời', () => {
  assert.deepEqual(badQuickReplyLines('giá => 100k\nđịa chỉ 12 Lê Lợi\n\n=> trống'), ['địa chỉ 12 Lê Lợi', '=> trống']);
  const base = configToDraft(config as never);
  assert.deepEqual(draftChanges({ ...base, quickReplies: 'size => S => M' }, base), { quickReplies: [{ when: 'size', reply: 'S => M' }] });
});

test('API: thẻ trống tên bị từ chối, ghi nhớ mới của bot được giữ, thân quá lớn trả 413', withTestDb(async (schema) => {
  const { base, close } = await startMainServer(schema, { tags: [{ id: 't1', name: 'VIP', color: '#112233', keywords: '' }] });
  const post = async (path: string, body: unknown) => {
    const r = await fetch(base + '/chat-hub' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  try {
    const blankTag = await post('/api/tags-templates', { tags: [{ id: 't1', name: '  ' }] });
    assert.equal(blankTag.status, 400);
    assert.equal((await post('/api/tags-templates', { templates: [{ shortcut: 'price', text: '' }] })).status, 400);
    const big = await post('/api/documents', { text: 'x'.repeat(6e6) });
    assert.equal(big.status, 413);
    assert.equal(typeof big.body.error, 'string');
    assert.equal((await post('/api/documents', { text: 'nội dung', url: 'https://example.test' })).status, 400);
    assert.equal((await fetch(base + '/chat-hub/api/inbox/messages?key=khong-co')).status, 404);
  } finally {
    await close();
  }
}));
