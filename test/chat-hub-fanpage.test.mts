import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { mock, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

// Fanpage: ai đang trả lời khách, bot được gửi gì, và trạng thái token. Mọi gọi Graph đều là giả.
const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { Inbox } = await import('../dist/backend/modules/chat-hub/domain/inbox.mjs');
const { ReplyEngine } = await import('../dist/backend/modules/chat-hub/domain/reply-engine.mjs');
const { FacebookPage } = await import('../dist/backend/modules/chat-hub/channels/facebook-page.mjs');
const { http } = await import('../dist/backend/modules/chat-hub/lib/http.mjs');
const { ChannelRegistry } = await import('../dist/backend/modules/chat-hub/channels/registry.mjs');
const { openIncoming } = await import('../dist/backend/modules/chat-hub/domain/incoming.mjs');

type Body = { messaging_type: string; tag?: string; message: { text?: string; metadata?: string } };

/** Trang "p1" nối hộp thư và ReplyEngine thật trên DB tạm; `graph` đóng vai Send API. */
async function shop() {
  const inbox = new Inbox(await openDatabase());
  const config = { enabled: true, apiKey: 'k', facebook: { pages: [{ id: 'p1', name: 'Shop', token: 't' }] } };
  const engine = new ReplyEngine({
    getConfig: () => config, patchConfig: () => {}, inbox, logEvent: () => {},
    knowledgeBase: { search: async () => [], list: async () => [] }, tickets: {},
  } as never);
  engine.quietMs = 0;
  const calls = { ai: 0, sent: [] as Body[], errors: [] as string[] };
  engine.callApi = async () => { calls.ai++; return { text: 'Dạ shop đây ạ', tokens: 1 } as never; };
  const graph = { answer: async (_body: Body): Promise<{ status: number; data: unknown }> => ({ status: 200, data: { message_id: 'm' } }) };
  mock.method(http, 'post', async (_url: string, body: Body) => { calls.sent.push(body); return graph.answer(body); });
  mock.method(http, 'get', async () => ({ status: 200, data: {} }));
  const page = new FacebookPage({ replyEngine: engine, inbox, getConfig: () => config, reportError: (_c: string, e: string) => void calls.errors.push(e) });
  let mid = 0;
  const event = (kind: 'messaging' | 'standby', m: Record<string, unknown>) => page.handleWebhook({ entry: [{ id: 'p1', [kind]: [m] }] });
  return {
    page, inbox, config, calls, graph, engine,
    customer: (psid: string, text = 'Chào shop', kind: 'messaging' | 'standby' = 'messaging', timestamp = Date.now()) =>
      event(kind, { sender: { id: psid }, recipient: { id: 'p1' }, timestamp, message: { mid: `c${mid++}`, text } }),
    echo: (psid: string, message: Record<string, unknown>, kind: 'messaging' | 'standby' = 'messaging', timestamp?: number) =>
      event(kind, { sender: { id: 'p1' }, recipient: { id: psid }, timestamp, message: { mid: `e${mid++}`, is_echo: true, ...message } }),
    roles: async (psid: string) => (await inbox.listMessages(`fb:p1:${psid}`)).map((m: { role: string }) => m.role),
  };
}

const fanpage = (fn: () => Promise<void>) => withTestDb(async () => {
  try { await fn(); } finally { mock.restoreAll(); }
});

test('CB-02: tin vọng của chính app không làm bot im, kể cả khi vọng về trước lúc lệnh gửi trả xong', fanpage(async () => {
  const s = await shop();
  s.graph.answer = async (body) => {
    await s.echo('a', { app_id: '999', ...body.message });
    return { status: 200, data: {} };
  };
  await s.customer('a');
  await s.customer('a', 'Shop mở cửa chứ');
  assert.equal(s.calls.ai, 2);
  assert.deepEqual(await s.roles('a'), ['customer', 'bot', 'customer', 'bot']);
}));

test('CB-02: tin vọng từ hộp thư Trang, app khác hoặc không có app_id đều là người khác trả lời → bot im', fanpage(async () => {
  const s = await shop();
  const echoes = {
    pageInbox: { app_id: 26390203743090, text: 'Dạ để em báo giá' },
    differentApp: { app_id: 555, text: 'Bot khác đây', metadata: 'botcake' },
    missingAppId: { text: 'Em trả lời tay' },
    filesOnly: { app_id: 26390203743090, attachments: [{ type: 'file', payload: { url: 'https://cdn.test/a.pdf' } }] },
  };
  for (const [psid, message] of Object.entries(echoes)) {
    await s.echo(psid, message);
    await s.customer(psid);
    assert.deepEqual(await s.roles(psid), ['staff', 'customer'], psid);
  }
  assert.equal(s.calls.ai, 0);
}));

test('CB-03: app khác trả lời thì bot im và lịch sử có câu đó', fanpage(async () => {
  const s = await shop();
  await s.echo('a', { app_id: 555, text: 'Bot khác: giá 100k' });
  await s.customer('a', 'Ok shop');
  assert.equal(s.calls.ai, 0);
  assert.deepEqual((await s.inbox.listMessages('fb:p1:a')).map((m: { text: string }) => m.text), ['Bot khác: giá 100k', 'Ok shop']);
}));

test('CB-03: sự kiện standby được ghi vào lịch sử nhưng không bao giờ trả lời', fanpage(async () => {
  const s = await shop();
  await s.customer('a', 'Còn hàng không', 'standby');
  assert.deepEqual(await s.roles('a'), ['customer']);
  await s.echo('a', { app_id: 555, text: 'Còn ạ' }, 'standby');
  assert.deepEqual(await s.roles('a'), ['customer', 'staff']);
  assert.equal(s.calls.ai, 0);
  assert.equal(s.calls.sent.length, 0);
}));

test('CB-03: webhook giữ lại sự kiện standby, và đăng ký Trang có xin trường standby', fanpage(async () => {
  const s = await shop();
  await (await s.page.accept({ entry: [{ id: 'p1', standby: [{ sender: { id: 'b' }, recipient: { id: 'p1' }, message: { mid: 's1', text: 'alo' } }] }] }))();
  assert.deepEqual(await s.roles('b'), ['customer']);
  assert.equal(s.calls.ai, 0);
  let fields = '';
  mock.method(http, 'get', async () => ({ status: 200, data: { id: 'p1', name: 'Shop' } }));
  mock.method(http, 'post', async (_u: string, _b: unknown, o: { params: { subscribed_fields: string } }) => { fields = o.params.subscribed_fields; return { status: 200, data: { success: true } }; });
  await s.page.findPage(s.config.facebook.pages[0]);
  assert.ok(fields.split(',').includes('standby'));
}));

const windowClosed = async () => ({ status: 400, data: { error: { code: 10, message: '(#10) Message sent outside of allowed window' } } });

test('CB-04: bot gặp mã 10 chỉ gọi một lần, không dùng HUMAN_AGENT, và báo nhân viên', fanpage(async () => {
  const s = await shop();
  s.graph.answer = windowClosed;
  await s.customer('a');
  assert.deepEqual(s.calls.sent.map((b) => b.messaging_type), ['RESPONSE']);
  assert.deepEqual(await s.roles('a'), ['customer', 'bot', 'error']);
  assert.equal(s.calls.errors.length, 1);
  assert.match(s.calls.errors[0], /Nhân viên trả lời/);
}));

test('CB-04: tin nhắc tự động (drip) không dùng HUMAN_AGENT', fanpage(async () => {
  const s = await shop();
  s.graph.answer = windowClosed;
  await assert.rejects(s.page.send('p1:a', 'Shop nhắc nhẹ ạ'));
  assert.equal(s.calls.sent.length, 1);
}));

test('CB-04: tin nhân viên gõ thì gửi lại lần hai bằng HUMAN_AGENT', fanpage(async () => {
  const s = await shop();
  s.graph.answer = async (b) => (b.tag ? { status: 200, data: {} } : windowClosed());
  await s.page.send('p1:a', 'Em gửi anh báo giá ạ', undefined, true);
  assert.deepEqual(s.calls.sent.map((b) => b.tag ?? b.messaging_type), ['RESPONSE', 'HUMAN_AGENT']);
}));

test('CB-04: chỉ hộp thư và câu chủ trả lời theo vé mới đánh dấu là người gõ', fanpage(async () => {
  const s = await shop();
  const { InboxController } = await import('../dist/backend/modules/chat-hub/http/controllers/inbox.controller.mjs');
  await s.inbox.recordMessage('fb', 'p1:a', { role: 'customer', text: 'alo' });
  const byStaff: unknown[] = [];
  const controller = new InboxController({ inbox: s.inbox, recentSends: new Map(), channels: { get: () => ({ send: async (...a: unknown[]) => { byStaff.push(a[3]); } }) } } as never);
  // @RawHandler đổi chữ ký thành (req, res) như express gọi.
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ key: 'fb:p1:a', text: 'Dạ em đây' }))]), { method: 'POST', headers: {}, url: '/api/inbox/send', socket: {} });
  await (controller.postApiInboxSend as never as (req: unknown, res: unknown) => Promise<void>).call(controller, req, { writeHead: () => {}, end: () => {} });
  const engine = new ReplyEngine({
    getConfig: () => ({ ownerChannel: { channel: 'telegram', contactId: 'text' } }), patchConfig: () => {}, inbox: s.inbox, logEvent: () => {}, knowledgeBase: {},
    tickets: { get: async () => ({ conversation_key: 'fb:p1:a', created_at: Date.now() }), close: async () => {} },
  } as never);
  engine.sendVia = async (...a: unknown[]) => { byStaff.push(a[4]); };
  await engine.reply('telegram', 'text', '#1001 Dạ còn ạ');
  assert.deepEqual(byStaff, [true, true]);
}));

