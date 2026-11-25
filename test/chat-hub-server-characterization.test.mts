import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { fork } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb, voiSchema } from './helpers/db.mts';

const FB_SECRET = 'fb-secret';

/** Chạy dist/server.mjs trong tiến trình con với dữ liệu tạm và schema test, nghe cổng ngẫu nhiên. */
async function startKenhServer(schema: string) {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'kenh-char-'));
  writeFileSync(path.join(dataDir, 'cau-hinh.json'), JSON.stringify({
    staff: [{ id: 'n1', name: 'A', department: 'ban-hang' }],
    facebook: { appSecret: FB_SECRET, pages: [] },
    zaloOA: { oaSecretKey: 'oa-secret', appId: 'app1' },
  }));
  return voiSchema(schema, async () => {
    const env = { ...process.env, REVID_GOP: '1', KHONG_DUONG_HAM: '1', KENH_DATA: dataDir };
    for (const k of ['REVIDAPI_KEY', 'TU_VAN_HANH', 'KENH_BANG_DIR']) delete env[k];
    const child = fork(path.join(import.meta.dirname, 'helpers/chat-hub-server-child.mts'), { env, execArgv: [] });
    const port = await new Promise<number>((ok, fail) => {
      child.once('message', (m: { port: number }) => ok(m.port));
      child.once('exit', (code) => fail(new Error('server thoát sớm, mã ' + code)));
    });
    return {
      base: `http://127.0.0.1:${port}`,
      close: async () => {
        child.kill();
        await new Promise((ok) => child.once('exit', ok));
        rmSync(dataDir, { recursive: true, force: true });
      },
    };
  });
}

const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

test('Kênh Chat server giữ hành vi route, không đăng nhập, chặn đường hầm và webhook', withTestDb(async (schema) => {
  const { base, close } = await startKenhServer(schema);
  try {
    // Không còn đăng nhập: chạy trên máy này là dùng được mọi route
    for (const p of ['/api/status', '/api/customers', '/api/inbox', '/api/erp/doi', '/api/journal', '/api/stats']) assert.equal((await fetch(base + p)).status, 200, p);
    const unknown = await fetch(base + '/api/khong-co');
    assert.equal(unknown.status, 404);
    assert.deepEqual(await unknown.json(), { loi: 'Không có đường dẫn này.' });
    assert.equal((await fetch(base + '/khong-co')).status, 404);
    for (const p of ['/api/login', '/api/logout']) assert.equal((await post(base + p, {})).status, 404, p);

    // Qua đường hầm (Internet) chỉ còn webhook và widget: API và trang quản trị không lộ
    for (const p of ['/api/status', '/api/customers', '/api/inbox']) assert.equal((await fetch(base + p, { headers: { 'x-forwarded-for': '1.2.3.4' } })).status, 404, 'tunnel ' + p);

    // Webhook sai chữ ký
    assert.equal((await post(base + '/webhook/facebook', {})).status, 403);
    assert.equal((await post(base + '/webhook/zalo-oa', {})).status, 403);
    const fbBody = '{}';
    const fbSig = 'sha256=' + createHmac('sha256', FB_SECRET).update(fbBody).digest('hex');
    assert.equal((await post(base + '/webhook/facebook', fbBody, { 'x-hub-signature-256': fbSig })).status, 200);
    const ping = await post(base + '/webhook/woocommerce', 'webhook_id=1');
    assert.equal(ping.status, 200);
    assert.equal(await ping.text(), 'ok');
    assert.equal((await post(base + '/webhook/woocommerce', { id: 1 })).status, 403);
    assert.equal((await post(base + '/webhook/google-sheet', { ma: 'sai', csv: '' })).status, 403);

    // Qua tunnel/proxy không lộ trang quản trị
    const viaTunnel = await fetch(base + '/', { headers: { 'x-forwarded-for': '1.2.3.4' } });
    assert.ok([200, 404].includes(viaTunnel.status));
    assert.ok(!(await viaTunnel.text()).includes('id="root"'));

    // Trang quản trị và widget
    const home = await fetch(base + '/');
    assert.equal(home.status, 200);
    assert.ok((await home.text()).includes('id="root"'));
    const widget = await fetch(base + '/web/widget.js');
    assert.equal(widget.status, 200);
    assert.match(await widget.text(), /^window\.__KC=/);
    const badCode = await fetch(base + '/web/tin?ma=sai');
    assert.equal(badCode.status, 400);
    assert.deepEqual(await badCode.json(), { loi: 'sai mã' });
  } finally {
    await close();
  }
}));

test('các route GET chính đọc được, bí mật bị che trong cấu hình', withTestDb(async (schema) => {
  const { base, close } = await startKenhServer(schema);
  try {
    const get = (p: string) => fetch(base + p);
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

