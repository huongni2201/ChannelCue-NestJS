import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';
import { startMainServer } from './helpers/main-server.mts';

const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { Erp } = await import('../dist/backend/modules/chat-hub/domain/erp.mjs');
const { createWooCatchUp, readWooStatus } = await import('../dist/backend/modules/chat-hub/domain/woo-catch-up.mjs');
const { publicConfig } = await import('../dist/backend/modules/chat-hub/config.mjs');
const { http } = await import('../dist/backend/modules/chat-hub/lib/http.mjs');

const KEYS = { secret: 'hook', url: 'https://shop.test', consumerKey: 'ck_test', consumerSecret: 'cs_test' };
// Hôm qua: lần kéo đầu chỉ nhìn lại 7 ngày, ngày ghi cứng sẽ hết hạn và làm test đỏ.
const DAY = new Date(Date.now() - 86400e3).toISOString().slice(0, 10);
const wooOrder = (id: number, extra: Record<string, unknown> = {}) => ({
  id, number: String(id), status: 'processing', payment_method: 'bacs', total: '100000', date_modified_gmt: `${DAY}T10:00:0${id % 10}`,
  billing: { first_name: 'Khách thử' }, line_items: [{ name: 'Áo', sku: 'AO', quantity: 1, subtotal: '100000' }], ...extra,
});
const page = (data: unknown, pages = 1, status = 200) => ({ status, data, headers: { 'x-wp-totalpages': String(pages) } });

test('không có khoá REST: không gọi mạng', withTestDb(async () => {
  const db = await openDatabase();
  const get = test.mock.method(http, 'get', async () => { throw new Error('không được gọi'); });
  try {
    await createWooCatchUp({ db, erp: new Erp(db), getConfig: () => ({ woocommerce: { secret: 'hook' } }), reportError: () => {} })();
    assert.equal(get.mock.callCount(), 0);
    assert.equal((await readWooStatus(db, { secret: 'hook' })).on, false);
  } finally { get.mock.restore(); }
}));

test('đơn lỡ được kéo bù đúng một lần, đơn đã có không nhân đôi, đơn đã xoá không sống lại', withTestDb(async () => {
  const db = await openDatabase();
  const erp = new Erp(db);
  await erp.receiveWooOrder(wooOrder(1));   // đã nhận qua webhook
  await erp.receiveWooOrder(wooOrder(3));
  await erp.writeMany([{ db: 'revidapi-erp', store: 'orders', id: 'woo-3', v: null }], 'bang');   // nhân viên xoá
  const calls: [string, any][] = [];
  const get = test.mock.method(http, 'get', async (url: string, options: any) => {
    calls.push([url, options]);
    return options.params.page === 1 ? page([wooOrder(3), wooOrder(2)], 2) : page([wooOrder(1)], 2);
  });
  const run = createWooCatchUp({ db, erp, getConfig: () => ({ woocommerce: KEYS }), reportError: (_: string, e: string) => assert.fail(e) });
  try {
    await run();
    const ids = async () => (await erp.readAll('revidapi-erp', 'orders')).map((d) => d.id).sort();
    assert.deepEqual(await ids(), ['woo-1', 'woo-2']);
    assert.equal(calls[0][0], 'https://shop.test/wp-json/wc/v3/orders');
    assert.deepEqual(calls[0][1].auth, { username: 'ck_test', password: 'cs_test' });
    assert.equal(calls[0][1].params.dates_are_gmt, true);
    assert.ok(calls[0][1].timeout > 0);
    const seq = await erp.currentSeq();
    await run();
    assert.equal(await erp.currentSeq(), seq, 'chạy lại không ghi gì');
    assert.deepEqual(await ids(), ['woo-1', 'woo-2']);
    assert.equal(calls.at(-1)![1].params.modified_after, `${DAY}T09:59:03`);   // mới nhất (…:03) lùi 60 giây
    const state = await readWooStatus(db, KEYS);
    assert.ok(state.on && state.syncedAt && !state.error);
  } finally { get.mock.restore(); }
}));

