import assert from 'node:assert/strict';
import { createHmac, randomBytes, scryptSync } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { fork } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb, voiSchema } from './helpers/db.mts';

const OWNER_PASSWORD = 'test-pass';
const STAFF_PASSWORD = 'staff-pass';
const FB_SECRET = 'fb-secret';

function hashStaffPassword(password: string) {
  const salt = randomBytes(12).toString('hex');
  return `${salt}:${scryptSync(password, salt, 32).toString('hex')}`;
}

/** Chạy dist/server.mjs trong tiến trình con với dữ liệu tạm và schema test, nghe cổng ngẫu nhiên. */
async function startKenhServer(schema: string) {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'kenh-char-'));
  writeFileSync(path.join(dataDir, 'cau-hinh.json'), JSON.stringify({
    staff: [{ id: 'n1', name: 'A', department: 'ban-hang', passwordHash: hashStaffPassword(STAFF_PASSWORD) }],
    facebook: { appSecret: FB_SECRET, pages: [] },
    zaloOA: { oaSecretKey: 'oa-secret', appId: 'app1' },
  }));
  return voiSchema(schema, async () => {
    const env = { ...process.env, REVID_GOP: '1', KHONG_DUONG_HAM: '1', KENH_DATA: dataDir, MAT_KHAU: OWNER_PASSWORD };
    for (const k of ['REVIDAPI_KEY', 'TU_VAN_HANH', 'KENH_BANG_DIR', 'CHO_QUAN_TRI_HTTPS']) delete env[k];
    const child = fork(path.join(import.meta.dirname, 'helpers/kenh-server-child.mts'), { env, execArgv: [] });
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

async function login(base: string, password: string, headers: Record<string, string> = {}) {
  const r = await post(base + '/api/login', { password }, headers);
  return { status: r.status, cookie: (r.headers.get('set-cookie') || '').split(';')[0], body: await r.json().catch(() => ({})) };
}

test('Kênh Chat server giữ hành vi route, đăng nhập, quyền và webhook', withTestDb(async (schema) => {
  const { base, close } = await startKenhServer(schema);
  try {
    // Route /api cần đăng nhập
    for (const [method, p] of [
      ['GET', '/api/status'], ['GET', '/api/config'], ['POST', '/api/config'], ['GET', '/api/inbox'],
      ['POST', '/api/inbox/send'], ['GET', '/api/erp/doi'], ['POST', '/api/erp/ghi'], ['POST', '/api/documents'],
      ['GET', '/api/journal'], ['GET', '/api/stats'], ['POST', '/api/custom-domain'], ['POST', '/api/zalo/qr'],
      ['POST', '/api/logout'], ['GET', '/api/khong-co'],
    ] as const) {
      const r = await fetch(base + p, { method });
      assert.equal(r.status, 401, `${method} ${p}`);
      assert.deepEqual(await r.json(), { loi: 'Chưa đăng nhập.' }, `${method} ${p}`);
    }
    assert.equal((await fetch(base + '/khong-co')).status, 404);

    // Đăng nhập chủ
    assert.deepEqual((await login(base, 'sai-mat-khau')).body, { loi: 'Sai mật khẩu.' });
    const owner = await login(base, OWNER_PASSWORD);
    assert.equal(owner.status, 200);
    assert.match(owner.cookie, /^phien=/);
    { const r = await fetch(base + '/api/status', { headers: { cookie: owner.cookie } }); assert.equal(r.status, 200, await r.clone().text()); }
    const unknown = await fetch(base + '/api/khong-co', { headers: { cookie: owner.cookie } });
    assert.equal(unknown.status, 404);
    assert.deepEqual(await unknown.json(), { loi: 'Không có đường dẫn này.' });

    // Nhân viên chỉ dùng Hộp thư
    const staff = await login(base, STAFF_PASSWORD);
    assert.equal(staff.status, 200);
    const forbidden = await fetch(base + '/api/config', { headers: { cookie: staff.cookie } });
    assert.equal(forbidden.status, 403);
    assert.deepEqual(await forbidden.json(), { loi: 'Tài khoản nhân viên chỉ dùng Hộp thư.' });
    assert.equal((await fetch(base + '/api/inbox', { headers: { cookie: staff.cookie } })).status, 200);
    assert.equal((await fetch(base + '/api/status', { headers: { cookie: staff.cookie } })).status, 200);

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

test('sai mật khẩu 10 lần thì lần 11 trả 429', withTestDb(async (schema) => {
  const { base, close } = await startKenhServer(schema);
  try {
    for (let i = 0; i < 10; i++) assert.equal((await login(base, 'sai')).status, 401);
    assert.equal((await login(base, 'sai')).status, 429);
    assert.equal((await login(base, OWNER_PASSWORD)).status, 429);   // bị chặn theo IP, kể cả khi đúng
  } finally {
    await close();
  }
}));

test('chủ đọc được các route GET chính và đăng xuất xoá phiên', withTestDb(async (schema) => {
  const { base, close } = await startKenhServer(schema);
  try {
    const { cookie } = await login(base, OWNER_PASSWORD);
    const get = (p: string) => fetch(base + p, { headers: { cookie } });
    for (const p of ['/api/inbox', '/api/customers', '/api/learning', '/api/journal', '/api/custom-domain', '/api/erp/toi', '/api/erp/dem', '/api/erp/doi']) {
      assert.equal((await get(p)).status, 200, p);
    }
    assert.deepEqual(Object.keys(await (await get('/api/status')).json()).sort().slice(0, 3), ['apiError', 'channels', 'config']);
    const stats = await get('/api/stats?days=7');
    assert.equal(stats.status, 200);
    assert.deepEqual(await (await get('/api/custom-domain')).json().then((j) => j.running), false);
    assert.equal((await get('/api/erp/csv-khong-co')).status, 404);
    // Bí mật bị che trong cấu hình gửi ra giao diện
    const status = await (await get('/api/status')).json();
    assert.equal(status.config.password, undefined);
    assert.equal(status.config.staff[0].name, 'A');
    assert.equal(status.config.staff[0].passwordHash, undefined);
    // Đăng xuất
    const out = await fetch(base + '/api/logout', { method: 'POST', headers: { cookie } });
    assert.equal(out.status, 200);
    assert.equal((await get('/api/status')).status, 401);
  } finally {
    await close();
  }
}));

