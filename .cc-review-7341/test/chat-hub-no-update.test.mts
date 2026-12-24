import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

test('Kênh Chat không còn tự tải và chép đè mã từ upstream', () => {
  const server = readFileSync(path.resolve(import.meta.dirname, '../dist/backend/modules/chat-hub/chat-hub.module.mjs'), 'utf8');
  for (const s of ['kenh-chat.tgz', 'kenh-chat-ban.txt', '/api/cap-nhat', 'lamCapNhat']) assert.ok(!server.includes(s), `module còn "${s}"`);
  const client = readFileSync(path.resolve(import.meta.dirname, '../frontend/build/index.html'), 'utf8');
  for (const s of ['/api/cap-nhat', 'nutCapNhat', 'banMoi']) assert.ok(!client.includes(s), `giao diện còn "${s}"`);
});
