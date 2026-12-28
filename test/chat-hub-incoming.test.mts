import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

// Tin kênh đẩy tới: app sập giữa lúc "đã nhận" và lúc lưu hộp thư thì không được mất.
const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { openIncoming } = await import('../dist/backend/modules/chat-hub/domain/incoming.mjs');
const { FacebookPage } = await import('../dist/backend/modules/chat-hub/channels/facebook-page.mjs');
const { Telegram } = await import('../dist/backend/modules/chat-hub/channels/telegram.mjs');
const { WebhooksController } = await import('../dist/backend/modules/chat-hub/http/controllers/webhooks.controller.mjs');
const { http } = await import('../dist/backend/modules/chat-hub/lib/http.mjs');

const noop = () => {};
const event = (...texts: string[]) => ({ entry: [{ id: 'p1', messaging: texts.map((text, i) => ({ sender: { id: 'customer' }, message: { mid: 'm' + i, text } })) }] });

function fbPage(incoming: unknown, seen: string[], answer: (text: string, saved?: () => void) => Promise<null> = async () => null) {
  const page = new FacebookPage({
    incoming, inbox: {}, reportError: noop, getConfig: () => ({ facebook: { pages: [{ id: 'p1', token: 't' }] } }),
    replyEngine: { reply: async (_c: string, _id: string, text: string, o: { onQueued?: () => void }) => { seen.push(text); return answer(text, o.onQueued); } },
  } as never);
  page.fetchCustomerName = async () => null;
  return page;
}

test('tin đã báo nhận nhưng app sập trước khi lưu → lần mở sau xử lý đúng một lần', withTestDb(async () => {
  const db = await openDatabase(), seen: string[] = [];
  await fbPage(openIncoming(db), []).accept(event('còn hàng không', 'giá bao nhiêu'));   // sập: không chạy phần xử lý
  const incoming = openIncoming(db);
  fbPage(incoming, seen);
  await (await incoming.pending(noop))();
  assert.deepEqual(seen, ['còn hàng không', 'giá bao nhiêu']);
  await (await incoming.pending(noop))();
  assert.equal(seen.length, 2);
}));

test('tin đã vào hộp thư thì không xử lý lại, kể cả khi sập lúc đang chờ AI', withTestDb(async () => {
  const db = await openDatabase(), seen: string[] = [];
  const page = fbPage(openIncoming(db), seen, async (_t, saved) => { saved?.(); return new Promise<null>(noop); });
  void (await page.accept(event('hi')))();
  await new Promise((done) => setTimeout(done, 50));
  const incoming = openIncoming(db);
  fbPage(incoming, seen);
  await (await incoming.pending(noop))();
  assert.deepEqual(seen, ['hi']);
}));

test('tin xử lý lỗi được giữ lại thử tối đa 3 lần mở app rồi bỏ', withTestDb(async () => {
  const db = await openDatabase(), seen: string[] = [], errors: string[] = [];
  await fbPage(openIncoming(db), []).accept(event('hỏng'));
  for (let boot = 0; boot < 5; boot++) {
    const incoming = openIncoming(db);
    fbPage(incoming, seen, async () => { throw new Error('lỗi'); });
    await (await incoming.pending((e: Error) => errors.push(e.message)))();
  }
  assert.equal(seen.length, 3);
  assert.equal(errors.length, 3);
}));

test('webhook Facebook: ghi tin xuống đĩa xong mới trả 200', withTestDb(async () => {
  const order: string[] = [];
  const controller = new WebhooksController({
    reportError: noop,
    facebookPage: { verifySignature: () => true, accept: async () => { await new Promise((r) => setImmediate(r)); order.push('đã ghi'); return async () => { order.push('xử lý'); }; } },
  } as never);
  // @RawHandler đổi chữ ký thành (req, res) như express gọi.
  const req = Object.assign(Readable.from([Buffer.from('{}')]), { method: 'POST', headers: {}, url: '/webhook/facebook', socket: {} });
  await (controller.anyWebhookFacebook as never as (req: unknown, res: unknown) => Promise<void>).call(controller, req, { writeHead: (code: number) => order.push('trả ' + code), end: noop });
  assert.deepEqual(order, ['đã ghi', 'trả 200', 'xử lý']);
}));

test('Telegram: ghi tin trước khi báo đã nhận, sập thì lần mở sau xử lý', withTestDb(async () => {
  const db = await openDatabase(), realGet = http.get, seen: string[] = [];
  const bot = (incoming: unknown, reply: (text: string) => Promise<null>) => new Telegram({
    incoming, inbox: {}, reportError: noop, getConfig: () => ({ telegram: { token: 't' } }),
    replyEngine: { reply: async (_c: string, _id: number, text: string) => reply(text) },
  } as never);
  const first = bot(openIncoming(db), () => new Promise<null>(noop));   // sập: không bao giờ xong
  let polls = 0, stored = -1;
  http.get = (async (_url: string, o: { params: { offset: number } }) => {
    if (polls++) { stored = (await db.all('SELECT id FROM incoming_events')).length; assert.equal(o.params.offset, 6); first.running = false; return { data: { ok: true, result: [] } }; }
    return { data: { ok: true, result: [{ update_id: 5, message: { message_id: 1, chat: { id: 9, type: 'private' }, from: {}, text: 'alo' } }] } };
  }) as never;
  try { await first.start(); } finally { first.running = false; http.get = realGet; }
  assert.equal(stored, 1);
  const incoming = openIncoming(db);
  bot(incoming, async (text) => { seen.push(text); return null; });
  await (await incoming.pending(noop))();
  assert.deepEqual(seen, ['alo']);
}));

