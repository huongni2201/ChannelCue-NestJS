import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const kc = (p: string) => readFileSync(path.resolve(import.meta.dirname, '../apps/kenh-chat', p), 'utf8');

test('Kênh Chat không còn tự tải và chép đè mã từ upstream', () => {
  const server = kc('dist/server.mjs');
  for (const s of ['kenh-chat.tgz', 'kenh-chat-ban.txt', '/api/cap-nhat', 'lamCapNhat']) assert.ok(!server.includes(s), `server còn "${s}"`);
  const client = kc('dist/client/quan-tri.js');
  for (const s of ['/api/cap-nhat', 'nutCapNhat', 'banMoi']) assert.ok(!client.includes(s), `giao diện còn "${s}"`);
  assert.ok(!kc('quan-tri.html').includes('banMoi'));
});