test('cửa hàng trả lỗi: ghi lỗi, không dời mốc, lần sau kéo lại từ mốc cũ', withTestDb(async () => {
  const db = await openDatabase();
  const since: string[] = [];
  let reply = page({ message: 'Sai khoá' }, 1, 401);
  const get = test.mock.method(http, 'get', async (_url: string, options: any) => { since.push(options.params.modified_after); return reply; });
  const errors: string[] = [];
  const run = createWooCatchUp({ db, erp: new Erp(db), getConfig: () => ({ woocommerce: KEYS }), reportError: (_: string, e: string) => errors.push(e) });
  try {
    await run();
    assert.match(errors[0], /401.*Sai khoá/);
    assert.match((await readWooStatus(db, KEYS)).error, /401/);
    reply = page([]);
    await run();
    assert.equal(since[1].slice(0, 16), since[0].slice(0, 16));
    assert.equal((await readWooStatus(db, KEYS)).error, '');
  } finally { get.mock.restore(); }
}));

test('khoá REST được che khi trả ra giao diện', () => {
  const view = publicConfig({ woocommerce: KEYS, facebook: {}, telegram: {}, zaloOA: {} });
  assert.deepEqual(view.woocommerce, { secret: 'hook', url: 'https://shop.test', consumerKey: '••••test', consumerSecret: '••••test' });
});

test('lưu khoá REST qua API: che lại, lưu lại giữ khoá cũ, từ chối http://', withTestDb(async () => {
  const { base, close } = await startMainServer();
  const save = (woocommerce: unknown) => fetch(base + '/chat-hub/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: false, woocommerce }) });
  const status = async () => (await (await fetch(base + '/chat-hub/api/status')).json()) as any;
  try {
    const secret = (await status()).config.woocommerce.secret;
    assert.equal((await save({ url: 'http://shop.test', consumerKey: 'ck_abcd', consumerSecret: 'cs_efgh' })).status, 400);
    assert.equal((await save({ url: 'shop.test/wp/', consumerKey: 'ck_abcd', consumerSecret: 'cs_efgh' })).status, 200);
    const first = (await status()).config.woocommerce;
    assert.deepEqual(first, { secret, url: 'https://shop.test/wp', consumerKey: '••••abcd', consumerSecret: '••••efgh' });
    await save(first);
    await save(undefined);
    const after = await status();
    assert.deepEqual(after.config.woocommerce, first);
    assert.equal(after.woo.on, true);
  } finally { await close(); }
}));

test('trạng thái: webhook đúng và sai chữ ký cập nhật đúng hai mốc, khung chat web có mốc tin gần nhất', withTestDb(async () => {
  const { base, close } = await startMainServer({ enabled: false, woocommerce: { secret: 'hook' } });
  const chat = base + '/chat-hub';
  const status = async () => (await (await fetch(chat + '/api/status')).json()) as any;
  const deliver = async (signature?: string) => {
    const body = JSON.stringify(wooOrder(5));
    return (await fetch(base + '/webhook/woocommerce', { method: 'POST', body, headers: { 'x-wc-webhook-signature': signature ?? createHmac('sha256', 'hook').update(body).digest('base64') } })).status;
  };
  try {
    let s = await status();
    assert.deepEqual([s.woo.receivedAt, s.woo.rejectedAt, s.webReceivedAt], [0, 0, 0]);
    assert.equal(await deliver('sai'), 403);
    assert.equal(await deliver('é'.repeat(44)), 403);   // cùng số ký tự, khác số byte
    s = await status();
    assert.ok(s.woo.rejectedAt > 0);
    assert.equal(s.woo.receivedAt, 0);
    const rejectedAt = s.woo.rejectedAt;
    assert.equal(await deliver(), 200);
    s = await status();
    assert.ok(s.woo.receivedAt >= rejectedAt);
    assert.equal(s.woo.rejectedAt, rejectedAt);
    await fetch(chat + '/web/messages', { method: 'POST', body: JSON.stringify({ code: 'a1b2c3d4e5f6a7b8c9d0', text: 'xin chào', id: 'msg00000001' }) });
    for (let i = 0; i < 40 && !(await status()).webReceivedAt; i++) await new Promise((done) => setTimeout(done, 50));
    assert.ok((await status()).webReceivedAt > 0);
  } finally { await close(); }
}));
