import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';
import { startMainServer } from './helpers/main-server.mts';

const FB_SECRET = 'fb-secret';

/** Chạy server chính (Kênh Chat nằm dưới /chat-hub; webhook công khai ở gốc) với cấu hình Kênh Chat cho test. */
async function startKenhServer(schema: string) {
  const { base, close } = await startMainServer(schema, {
    staff: [{ id: 'n1', name: 'A', department: 'ban-hang' }],
    facebook: { appSecret: FB_SECRET, pages: [] },
    zaloOA: { oaSecretKey: 'oa-secret', appId: 'app1', verifyFileName: 'zalo_verifierABC123.html', verifyContent: '<html>zalo-verify</html>' },
  });
  return { base, chat: base + '/chat-hub', close };
}

const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

test('Kênh Chat dưới /chat-hub giữ hành vi route, không đăng nhập, chặn đường hầm và webhook', withTestDb(async (schema) => {
  const { base, chat, close } = await startKenhServer(schema);
  try {
    // Không còn đăng nhập: chạy trên máy này là dùng được mọi route
    for (const p of ['/api/status', '/api/customers', '/api/inbox', '/api/erp/doi', '/api/journal', '/api/stats']) assert.equal((await fetch(chat + p)).status, 200, p);
    const unknown = await fetch(chat + '/api/khong-co');
    assert.equal(unknown.status, 404);
    assert.deepEqual(await unknown.json(), { loi: 'Không có đường dẫn này.' });
    assert.equal((await fetch(chat + '/khong-co')).status, 404);
    for (const p of ['/api/login', '/api/logout']) assert.equal((await post(chat + p, {})).status, 404, p);

    // Qua đường hầm (Internet) chỉ còn webhook và widget: API và trang quản trị không lộ
    for (const p of ['/api/status', '/api/customers', '/api/inbox']) assert.equal((await fetch(chat + p, { headers: { 'x-forwarded-for': '1.2.3.4' } })).status, 404, 'tunnel ' + p);

    // Webhook sai chữ ký (đường công khai ở gốc, và cả dưới /chat-hub)
    assert.equal((await post(base + '/webhook/facebook', {})).status, 403);
    assert.equal((await post(chat + '/webhook/facebook', {})).status, 403);
    assert.equal((await post(base + '/webhook/zalo-oa', {})).status, 403);
    const fbBody = '{}';
    const fbSig = 'sha256=' + createHmac('sha256', FB_SECRET).update(fbBody).digest('hex');
    assert.equal((await post(base + '/webhook/facebook', fbBody, { 'x-hub-signature-256': fbSig })).status, 200);
    const ping = await post(base + '/webhook/woocommerce', 'webhook_id=1');
    assert.equal(ping.status, 200);
    assert.equal(await ping.text(), 'ok');
    assert.equal((await post(base + '/webhook/woocommerce', { id: 1 })).status, 403);
    assert.equal((await post(base + '/webhook/google-sheet', { ma: 'sai', csv: '' })).status, 403);
    // ERP vẫn nhận webhook, còn API ghi bài từ Sheet đã ngừng hoạt động.
    assert.equal((await post(chat + '/api/sheet-sync/posts', {})).status, 404);
    assert.equal((await post(chat + '/api/post-channels', { sheetSync: { webhook: 'https://example.com' } })).status, 400);
    // Webhook ở đường tunnel đi qua cổng chung
    assert.equal((await post(base + '/webhook/facebook', fbBody, { 'x-hub-signature-256': fbSig, 'x-forwarded-for': '1.2.3.4' })).status, 200);
    // Route webhook không có thật vẫn thuộc Kênh Chat: 404 trống, không rơi xuống trang SPA của dashboard
    const strayWebhook = await fetch(base + '/webhook/khong-co');
    assert.equal(strayWebhook.status, 404);
    assert.equal(await strayWebhook.text(), '');

    // Qua tunnel/proxy không lộ trang quản trị: cổng chung chặn gốc, Kênh Chat chặn phần còn lại
    const rootViaTunnel = await fetch(base + '/', { headers: { 'x-forwarded-for': '1.2.3.4' } });
    assert.equal(rootViaTunnel.status, 403);
    assert.ok(!(await rootViaTunnel.text()).includes('id="root"'));
    const chatRootViaTunnel = await fetch(chat + '/', { headers: { 'x-forwarded-for': '1.2.3.4' } });
    assert.equal(chatRootViaTunnel.status, 404);

    // Tệp xác minh Zalo ở gốc: đi qua đường hầm vẫn trả được, không cần đăng nhập
    for (const headers of [{}, { 'x-forwarded-for': '1.2.3.4' }]) {
      const verify = await fetch(base + '/zalo_verifierABC123.html', { headers });
      assert.equal(verify.status, 200);
      assert.equal(await verify.text(), '<html>zalo-verify</html>');
    }

    // Kênh Chat không còn trang quản trị riêng (đã nằm trong dashboard); chỉ còn widget
    assert.equal((await fetch(chat + '/')).status, 404);
    const widget = await fetch(chat + '/web/widget.js');
    assert.equal(widget.status, 200);
    assert.match(await widget.text(), /^window\.__KC=/);
    const badCode = await fetch(chat + '/web/tin?ma=sai');
    assert.equal(badCode.status, 400);
    assert.deepEqual(await badCode.json(), { loi: 'sai mã' });
    // OPTIONS của widget từ trang web khác
    const preflight = await fetch(chat + '/web/tin', { method: 'OPTIONS' });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
  } finally {
    await close();
  }
}));

test('các route GET chính đọc được, bí mật bị che trong cấu hình', withTestDb(async (schema) => {
  const { chat, close } = await startKenhServer(schema);
  try {
    const get = (p: string) => fetch(chat + p);
    for (const p of ['/api/inbox', '/api/customers', '/api/learning', '/api/journal', '/api/erp/toi', '/api/erp/dem', '/api/erp/doi']) {
      assert.equal((await get(p)).status, 200, p);
    }
    assert.deepEqual(Object.keys(await (await get('/api/status')).json()).sort().slice(0, 3), ['apiError', 'channels', 'config']);
    const stats = await get('/api/stats?days=7');
    assert.equal(stats.status, 200);
    assert.equal((await get('/api/erp/csv-khong-co')).status, 404);
    // Bí mật bị che trong cấu hình gửi ra giao diện
    const status = await (await get('/api/status')).json();
    assert.equal(status.config.password, undefined);
    assert.equal(status.config.staff[0].name, 'A');
    assert.equal(status.config.staff[0].passwordHash, undefined);
  } finally {
    await close();
  }
}));
