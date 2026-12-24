import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AppLifecycle } from '../dist/backend/infrastructure/lifecycle.js';

test('module nghiệp vụ lỗi chỉ báo ok:false, lõi chạy trước và tắt sau cùng', async () => {
  const events: string[] = [];
  const lifecycle = new AppLifecycle();
  lifecycle.register('social', { start: () => { events.push('start social'); }, stop: () => { events.push('stop social'); } }, { critical: true });
  lifecycle.register('chat-hub', { start: () => { throw new Error('hỏng DB'); }, stop: () => { events.push('stop chat-hub'); } });
  lifecycle.register('video-studio', { start: async () => { events.push('start video-studio'); }, stop: () => { events.push('stop video-studio'); } });

  assert.equal(lifecycle.isReady('video-studio'), false);
  await lifecycle.startAll();
  assert.equal(events[0], 'start social');
  assert.deepEqual(lifecycle.status(), { 'chat-hub': { ok: false }, 'video-studio': { ok: true } });   // lõi không hiện trong `apps`
  assert.equal(lifecycle.isReady('chat-hub'), false);

  await lifecycle.stopAll();
  assert.equal(events.at(-1), 'stop social');
  assert.deepEqual(lifecycle.status(), { 'chat-hub': { ok: false }, 'video-studio': { ok: false } });
});

test('lõi khởi động lỗi thì startAll ném lỗi để server dừng', async () => {
  const lifecycle = new AppLifecycle();
  lifecycle.register('social', { start: () => { throw new Error('boot lỗi'); } }, { critical: true });
  await assert.rejects(() => lifecycle.startAll(), /boot lỗi/);
});
