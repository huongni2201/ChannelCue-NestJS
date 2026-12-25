import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';
import { startMainServer } from './helpers/main-server.mts';

const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { Inbox } = await import('../dist/backend/modules/chat-hub/domain/inbox.mjs');
const { WebChat } = await import('../dist/backend/modules/chat-hub/channels/web-chat.mjs');

const VISITOR = 'a1b2c3d4e5f6a7b8c9d0';
const channel = (inbox: InstanceType<typeof Inbox>, reply: (...args: any[]) => Promise<unknown> = async () => null) =>
  new WebChat({ inbox, replyEngine: { reply } as never, reportError: () => {} });

test('khung chat web: khởi động lại app khách vẫn đọc được câu trả lời của bot và nhân viên', withTestDb(async () => {
  const inbox = new Inbox(await openDatabase());
  await inbox.recordMessage('web', VISITOR, { role: 'customer', text: 'còn hàng không' });
  await inbox.recordMessage('web', VISITOR, { role: 'bot', text: 'Dạ còn ạ https://shop.test/ao.png' });
  await inbox.recordMessage('web', VISITOR, { role: 'staff', text: 'Em gửi thêm ạ' });
  await inbox.addNote(`web:${VISITOR}`, 'ghi chú nội bộ', 'Chủ shop');
  await inbox.recordMessage('web', 'khachkhac0000000000', { role: 'bot', text: 'của người khác' });

  const seen = await channel(inbox).pollMessages(VISITOR, 0);   // đối tượng mới = app vừa mở lại
  assert.deepEqual(seen.map((t) => [t.text, t.image]), [['Dạ còn ạ', ['https://shop.test/ao.png']], ['Em gửi thêm ạ', []]]);
  assert.deepEqual((await channel(inbox).pollMessages(VISITOR, seen[0].id)).map((t) => t.text), ['Em gửi thêm ạ']);
}));

test('khung chat web: cùng mã tin chỉ trả lời một lần, kể cả sau khi khởi động lại', withTestDb(async () => {
  const inbox = new Inbox(await openDatabase());
  const asked: string[] = [];
  const reply = async (_c: string, _id: string, text: string) => { asked.push(text); return null; };
  await channel(inbox, reply).receive(VISITOR, 'giá?', undefined, 'msg00000001');
  await channel(inbox, reply).receive(VISITOR, 'giá?', undefined, 'msg00000001');
  await channel(inbox, reply).receive(VISITOR, 'giá?', undefined, 'msg00000002');
  await channel(inbox, reply).receive(VISITOR, 'widget cũ không gửi mã');
  await channel(inbox, reply).receive(VISITOR, 'widget cũ không gửi mã');
  assert.deepEqual(asked, ['giá?', 'giá?', 'widget cũ không gửi mã', 'widget cũ không gửi mã']);
}));

test('POST /web/messages gửi lại cùng mã tin chỉ vào hộp thư một lần', withTestDb(async (schema) => {
  const { base, close } = await startMainServer(schema, { enabled: false });
  const chat = base + '/chat-hub';
  const send = () => fetch(chat + '/web/messages', { method: 'POST', body: JSON.stringify({ code: VISITOR, text: 'xin chào', id: 'msg00000001' }) });
  try {
    assert.equal((await send()).status, 200);
    assert.equal((await send()).status, 200);
    let messages: unknown[] = [];
    for (let i = 0; i < 40 && !messages.length; i++) {
      await new Promise((done) => setTimeout(done, 50));
      messages = ((await (await fetch(chat + `/api/inbox/messages?key=web:${VISITOR}`)).json()) as { messages: unknown[] }).messages;
    }
    await new Promise((done) => setTimeout(done, 200));
    messages = ((await (await fetch(chat + `/api/inbox/messages?key=web:${VISITOR}`)).json()) as { messages: unknown[] }).messages;
    assert.equal(messages.length, 1);
  } finally { await close(); }
}));