const badToken = { status: 400, data: { error: { code: 190, message: 'Error validating access token' } } };
const good = async () => ({ status: 200, data: { success: true } });

test('CB-06: gửi gặp mã 190 thì trạng thái báo lỗi token tên Trang, gửi được thì xanh lại', fanpage(async () => {
  const s = await shop();
  s.graph.answer = async () => badToken;
  await s.customer('a');
  assert.equal(s.page.status, 'lỗi token: Shop');
  s.graph.answer = good;
  await s.page.send('p1:a', 'alo');
  assert.equal(s.page.status, 'đang chạy');
}));

test('CB-06: kiểm lúc khởi động và đăng ký Trang gặp mã 190 cũng báo lỗi; đăng ký được thì xoá', fanpage(async () => {
  const s = await shop();
  const me = (answer: { status: number; data: unknown }) => mock.method(http, 'get', async () => answer);
  const ok = { status: 200, data: { id: 'p1', name: 'Shop' } };
  me(badToken);
  await s.page.start();
  s.page.stop();
  assert.match(s.page.status, /lỗi/);
  me(ok);
  s.graph.answer = good;
  await s.page.findPage(s.config.facebook.pages[0]);
  assert.equal(s.page.status, 'đang chạy');
  s.graph.answer = async () => badToken;
  await s.page.findPage(s.config.facebook.pages[0]);
  assert.match(s.page.status, /lỗi/);
}));

