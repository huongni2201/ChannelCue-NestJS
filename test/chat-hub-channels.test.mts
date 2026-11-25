import assert from 'node:assert/strict';
import { test } from 'node:test';

const { ChannelRegistry } = await import('../dist/backend/modules/chat-hub/channels/registry.mjs');
const { SentTracker } = await import('../dist/backend/modules/chat-hub/channels/sent-tracker.mjs');

const fake = (id: string, extra: Record<string, unknown> = {}) => ({ id, status: 'ok', send: async () => {}, ...extra });

test('register trùng id thì throw', () => {
  const registry = new ChannelRegistry();
  registry.register(fake('zalo'));
  assert.throws(() => registry.register(fake('zalo')), /zalo/);
});

test('require kênh không có thì throw đúng thông điệp cũ', () => {
  const registry = new ChannelRegistry();
  assert.throws(() => registry.require('khong-co'), { message: 'kênh khong-co không gửi được' });
  assert.equal(registry.get('khong-co'), undefined);
});

test("startAll khởi chạy kênh có start, không chờ vòng lặp vô hạn, không văng lỗi ra ngoài", async () => {
  const registry = new ChannelRegistry();
  const started: string[] = [];
  registry.register(fake("a", { start: () => { started.push("a"); } }));
  registry.register(fake("b"));
  registry.register(fake("c", { start: () => { started.push("c"); return new Promise(() => {}); } }));
  registry.register(fake("d", { start: async () => { throw new Error("hỏng"); } }));
  registry.startAll();
  await new Promise((ok) => setTimeout(ok, 20));
  assert.deepEqual(started, ["a", "c"]);
  assert.deepEqual(registry.all().map((c: { id: string }) => c.id), ["a", "b", "c", "d"]);
});

test('SentTracker nhận ra tin của chính mình đúng một lần', () => {
  const tracker = new SentTracker();
  tracker.add('t', 'xin chào ');
  assert.equal(tracker.consumeIfOwn('t', 'xin chào'), true);
  assert.equal(tracker.consumeIfOwn('t', 'xin chào'), false);
  tracker.add('t', 'a');
  assert.equal(tracker.consumeIfOwn('t', 'khác'), false);
  assert.equal(tracker.consumeIfOwn('khác-luồng', 'a'), false);
});
