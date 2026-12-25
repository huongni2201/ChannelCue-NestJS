import assert from 'node:assert/strict';
import net from 'node:net';
import { test, type TestContext } from 'node:test';
import { withTestDb } from './helpers/db.mts';

// Nền tảng nhận kết nối rồi không trả lời: send() phải ném lỗi trong hạn, drip đi tiếp và không tự gửi lại.
const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { Inbox } = await import('../dist/backend/modules/chat-hub/domain/inbox.mjs');
const { runDrip } = await import('../dist/backend/modules/chat-hub/domain/drip.mjs');
const { FacebookPage } = await import('../dist/backend/modules/chat-hub/channels/facebook-page.mjs');
const { Telegram } = await import('../dist/backend/modules/chat-hub/channels/telegram.mjs');
const { ZaloOA } = await import('../dist/backend/modules/chat-hub/channels/zalo-oa.mjs');
const { http } = await import('../dist/backend/modules/chat-hub/lib/http.mjs');

const deps = { replyEngine: {}, inbox: {}, reportError: () => {}, patchConfig: () => {},
  getConfig: () => ({ facebook: { pages: [{ id: 'p', token: 't' }] }, telegram: { token: 't' }, zaloOA: { accessToken: 'a' } }) } as never;

/** Mọi request của client dùng chung đổ về một máy chủ cục bộ không bao giờ trả lời. */
async function hangingPlatform(t: TestContext) {
  const sockets = new Set<net.Socket>();
  const server = net.createServer((s) => { sockets.add(s); });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(server.address() as net.AddressInfo).port}/`;
  const original = http.defaults.timeout;
  assert.equal(original, 30_000);
  http.defaults.timeout = 200;
  const interceptor = http.interceptors.request.use((config) => Object.assign(config, { url, proxy: false }));
  t.after(() => {
    http.defaults.timeout = original;
    http.interceptors.request.eject(interceptor);
    for (const s of sockets) s.destroy();
    server.close();
  });
}

test('máy chủ treo: send() của Fanpage, Telegram, Zalo OA đều ném lỗi hết giờ', { timeout: 10_000 }, async (t) => {
  await hangingPlatform(t);
  for (const channel of [new FacebookPage(deps), new Telegram(deps), new ZaloOA(deps)]) {
    await assert.rejects(channel.send(channel.id === 'fb' ? 'p:1' : '1', 'xin chào'), { code: 'ECONNABORTED', message: /không rõ/ }, channel.id);
  }
});

async function seed(db: Awaited<ReturnType<typeof openDatabase>>, key: string, now: number) {
  const [channel, contactId] = key.split(':');
  await db.exec('INSERT INTO conversations (key, channel, contact_id, tags, updated_at) VALUES ($1, $2, $3, $4, $5)', [key, channel, contactId, '["hoi-gia"]', now - 1]);
  for (const [role, ago] of [['customer', 200], ['bot', 150]] as const) {
    await db.exec('INSERT INTO messages (conversation_key, role, text, sent_at) VALUES ($1, $2, $3, $4)', [key, role, 'x', now - ago * 60_000]);
  }
}
const rules = () => ({ drip: [{ id: 'r1', tagId: 'hoi-gia', afterMinutes: 120, text: 'Nhắc', active: true }] });

test('drip: gửi hết giờ là "không rõ kết quả" — không gửi lại, các cuộc khác và vòng sau vẫn chạy', { timeout: 20_000 }, async (t) => {
  await withTestDb(async () => {
    await hangingPlatform(t);
    const db = await openDatabase(), inbox = new Inbox(db), telegram = new Telegram(deps), now = Date.now();
    await seed(db, 'telegram:1', now);
    const run = () => runDrip({ db, inbox, channels: { require: () => telegram }, getConfig: rules, now, pause: async () => {} });
    assert.deepEqual(await run(), { sent: 0, failed: 1 });
    await seed(db, 'telegram:2', now);
    assert.deepEqual(await run(), { sent: 0, failed: 1 });   // chỉ cuộc mới; cuộc hết giờ không được gửi lại
    const rows = await db.all('SELECT attempts, sending, sent_at FROM drip_sent ORDER BY conversation_key');
    assert.deepEqual(rows.map((r) => [r.attempts, r.sending, r.sent_at]), [[1, 1, null], [1, 1, null]]);
  })();
});

test('drip: kênh không bao giờ trả lời (ngoài client HTTP) cũng bị cắt sau hạn tổng', { timeout: 10_000 }, async (t) => {
  await withTestDb(async () => {
    const db = await openDatabase(), inbox = new Inbox(db), now = Date.now();
    await seed(db, 'zalo:1', now);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let started!: () => void;
    const sending = new Promise<void>((ok) => { started = ok; });
    const channels = { require: () => ({ send: () => { started(); return new Promise<never>(() => {}); } }) };
    const round = runDrip({ db, inbox, channels, getConfig: rules, now, pause: async () => {} });
    await sending;
    t.mock.timers.tick(120_000);
    assert.deepEqual(await round, { sent: 0, failed: 1 });
    assert.equal((await db.get('SELECT sending FROM drip_sent')).sending, 1);
  })();
});