test('CB-06: lỗi khác 190 (quá 24 giờ, mất mạng) không báo lỗi token', fanpage(async () => {
  const s = await shop();
  s.graph.answer = windowClosed;
  await s.customer('a');
  mock.method(http, 'get', async () => { throw new Error('mất mạng'); });
  await s.page.findPage(s.config.facebook.pages[0]);
  assert.equal(s.page.status, 'đang chạy');
}));

const card = () => readFileSync(path.join(import.meta.dirname, '../frontend/src/features/chat-hub/connections/facebook-card.tsx'), 'utf8');

test('CB-05: thẻ Fanpage không bảo bật `feed`, mà chỉ sang chỗ trả lời bình luận', () => {
  assert.doesNotMatch(card(), /\bfeed\b/);
  assert.match(card(), /Hộp thư → Bình luận/);
});

const INBOX = 26390203743090;
const HOUR = 3600e3;
const takeoverUntil = async (s: Awaited<ReturnType<typeof shop>>, psid: string) => Number((await s.inbox.getConversation(`fb:p1:${psid}`))?.human_takeover_until || 0);

test('CB-02: tin tự động của Meta lúc mở cuộc chat không làm bot im, ghi là tin bot', fanpage(async () => {
  const s = await shop();
  s.engine.quietMs = 100;
  for (const [psid, app] of [['a', INBOX], ['b', 263902037430900]] as const) {
    const at = Date.now();
    const turn = s.customer(psid, 'Chào shop', 'messaging', at);
    while (!(await s.roles(psid)).length) await new Promise(setImmediate);   // tin khách đã lưu, bot đang trong lúc đợi
    await s.echo(psid, { app_id: app, text: 'Cảm ơn bạn đã nhắn tin' }, 'messaging', at + 1500);
    await turn;
    const messages: { role: string; source: string | null }[] = await s.inbox.listMessages(`fb:p1:${psid}`);
    assert.deepEqual(messages.map((m) => m.role), ['customer', 'bot', 'bot'], psid);
    assert.equal(messages[1].source, 'tự động Meta');
    assert.equal(await takeoverUntil(s, psid), 0);
  }
  assert.equal(s.calls.ai, 2);
}));

