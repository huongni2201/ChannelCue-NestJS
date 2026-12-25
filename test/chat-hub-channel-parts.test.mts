// Kênh chat: gửi nhiều phần, tin không đọc được, giờ hoạt động.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { sendImages } = await import('../dist/backend/modules/chat-hub/channels/shared.mjs');
const { normalizeHours, isWithinHours } = await import('../dist/backend/modules/chat-hub/domain/reply-rules.mjs');
const { dueFollowUps } = await import('../dist/backend/modules/chat-hub/domain/drip.mjs');

test('ảnh lỗi sau khi chữ đã đi chỉ ghi lỗi; chưa có gì tới khách thì ném lỗi', async () => {
  const notes: string[] = [];
  const inbox = { recordMessage: async (_c: string, _i: string, m: { text: string }) => { notes.push(m.text); } } as never;
  const fail = async () => { throw new Error('link hỏng'); };
  await sendImages(inbox, () => {}, 'fb', '1', ['u'], true, fail);
  assert.match(notes.join(), /ảnh — link hỏng/);
  await assert.rejects(sendImages(inbox, () => {}, 'fb', '1', ['u'], false, fail), /link hỏng/);
});

test('giờ hoạt động: chuẩn hoá được thì lưu, không thì từ chối', () => {
  assert.equal(normalizeHours('8:00 – 22:00'), '08:00-22:00');
  assert.equal(normalizeHours('8h00-9h30'), '08:00-09:30');
  assert.equal(normalizeHours(''), '');
  for (const bad of ['8-22', '08:00 đến 22:00', '25:00-26:00']) assert.equal(normalizeHours(bad), null, bad);
  assert.equal(isWithinHours('0:00-0:00'), false);
});

test('tin nhắc không gửi vào cuộc nhóm', () => {
  const now = Date.now();
  const conv = { channel: 'telegram', contactId: '1', tags: ['t'], resolved: false, takeoverUntil: 0, lastCustomerAt: null, lastOutboundAt: now - 3_600_000 };
  const due = dueFollowUps([{ ...conv, key: 'a', kind: 'group' }, { ...conv, key: 'b', kind: '' }], [{ id: 'r', tagId: 't', afterMinutes: 1, text: 'x', active: true }] as never, new Set(), now);
  assert.deepEqual(due.map((d: { key: string }) => d.key), ['b']);
});
