// Proxy và token: không lộ cho máy chủ đích hay lịch sử chạy; bắt tay TLS có hạn giờ.
import assert from 'node:assert/strict';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { test, type TestContext } from 'node:test';
import { withTestDb } from './helpers/db.mts';

process.env.REVID_DATA_DIR = path.join(os.tmpdir(), `cc-proxy-secrets-${process.pid}`);
const { requestViaProxy } = await import('../dist/backend/modules/social/platforms/proxy.js');
const store = await import('../dist/backend/infrastructure/store.js');
const { query } = await import('../dist/backend/infrastructure/db.js');
const { appendRun, tailRuns, openStore } = await import('../dist/backend/infrastructure/state-store.js');
const { runOp } = await import('../dist/backend/modules/social/queue/runner.js');

const BASIC = Buffer.from('proxyuser:proxypass').toString('base64');

/** Proxy giả: trả 200 cho CONNECT rồi tự trả lời như đích (hoặc im lặng). Ghi lại mọi khối dữ liệu nhận được. */
async function fakeProxy(t: TestContext, { silentAfterConnect = false, body = 'ok' } = {}) {
  const seen: string[] = [];
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      const text = chunk.toString('latin1');
      seen.push(text);
      if (text.startsWith('CONNECT ')) return void socket.write('HTTP/1.1 200 OK\r\n\r\n');
      if (silentAfterConnect) return;
      socket.end(`HTTP/1.1 200 OK\r\ncontent-length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
    });
  });
  const port = await new Promise<number>((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as net.AddressInfo).port)));
  t.after(() => { for (const s of sockets) s.destroy(); server.close(); });
  return { seen, url: `http://proxyuser:proxypass@127.0.0.1:${port}` };
}

/** Bỏ lớp TLS tới đích để proxy giả đọc được đúng những gì đích sẽ nhận. */
function plainTunnel(t: TestContext) {
  t.mock.method(tls, 'connect', (options: { socket: net.Socket }) => {
    process.nextTick(() => options.socket.emit('secureConnect'));
    return options.socket;
  });
}

test('đích https sau proxy không nhận tên/mật khẩu proxy', async (t) => {
  const proxy = await fakeProxy(t);
  plainTunnel(t);
  const headers = { accept: '*/*' };
  await requestViaProxy(proxy.url, { url: 'https://target.test/x', headers, timeoutMs: 2000 });
  assert.match(proxy.seen[0], new RegExp(`Proxy-Authorization: Basic ${BASIC}`));
  assert.doesNotMatch(proxy.seen.slice(1).join(''), /proxy-authorization/i);
  assert.deepEqual(headers, { accept: '*/*' });
});

test('đích http: proxy vẫn nhận xác thực, object header của nơi gọi không bị sửa', async (t) => {
  const proxy = await fakeProxy(t);
  const headers = { accept: '*/*' };
  await requestViaProxy(proxy.url, { url: 'http://target.test/x', headers, timeoutMs: 2000 });
  assert.match(proxy.seen.join(''), new RegExp(`proxy-authorization: Basic ${BASIC}`));
  assert.deepEqual(headers, { accept: '*/*' });
});

test('proxy im lặng sau CONNECT thì báo lỗi trong khoảng timeoutMs', { timeout: 5000 }, async (t) => {
  const proxy = await fakeProxy(t, { silentAfterConnect: true });
  await assert.rejects(requestViaProxy(proxy.url, { url: 'https://target.test/x', timeoutMs: 500 }), /tls via proxy timeout/);
});

const account = (extra: Record<string, unknown>) => ({
  id: 'a', platform: 'facebook', label: 'nick', cookies: { c_user: '1', xs: 'old' }, status: 'ok', ...extra,
});

test('lịch sử chạy không giữ mật khẩu proxy', async (t) => {
  const proxy = await fakeProxy(t);
  plainTunnel(t);
  await withTestDb(async () => {
    await store.initializeStore();
    try {
      store.getDb().accounts = [account({ proxy: proxy.url })];
      const rec = await runOp({ accountId: 'a', opId: 'http.request', params: { url: 'https://www.facebook.com/x', body: '{}' } });
      assert.equal(rec.ok, true);
      assert.doesNotMatch(JSON.stringify([rec, await tailRuns()]), new RegExp(BASIC));
    } finally {
      await store.flushDb();
    }
  })();
});

test('lịch sử chạy không giữ token Facebook, kể cả trong thân phản hồi và bản ghi cũ', async (t) => {
  const token = 'EAAfaketoken123';
  const proxy = await fakeProxy(t, { body: JSON.stringify({ paging: { next: `https://graph.facebook.com/x?access_token=${token}&after=1` } }) });
  plainTunnel(t);
  await withTestDb(async () => {
    await store.initializeStore();
    try {
      store.getDb().accounts = [account({ proxy: proxy.url, extra: { accessToken: token } })];
      const rec = await runOp({ accountId: 'a', opId: 'http.request', params: { url: 'https://graph.facebook.com/me', body: '{}' } });
      assert.match(proxy.seen.join(''), new RegExp(`access_token=${token}`), 'request thật vẫn phải mang token');
      assert.doesNotMatch(JSON.stringify([rec, await tailRuns()]), new RegExp(token));

      await appendRun({ id: 'cu', at: new Date().toISOString(), request: { url: `https://graph.facebook.com/me?access_token=${token}`, headers: { 'proxy-authorization': `Basic ${BASIC}` } } });
      await openStore({});
      const { rows } = await query("SELECT payload FROM cc_runs WHERE json_extract(payload,'$.id')='cu'");
      const old = JSON.parse(rows[0].payload as string);
      assert.equal(old.request.url, 'https://graph.facebook.com/me?access_token=[ẩn]');
      assert.deepEqual(old.request.headers, {});
    } finally {
      await store.flushDb();
    }
  })();
});

test('proxy lưu từ bản cũ (không có http://) vẫn được che mật khẩu', async () => {
  const { maskProxy } = await import('../dist/backend/modules/social/platforms/executor.js');
  for (const raw of ['user:bimat@1.2.3.4:8080', '1.2.3.4:8080:user:bimat', 'ftp user:bimat@1.2.3.4', 'http://user:bimat@1.2.3.4:8080']) {
    assert.doesNotMatch(maskProxy(raw), /bimat/, raw);
  }
  assert.equal(maskProxy('http://user:bimat@1.2.3.4:8080'), 'http://***@1.2.3.4:8080');
  assert.equal(maskProxy(''), '');
});