test('lô nhiều tin: tin đầu lỗi thì tin sau vẫn xử lý ngay, tin lỗi được giữ lại và báo ra', withTestDb(async () => {
  const db = await openDatabase(), seen: string[] = [];
  const page = fbPage(openIncoming(db), seen, async (text, saved) => { if (text === 'hỏng') throw new Error('ERP lỗi'); saved?.(); return null; });
  const handle = await page.accept(event('hỏng', 'còn hàng không'));
  await assert.rejects(handle(), /ERP lỗi/);
  assert.deepEqual(seen, ['hỏng', 'còn hàng không']);
  const left = await db.all('SELECT payload FROM incoming_events');
  assert.equal(left.length, 1);
  assert.match(left[0].payload, /hỏng/);
}));

test('Telegram: ảnh không chú thích tải lỗi vẫn để lại tin trong hộp thư', withTestDb(async () => {
  const realGet = http.get, saved: { text: string; messageId?: string }[] = [];
  http.get = (async () => { throw new Error('mạng lỗi'); }) as never;
  try {
    const incoming = openIncoming(await openDatabase());
    new Telegram({
      incoming, reportError: noop, getConfig: () => ({ telegram: { token: 't' } }),
      inbox: { recordMessage: async (_c: string, _id: number, m: { text: string; messageId?: string }) => { saved.push(m); } },
      replyEngine: { reply: async () => null },
    } as never);
    await (await incoming.accept('telegram', [{ message_id: 1, chat: { id: 9, type: 'private' }, from: {}, photo: [{ file_id: 'f', width: 1, height: 1 }] }]))();
  } finally { http.get = realGet; }
  assert.deepEqual(saved.map((m) => [m.text, m.messageId]), [['[ảnh không tải được]', 'tg:9:1']]);
}));

/** Một lượt getUpdates trả đúng một tin; `during` chạy lúc đang chờ Telegram, `compose` chạy lúc đang chờ AI. */
async function telegramTurn({ during = noop as () => void, compose = noop as () => void, token = { now: '111:a' } }) {
  const realGet = http.get, realPost = http.post, posted: string[] = [], roles: string[] = [];
  const bot: InstanceType<typeof Telegram> = new Telegram({
    incoming: openIncoming(await openDatabase()), reportError: noop, getConfig: () => ({ telegram: { token: token.now } }),
    inbox: { recordMessage: async (_c: string, _id: number, m: { role: string }) => { roles.push(m.role); } },
    replyEngine: { reply: async () => { compose(); return 'Dạ còn ạ'; } },
  } as never);
  let polls = 0;
  http.get = (async () => {
    if (polls++) { bot.running = false; return { data: { ok: true, result: [] } }; }
    during();
    return { data: { ok: true, result: [{ update_id: 1, message: { message_id: 1, chat: { id: 9, type: 'private' }, from: {}, text: 'còn không' } }] } };
  }) as never;
  http.post = (async (url: string) => { posted.push(url); return { status: 200, data: { ok: true } }; }) as never;
  try { await bot.start(); await new Promise((done) => setTimeout(done, 100)); }
  finally { bot.running = false; http.get = realGet; http.post = realPost; }
  return { posted, roles };
}

test('Telegram: đổi sang bot khác lúc đang chờ tin thì tin của bot cũ chỉ được ghi lại, không trả lời', withTestDb(async () => {
  const token = { now: '111:a' };
  const { posted, roles } = await telegramTurn({ token, during: () => { token.now = '222:b'; } });
  assert.deepEqual(posted, []);
  assert.deepEqual(roles, ['customer', 'error']);
}));

test('Telegram: đổi sang bot khác lúc AI đang soạn thì không gửi bằng bot mới', withTestDb(async () => {
  const token = { now: '111:a' };
  const { posted, roles } = await telegramTurn({ token, compose: () => { token.now = '222:b'; } });
  assert.deepEqual(posted, []);
  assert.deepEqual(roles, ['error']);
}));

test('Telegram: cùng một bot nhưng token mới thì vẫn trả lời bằng token mới', withTestDb(async () => {
  const token = { now: '111:a' };
  const { posted } = await telegramTurn({ token, compose: () => { token.now = '111:c'; } });
  assert.deepEqual(posted, ['https://api.telegram.org/bot111:c/sendMessage']);
}));
