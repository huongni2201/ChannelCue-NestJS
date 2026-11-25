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
