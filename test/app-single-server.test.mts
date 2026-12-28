import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';
import { startMainServer } from './helpers/main-server.mts';

/** fetch không cho đổi Host, nên dùng http thô để giả tên miền lạ trỏ về 127.0.0.1. */
const statusWithHost = (base: string, url: string, host: string) => new Promise<number>((ok, fail) => {
  http.get(base + url, { headers: { host } }, (res) => { res.resume(); ok(res.statusCode!); }).on('error', fail);
});

const root = path.resolve(import.meta.dirname, '..');
const sources = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const file = path.join(dir, name);
  if (name === 'node_modules' || name === 'client') return [];
  if (statSync(file).isDirectory()) return sources(file);
  return /\.m?ts$/.test(name) && !name.endsWith('.d.ts') ? [file] : [];
});

test('backend chỉ có một NestFactory.create và một listener', () => {
  const code = sources(path.join(root, 'backend'))
    .filter((file) => !file.includes(`${path.sep}video-studio${path.sep}src${path.sep}`) && !file.endsWith('web-widget.ts'))
    .map((file) => [path.relative(root, file), readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')] as const);
  const using = (needle: RegExp) => code.filter(([, text]) => needle.test(text)).map(([file]) => file.split(path.sep).join('/'));
  assert.deepEqual(using(/NestFactory\s*\.\s*create\s*[<(]/), ['backend/server.ts']);
  assert.deepEqual(using(/\.listen\s*\(/), ['backend/server.ts']);
});

test('một lần khởi động phục vụ Social, Kênh Chat, Video Studio và dashboard qua cùng listener', withTestDb(async () => {
  const { base, close } = await startMainServer();
  const get = (url: string, init: RequestInit = {}) => fetch(base + url, { redirect: 'manual', ...init });
  const ownPage = { 'sec-fetch-site': 'same-origin' };
  try {
    // Health: mọi module báo sẵn sàng, hình dạng `apps` giữ nguyên
    const health = await (await get('/api/health')).json();
    assert.equal(health.ok, true);
    assert.deepEqual(health.apps, { 'chat-hub': { ok: true }, 'video-studio': { ok: true }, 'content-review': { ok: true } });

    // Social API + dashboard SPA
    assert.equal((await get('/api/state')).status, 200);
    const nope = await get('/api/khong-co');
    assert.equal(nope.status, 404);
    assert.match((await nope.json()).error, /no route/);
    for (const url of ['/', '/video-studio', '/inbox/message']) {
      const shell = await get(url);
      assert.equal(shell.status, 200, url);
      assert.match(await shell.text(), /id="root"/, url);
    }

    // Route của Kênh Chat không bị SPA che
    const chatStatus = await get('/chat-hub/api/status');
    assert.equal(chatStatus.status, 200);
    assert.ok('channels' in (await chatStatus.json()));
    assert.deepEqual(await (await get('/chat-hub/api/khong-co')).json(), { error: 'Không có đường dẫn này.' });

    // Video Studio dưới /video-studio: route thật, 404 JSON riêng, upload qua server chính
    const machine = await get('/video-studio/machine', { headers: ownPage });
    assert.equal(machine.status, 200);
    assert.equal(typeof (await machine.json()).capabilities, 'object');
    const missing = await get('/video-studio/khong-co', { headers: ownPage });
    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), { error: 'Không có' });
    const projectId = 'abcdef0123456789abcdef0123456789';
    const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de', 'hex');
    const upload = await get(`/video-studio/create/assets/${projectId}/anh.png`, { method: 'POST', headers: { ...ownPage, 'content-type': 'image/png' }, body: png });
    assert.equal(upload.status, 200);
    const uploaded = await upload.json();
    assert.equal(uploaded.kind, 'image');
    assert.equal((await get('/video-studio' + uploaded.url, { headers: ownPage })).status, 200);
    // Không phải trang của chính mình thì không được tải lên
    const foreign = await get(`/video-studio/create/assets/${projectId}/anh.png`, { method: 'POST', headers: { origin: 'http://localhost:9', 'content-type': 'image/png' }, body: png });
    assert.equal(foreign.status, 403);
    // Preflight CORS của Video Studio được trả bởi gateway riêng của nó
    const preflight = await get('/video-studio/search', { method: 'OPTIONS', headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'POST' } });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'http://localhost:5173');

    // Cổng chung chặn Host lạ (DNS rebinding) ở mọi module
    for (const url of ['/api/state', '/chat-hub/api/status', '/video-studio/machine']) {
      assert.equal(await statusWithHost(base, url, 'evil.example'), 403, url);
    }
    // Qua tunnel chỉ vào được phần công khai của Kênh Chat; Video Studio và API Social thì không
    const tunnel = { 'x-forwarded-for': '1.2.3.4' };
    for (const url of ['/api/state', '/video-studio/machine', '/']) assert.equal((await get(url, { headers: tunnel })).status, 403, 'tunnel ' + url);
  } finally {
    await close();
  }
}));
