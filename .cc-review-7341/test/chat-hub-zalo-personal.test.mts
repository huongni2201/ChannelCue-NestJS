import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

const { ZaloPersonal } = await import('../dist/backend/modules/chat-hub/channels/zalo-personal.mjs');

test('Zalo cá nhân mất kết nối thì sau 30 giây tự gọi start() để nối lại, không văng lỗi', async () => {
  const errors: string[] = [];
  const channel = new ZaloPersonal({
    id: 'zalo', sessionFile: '/nonexistent/zalo-phien.json', replyEngine: {}, inbox: {}, getConfig: () => ({}),
    reportError: (_kenh: string, message: string) => errors.push(message),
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
    id: 'zalo', sessionFile: '/nonexistent/zalo-phien.json', replyEngine: {}, inbox: {}, getConfig: () => ({}),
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
