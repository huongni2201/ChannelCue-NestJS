import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createTunnelState, startQuickTunnel, stopQuickTunnel } from '../dist/backend/modules/chat-hub/tunnel/cloudflared.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tunnel-'));
// Không bao giờ mở đường hầm thật trong test.
process.env.CLOUDFLARED = path.join(dir, 'khong-co-cloudflared');
delete process.env.KHONG_DUONG_HAM;
after(() => fs.rmSync(dir, { recursive: true, force: true }));

function start(backendUrl: string) {
  process.env.BACKEND_URL = backendUrl;
  const state = createTunnelState();
  startQuickTunnel({ state, config: {} as never, dataDir: dir, appDir: dir, port: 1 });
  const result = { origin: state.origin, spawned: !!state.proc };
  stopQuickTunnel(state);
  return result;
}

test('BACKEND_URL https: dùng tên miền riêng, không mở đường hầm tạm', () => {
  assert.deepEqual(start(' https://bot.example.com/ '), { origin: 'https://bot.example.com', spawned: false });
});

test('BACKEND_URL không phải https: bỏ qua, mở đường hầm tạm như cũ', () => {
  assert.deepEqual(start('http://localhost:8788'), { origin: '', spawned: true });
});