test('CB-02: khách nhắn dồn hay im nhiều giờ rồi nhắn lại thì tin tự động vẫn không làm bot im', fanpage(async () => {
  const s = await shop();
  const start = Date.now() - 10 * HOUR;
  await s.customer('a', 'Chào', 'messaging', start);
  await s.customer('a', 'Shop ơi', 'messaging', start + 2000);
  await s.echo('a', { app_id: INBOX, text: 'Tin chào tự động' }, 'messaging', start + 3000);
  assert.equal(await takeoverUntil(s, 'a'), 0);
  const back = Date.now();
  await s.customer('a', 'Em quay lại rồi', 'messaging', back);
  await s.echo('a', { app_id: INBOX, text: 'Tin vắng mặt tự động' }, 'messaging', back + 1000);
  assert.equal(await takeoverUntil(s, 'a'), 0);
  assert.equal(s.calls.ai, 3);
}));

test('CB-02: người trả lời sau 1 phút, app khác trả lời nhanh, hay trả lời nhanh giữa cuộc đều làm bot im', fanpage(async () => {
  const s = await shop();
  const at = Date.now() - 2 * 60e3;
  await s.customer('nguoi', 'Chào', 'messaging', at);
  await s.echo('nguoi', { app_id: INBOX, text: 'Em chào anh' }, 'messaging', at + 60e3);
  await s.customer('app', 'Chào', 'messaging', at);
  await s.echo('app', { app_id: 555, text: 'Bot khác' }, 'messaging', at + 1000);
  await s.customer('giua', 'Chào', 'messaging', at);
  await s.customer('giua', 'Giá sao', 'messaging', at + 60e3);
  await s.echo('giua', { app_id: INBOX, text: 'Dạ 100k ạ' }, 'messaging', at + 61e3);
  for (const psid of ['nguoi', 'app', 'giua']) {
    assert.ok(await takeoverUntil(s, psid) > Date.now(), psid);
    assert.equal((await s.roles(psid)).at(-1), 'staff', psid);
  }
}));

test('CB-02: tin vọng gửi lại (cùng mid) bỏ qua, không làm bot im lần nữa', fanpage(async () => {
  const s = await shop();
  const message = { mid: 'trung', app_id: INBOX, text: 'Em trả lời tay' };
  await s.echo('a', message);
  await s.inbox.returnToBot('fb:p1:a');
  await s.echo('a', message);
  assert.deepEqual(await s.roles('a'), ['staff']);
  assert.equal(await takeoverUntil(s, 'a'), 0);
}));

