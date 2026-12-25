import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const { ZaloPersonal } = await import('../dist/backend/modules/chat-hub/channels/zalo-personal.mjs');

test('Zalo cá nhân mất kết nối thì sau 30 giây tự gọi start() để nối lại, không văng lỗi', async () => {
  const errors: string[] = [];
  const channel = new ZaloPersonal({
    id: 'zalo', sessionFile: '/nonexistent/zalo-session.json', replyEngine: {}, inbox: {}, getConfig: () => ({}),
    reportError: (_channel: string, message: string) => errors.push(message),
  });
  const handlers: Record<string, () => void> = {};
  await channel._attachListeners({ listener: { on: (event: string, fn: () => void) => { handlers[event] = fn; }, start: () => {} } });

  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let restarts = 0;
    channel.start = async () => { restarts++; };
    handlers.closed();
    assert.match(channel.status, /đang nối lại/);
    mock.timers.tick(30000);
    assert.equal(restarts, 1);
  } finally { mock.timers.reset(); }
  assert.deepEqual(errors, []);
});

test('QR cũ sau khi tạo QR mới hoặc ngắt không được cập nhật phiên', async () => {
  const channel = new ZaloPersonal({
    id: 'zalo', sessionFile: '/nonexistent/zalo-session.json', replyEngine: {}, inbox: {}, getConfig: () => ({}),
    reportError: () => {},
  });
  const callbacks: ((event: unknown) => void)[] = [];
  const pending: ReturnType<typeof Promise.withResolvers<unknown>>[] = [];
  class FakeZalo {
    loginQR(_options: unknown, callback: (event: unknown) => void) {
      callbacks.push(callback);
      const call = Promise.withResolvers<unknown>();
      pending.push(call);
      return call.promise;
    }
  }
  channel._client = async () => ({ Zalo: FakeZalo, QrEvent: { QRCodeGenerated: 1, GotLoginInfo: 2 } });
  await channel.scanQr();
  await channel.scanQr();
  callbacks[0]({ type: 1, data: { image: 'old' } });
  assert.equal(channel.qr, null);
  callbacks[1]({ type: 1, data: { image: 'new' } });
  assert.match(channel.qr, /new$/);
  channel.stop();
  callbacks[1]({ type: 2, data: { fake: true } });
  let stopped = 0;
  pending[1].resolve({ listener: { stop: () => stopped++ } });
  pending[0].reject(new Error('old'));
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(stopped, 1);
  assert.equal(channel.api, null);
  assert.equal(channel.status, 'chưa nối');
  assert.equal(channel.qr, null);
});

const sessionChannel = (sessionFile: string, errors: string[] = []) => new ZaloPersonal({
  id: 'zalo', sessionFile, replyEngine: {}, inbox: {}, getConfig: () => ({}), reportError: (_k: string, m: string) => errors.push(m),
});
const withSession = async (fn: (file: string) => Promise<void> | void) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cc-zalo-'));
  const file = path.join(dir, 'zalo-session.json');
  writeFileSync(file, JSON.stringify({ cookie: [], imei: 'x', userAgent: 'x' }));
  try { await fn(file); } finally { rmSync(dir, { recursive: true, force: true }); }
};

test('tắt app giữ phiên Zalo; chỉ ngắt kết nối mới xoá', () => withSession((file) => {
  const channel = sessionChannel(file);
  channel.stop();
  assert.equal(existsSync(file), true);
  channel.disconnect();
  assert.equal(existsSync(file), false);
}));

test('nối lại lỗi mạng thì thử tiếp với thời gian chờ tăng dần tới khi được', () => withSession(async (file) => {
  const channel = sessionChannel(file);
  let attempts = 0;
  class FakeZalo {
    async login() {
      if (++attempts < 3) throw new TypeError('fetch failed');
      return { listener: { on: () => {}, start: () => {}, stop: () => {} } };
    }
  }
  channel._client = async () => ({ Zalo: FakeZalo });
  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await channel.start();
    assert.match(channel.status, /đang thử lại/);
    mock.timers.tick(30_000); await flush();
    assert.equal(attempts, 2);
    mock.timers.tick(30_000); await flush();
    assert.equal(attempts, 2, 'lần sau phải chờ lâu hơn');
    mock.timers.tick(30_000); await flush();
    assert.equal(channel.status, 'đang chạy');
    channel.stop();
  } finally { mock.timers.reset(); }
}));

test('Zalo từ chối phiên thì báo quét QR, không thử lại; stop() huỷ lượt chờ', () => withSession(async (file) => {
  const channel = sessionChannel(file);
  let attempts = 0;
  let failure = Object.assign(new Error('Đăng nhập thất bại'), { name: 'ZcaApiError' });
  class FakeZalo { async login() { attempts++; throw failure; } }
  channel._client = async () => ({ Zalo: FakeZalo });
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await channel.start();
    assert.match(channel.status, /quét QR/);
    mock.timers.tick(600_000);
    assert.equal(attempts, 1);
    failure = new TypeError('fetch failed');
    await channel.start();
    channel.stop();
    mock.timers.tick(600_000);
    assert.equal(attempts, 2);
  } finally { mock.timers.reset(); }
}));
