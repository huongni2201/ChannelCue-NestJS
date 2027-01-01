// Kênh chat: gửi nhiều phần, tin không đọc được, giờ hoạt động.
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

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

const { http } = await import('../dist/backend/modules/chat-hub/lib/http.mjs');
const { FacebookPage } = await import('../dist/backend/modules/chat-hub/channels/facebook-page.mjs');
const { ZaloOA } = await import('../dist/backend/modules/chat-hub/channels/zalo-oa.mjs');
const { Telegram } = await import('../dist/backend/modules/chat-hub/channels/telegram.mjs');

const longText = Array.from({ length: 900 }, (_, i) => `từ${i}`).join(' ') + ' HẾT';
const config = { facebook: { pages: [{ id: 'p', name: 'Shop', token: 't' }] }, zaloOA: { accessToken: 't' }, telegram: { token: 't' } };
const deps = { replyEngine: {}, inbox: {}, reportError: () => {}, getConfig: () => config, patchConfig: () => {} } as never;
type Post = (url: string, body: any) => Promise<{ status: number; data: unknown }>;
const withPost = async (post: Post, fn: () => Promise<void>) => {
  mock.method(http, 'post', post as never);
  try { await fn(); } finally { mock.restoreAll(); }
};

for (const [name, contact, limit, make] of [
  ['Fanpage', 'p:1', 2000, () => new FacebookPage(deps)],
  ['Zalo OA', '1', 2000, () => new ZaloOA(deps)],
  ['Telegram', '1', 4096, () => new Telegram(deps)],
] as const) {
  const textOf = (body: any): string => body.message?.text ?? body.text;

  test(`${name}: tin dài đi đủ chữ, mỗi phần không quá ${limit} ký tự`, async () => {
    const parts: string[] = [];
    await withPost(async (_url, body) => { parts.push(textOf(body)); return { status: 200, data: { ok: true, error: 0 } }; },
      () => make().send(contact, longText));
    assert.ok(parts.length > 1);
    assert.ok(parts.every((p) => p.length <= limit));
    assert.equal(parts.join(' '), longText);
  });

  test(`${name}: phần đầu đã tới khách mà phần sau lỗi thì báo chưa rõ, để không tự gửi lại`, async () => {
    let calls = 0;
    await withPost(async () => ++calls === 1 ? { status: 200, data: { ok: true, error: 0 } } : { status: 400, data: { ok: false, error: -1, description: 'hỏng' } },
      () => assert.rejects(make().send(contact, longText), (e: Error & { unsure?: boolean }) => e.unsure === true && /Đã gửi 1\/\d+ phần/.test(e.message)));
  });
}

test('cắt tin: không tách đôi biểu tượng cảm xúc, chữ liền vẫn đi đủ', async () => {
  const { splitText } = await import('../dist/backend/modules/chat-hub/channels/shared.mjs');
  const text = 'a' + '😀'.repeat(20);
  const parts = splitText(text, 10);
  assert.equal(parts.join(''), text);
  assert.ok(parts.every((p: string) => p.length <= 10 && p.isWellFormed()));
  assert.deepEqual(splitText('ngắn', 10), ['ngắn']);
});