test('CB-02: thời gian bot nghỉ tính từ giờ của tin vọng, tin cũ không rút ngắn lần tiếp quản mới', fanpage(async () => {
  const s = await shop();
  await s.echo('a', { app_id: INBOX, text: 'Gửi trễ' }, 'messaging', Date.now() - 119 * 60e3);
  assert.ok(await takeoverUntil(s, 'a') - Date.now() <= 60e3);
  await s.echo('b', { app_id: INBOX, text: 'Quá cũ' }, 'messaging', Date.now() - 3 * HOUR);
  assert.ok(await takeoverUntil(s, 'b') <= Date.now());
  await s.inbox.takeOver('fb:p1:a');
  const now = await takeoverUntil(s, 'a');
  await s.echo('a', { app_id: INBOX, text: 'Tin cũ về muộn' }, 'messaging', Date.now() - 3 * HOUR);
  assert.equal(await takeoverUntil(s, 'a'), now);
}));

test('CB-02: tin app gửi gồm chữ và ảnh, mọi tin vọng đều nhận ra là của mình', fanpage(async () => {
  const s = await shop();
  await s.inbox.recordMessage('fb', 'p1:a', { role: 'customer', text: 'alo' });
  await s.page.send('p1:a', 'Mẫu đây ạ https://cdn.test/ao.jpg');
  assert.equal(s.calls.sent.length, 2);
  for (const body of s.calls.sent) await s.echo('a', { app_id: 999, ...body.message });
  assert.deepEqual(await s.roles('a'), ['customer']);
  assert.equal(await takeoverUntil(s, 'a'), 0);
}));

test('I1: sendVia báo lỗi kênh khi tin không phải người gõ bị từ chối, tin người gõ thì giữ quyền dùng HUMAN_AGENT', fanpage(async () => {
  const s = await shop();
  const channels = new ChannelRegistry();
  channels.register(s.page);
  const reported: string[] = [];
  const sendVia = channels.sender((channel: string, error: string) => void reported.push(`${channel}: ${error}`));
  s.graph.answer = windowClosed;
  await assert.rejects(sendVia('fb', 'p1:chu', 'Việc mới từ chủ'), /24 giờ/);
  assert.deepEqual(s.calls.sent.map((b) => b.messaging_type), ['RESPONSE']);
  assert.equal(reported.length, 1);
  assert.match(reported[0], /^fb: Fanpage/);

  s.calls.sent.length = 0;
  s.graph.answer = async (b) => (b.tag ? { status: 200, data: {} } : windowClosed());
  Object.assign(s.config, { ownerChannel: { channel: 'telegram', contactId: 'text' } });
  s.engine.sendVia = sendVia;
  Object.assign(s.engine, { tickets: { get: async () => ({ conversation_key: 'fb:p1:a', created_at: Date.now() }), close: async () => {} } });
  await s.engine.reply('telegram', 'text', '#1001 Dạ còn ạ');
  assert.deepEqual(s.calls.sent.map((b) => b.tag ?? b.messaging_type), ['RESPONSE', 'HUMAN_AGENT']);
  assert.equal(reported.length, 1);
}));

test('CB-02: webhook gộp nhiều khách, tin tự động tới khi khách trước còn đang được trả lời vẫn không làm bot im', fanpage(async () => {
  const s = await shop();
  s.engine.quietMs = 100;
  const at = Date.now();
  const from = (psid: string, event: Record<string, unknown>) => ({ sender: { id: psid }, recipient: { id: 'p1' }, timestamp: at, ...event });
  const run = await s.page.accept({ entry: [{ id: 'p1', messaging: [
    from('a', { message: { mid: 'a1', text: 'Chào' } }),
    from('b', { message: { mid: 'b1', text: 'Chào' } }),
    from('c', { postback: { title: 'Bắt đầu' } }),
  ] }] });
  const turns = run();
  await s.echo('b', { app_id: INBOX, text: 'Tin chào tự động' }, 'messaging', at + 1000);
  await s.echo('c', { app_id: INBOX, text: 'Tin chào tự động' }, 'messaging', at + 1000);
  await turns;
  for (const psid of ['b', 'c']) {
    assert.equal(await takeoverUntil(s, psid), 0, psid);
    assert.ok(!(await s.roles(psid)).includes('staff'), psid);
  }
  assert.equal(s.calls.ai, 3);
}));

