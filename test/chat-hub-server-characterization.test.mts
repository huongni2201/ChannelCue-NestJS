import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';
import { startMainServer } from './helpers/main-server.mts';

const FB_SECRET = 'fb-secret';

/** Chạy server chính (Kênh Chat nằm dưới /chat-hub; webhook công khai ở gốc) với cấu hình Kênh Chat cho test. */
async function startChatServer(schema: string) {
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
  const { base, chat, close } = await startChatServer(schema);
  try {
    // Không còn đăng nhập: chạy trên máy này là dùng được mọi route
    for (const p of ['/api/status', '/api/customers', '/api/inbox', '/api/erp/changes', '/api/journal', '/api/stats']) assert.equal((await fetch(chat + p)).status, 200, p);
    const unknown = await fetch(chat + '/api/khong-co');
    assert.equal(unknown.status, 404);
    assert.deepEqual(await unknown.json(), { error: 'Không có đường dẫn này.' });
    assert.equal((await fetch(chat + '/khong-co')).status, 404);
    // Đã bỏ lưu/phục vụ trang HTML tuỳ ý cùng origin với dashboard.
    assert.equal((await post(chat + '/save-page', { name: 'x', html: '<p>x</p>' })).status, 404);
    assert.equal((await fetch(chat + '/pages/x.html')).status, 404);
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
    assert.equal((await post(base + '/webhook/google-sheet', { code: 'sai', csv: '' })).status, 403);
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
    const badCode = await fetch(chat + '/web/messages?code=sai');
    assert.equal(badCode.status, 400);
    assert.deepEqual(await badCode.json(), { error: 'sai mã' });
    // OPTIONS của widget từ trang web khác
    const preflight = await fetch(chat + '/web/messages', { method: 'OPTIONS' });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
  } finally {
    await close();
  }
}));

test('các route GET chính đọc được, bí mật bị che trong cấu hình', withTestDb(async (schema) => {
  const { chat, close } = await startChatServer(schema);
  try {
    const get = (p: string) => fetch(chat + p);
    for (const p of ['/api/inbox', '/api/customers', '/api/learning', '/api/journal', '/api/erp/me', '/api/erp/count', '/api/erp/changes']) {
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

test('hồ sơ doanh nghiệp: từ chối dữ liệu thiếu, giữ bản đã lưu đến khi xoá rõ ràng', withTestDb(async schema => {
  const { chat, close } = await startChatServer(schema);
  try {
    const path = chat + '/api/business-profile';
    const read = async () => (await (await fetch(chat + '/api/status')).json()).config.businessProfile;
    const profile = { name: 'Gỗ', industry: 'Nội thất', searchKeywords: ['bàn'], competitors: [] };
    assert.equal((await post(path, profile)).status, 200);
    for (const input of ['{', {}, { searchKeywords: [] }, { ...profile, name: '', industry: '' }]) {
      assert.equal((await post(path, input)).status, 400);
      assert.deepEqual(await read(), profile);
    }
    assert.equal((await post(path, { remove: true })).status, 200);
    assert.equal(await read(), null);
  } finally {
    await close();
  }
}));

test('CRM, hồ sơ dùng chung và báo cáo AI qua API thật với dữ liệu giả', withTestDb(async schema => {
  const { query } = await import('../dist/backend/infrastructure/db.js');
  const { recordAiUsage } = await import('../dist/backend/infrastructure/ai-usage.js');
  await query("INSERT INTO conversations(key,channel,contact_id,name,kind,updated_at) VALUES($1,$2,$3,$4,$5,$6)", ['zalo:demo','zalo','demo','Khách mẫu','ca_nhan',Date.now()]);
  await recordAiUsage('test','fake','m','tokens',123);
  await recordAiUsage('test','fake','m','api_calls',1);
  await recordAiUsage('test','fake','m','tokens',7);
  const { base, chat, close } = await startChatServer(schema);
  try {
    const crm = chat + '/api/customers/crm';
    assert.equal((await post(crm, {key:'zalo:demo',stage:'wrong',note:''})).status,400);
    assert.equal((await post(crm, {key:'zalo:missing',stage:'won',note:''})).status,404);
    assert.equal((await post(crm, {key:'zalo:demo',stage:'proposal',note:'Đã gửi báo giá'})).status,200);
    const list = await (await fetch(chat+'/api/customers?stage=proposal')).json();
    assert.equal(list.total,1);
    assert.equal(list.counts.proposal,1);
    assert.equal(list.customers[0].crmNote,'Đã gửi báo giá');
    assert.equal((await (await fetch(chat+'/api/customers?stage=new')).json()).total,0);
    const csv = await (await fetch(chat+'/api/customers?stage=proposal&csv=1')).text();
    assert.match(csv,/proposal/);

    const profile = { name:'Gỗ', industry:'Nội thất',searchKeywords:['bàn'],competitors:[],products:'Bàn mẫu' };
    assert.equal((await post(chat+'/api/business-profile',profile)).status,200);
    assert.equal((await (await fetch(base+'/api/business')).json()).products,'Bàn mẫu');
    assert.equal((await fetch(base+'/api/business',{method:'PATCH', headers:{'Content-Type':'application/json'},body:JSON.stringify({tone:'Thân thiện'})})).status,200);
    const status = await (await fetch(chat+'/api/status')).json();
    assert.deepEqual(status.config.businessProfile,{...profile,tone:'Thân thiện'});
    assert.equal((await post(chat+'/api/business-profile',{remove:true})).status,200);
    assert.deepEqual(await (await fetch(base+'/api/business')).json(),{});

    const report = await (await fetch(base+'/api/ai-usage?days=7')).json();
    assert.equal(report.totals.find(r => r.source==='test' && r.unit==='tokens').quantity,130);
    assert.equal(report.totals.find(r => r.source==='test' && r.unit==='api_calls').quantity,1);
    assert.ok(report.agent.limits.creditsPerDay >= 0);
    assert.equal(report.today.tokens,130);
    assert.equal((await fetch(base+'/api/ai-usage/budget',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({tokens:-1,api_calls:0,browser_tasks:0})})).status,400);
    assert.equal((await fetch(base+'/api/ai-usage/budget',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({tokens:100,api_calls:20,browser_tasks:3})})).status,200);
    assert.equal((await (await fetch(base+'/api/ai-usage?days=7')).json()).dailyBudget.tokens,100);
    const rates = [{provider:"fake",model:"m",unit:"tokens",vnd:1000}];
    assert.equal((await fetch(base+'/api/ai-usage/rates',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify([...rates,...rates])})).status,400);
    assert.equal((await fetch(base+'/api/ai-usage/rates',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(rates)})).status,200);
    assert.deepEqual((await (await fetch(base+'/api/ai-usage?days=7')).json()).rates,rates);
    assert.equal((await fetch(base+'/api/alerts/status')).status,200);
  } finally { await close(); }
}));
