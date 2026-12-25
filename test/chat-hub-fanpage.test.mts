import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

// Fanpage: ai đang trả lời khách, bot được gửi gì, và trạng thái token. Mọi gọi Graph đều là giả.
const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { Inbox } = await import('../dist/backend/modules/chat-hub/domain/inbox.mjs');
const { ReplyEngine } = await import('../dist/backend/modules/chat-hub/domain/reply-engine.mjs');
const { FacebookPage } = await import('../dist/backend/modules/chat-hub/channels/facebook-page.mjs');
const { http } = await import('../dist/backend/modules/chat-hub/lib/http.mjs');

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
    page, inbox, config, calls, graph,
    customer: (psid: string, text = 'Chào shop', kind: 'messaging' | 'standby' = 'messaging') =>
      event(kind, { sender: { id: psid }, recipient: { id: 'p1' }, message: { mid: `c${mid++}`, text } }),
    echo: (psid: string, message: Record<string, unknown>, kind: 'messaging' | 'standby' = 'messaging') =>
      event(kind, { sender: { id: 'p1' }, recipient: { id: psid }, message: { mid: `e${mid++}`, is_echo: true, ...message } }),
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
  assert.deepEqual(await s.roles('a'), ['khach', 'bot', 'khach', 'bot']);
}));

test('CB-02: tin vọng từ hộp thư Trang, app khác hoặc không có app_id đều là người khác trả lời → bot im', fanpage(async () => {
  const s = await shop();
  const echoes = {
    hopThuTrang: { app_id: 26390203743090, text: 'Dạ để em báo giá' },
    appKhac: { app_id: 555, text: 'Bot khác đây', metadata: 'botcake' },
    khongAppId: { text: 'Em trả lời tay' },
    chiCoTep: { app_id: 26390203743090, attachments: [{ type: 'file', payload: { url: 'https://cdn.test/a.pdf' } }] },
  };
  for (const [psid, message] of Object.entries(echoes)) {
    await s.echo(psid, message);
    await s.customer(psid);
    assert.deepEqual(await s.roles(psid), ['nhan_vien', 'khach'], psid);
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
  assert.deepEqual(await s.roles('a'), ['khach']);
  await s.echo('a', { app_id: 555, text: 'Còn ạ' }, 'standby');
  assert.deepEqual(await s.roles('a'), ['khach', 'nhan_vien']);
  assert.equal(s.calls.ai, 0);
  assert.equal(s.calls.sent.length, 0);
}));

test('CB-03: webhook giữ lại sự kiện standby, và đăng ký Trang có xin trường standby', fanpage(async () => {
  const s = await shop();
  await (await s.page.accept({ entry: [{ id: 'p1', standby: [{ sender: { id: 'b' }, recipient: { id: 'p1' }, message: { mid: 's1', text: 'alo' } }] }] }))();
  assert.deepEqual(await s.roles('b'), ['khach']);
  assert.equal(s.calls.ai, 0);
  let fields = '';
  mock.method(http, 'get', async () => ({ status: 200, data: { id: 'p1', name: 'Shop' } }));
  mock.method(http, 'post', async (_u: string, _b: unknown, o: { params: { subscribed_fields: string } }) => { fields = o.params.subscribed_fields; return { status: 200, data: { success: true } }; });
  await s.page.findPage(s.config.facebook.pages[0]);
  assert.ok(fields.split(',').includes('standby'));
}));