test('webhook gộp tin khách và tin nhân viên đã trả lời: bot không trả lời chồng', fanpage(async () => {
  const s = await shop();
  const at = Date.now();
  const run = await s.page.accept({ entry: [{ id: 'p1', messaging: [
    { sender: { id: 'a' }, recipient: { id: 'p1' }, timestamp: at, message: { mid: 'q1', text: 'Còn hàng không' } },
    { sender: { id: 'p1' }, recipient: { id: 'a' }, timestamp: at + 1000, message: { mid: 'h1', is_echo: true, text: 'Còn ạ' } },
  ] }] });
  await run();
  assert.equal(s.calls.ai, 0);
  assert.equal(s.calls.sent.length, 0);
  assert.deepEqual(await s.roles('a'), ['customer', 'staff']);
}));

test('app sập giữa gói có tin khách và tin nhân viên: mở lại bot vẫn không trả lời chồng', fanpage(async () => {
  const s = await shop();
  const db = await openDatabase();
  const at = Date.now() - 3600_000;
  const events = [
    { sender: { id: 'a' }, recipient: { id: 'p1' }, timestamp: at, message: { mid: 'q1', text: 'Còn hàng không' } },
    { sender: { id: 'p1' }, recipient: { id: 'a' }, timestamp: at + 1000, message: { mid: 'h1', is_echo: true, text: 'Còn ạ' } },
  ];
  for (const m of events) await db.exec('INSERT INTO incoming_events(channel, payload) VALUES($1, $2)', ['fb', JSON.stringify({ entry: [{ id: 'p1', messaging: [m] }] })]);
  const incoming = openIncoming(db);
  new FacebookPage({ incoming, replyEngine: s.engine, inbox: s.inbox, getConfig: () => s.config, reportError: () => {} });
  await (await incoming.pending(() => {}))();
  assert.equal(s.calls.ai, 0);
  assert.deepEqual(await s.roles('a'), ['customer', 'staff']);
}));

test('CB-07: tin vọng của app đứng trước trong lô không gỡ cờ chờ của câu nhân viên đứng sau', fanpage(async () => {
  const s = await shop();
  const at = Date.now();
  const echo = (mid: string, offset: number, message: Record<string, unknown>) => ({ sender: { id: 'p1' }, recipient: { id: 'a' }, timestamp: at - offset, message: { mid, is_echo: true, ...message } });
  await (await s.page.accept({ entry: [{ id: 'p1', messaging: [
    echo('own', 60e3, { metadata: 'channelcue', text: 'Tin trước của app' }),
    { sender: { id: 'a' }, recipient: { id: 'p1' }, timestamp: at - 1000, message: { mid: 'q', text: 'Còn hàng không' } },
    echo('staff', 0, { app_id: 555, text: 'Còn ạ' }),
  ] }] }))();
  assert.equal(s.calls.ai, 0);
  assert.equal(s.calls.sent.length, 0);
  assert.deepEqual(await s.roles('a'), ['customer', 'staff']);
}));

test('CB-08: tin về trễ được lưu đúng giờ khách gửi và giờ nhân viên trả lời', fanpage(async () => {
  const s = await shop();
  const asked = Date.now() - 30 * 3600e3, answered = asked + 60e3;
  await s.customer('a', 'Còn hàng không', 'standby', asked);
  await s.echo('a', { app_id: 555, text: 'Còn ạ' }, 'messaging', answered);
  await s.customer('b', 'Chào', 'messaging', asked);
  assert.deepEqual((await s.inbox.listMessages('fb:p1:a')).map((m: { sent_at: number }) => m.sent_at), [asked, answered]);
  assert.equal((await s.inbox.listMessages('fb:p1:b'))[0].sent_at, asked);
}));
