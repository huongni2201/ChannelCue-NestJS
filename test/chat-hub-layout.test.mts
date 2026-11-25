import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const app = path.resolve(import.meta.dirname, '../backend/chat-hub');

test('tsconfig.server.json biên dịch cả thư mục con', () => {
  const config = JSON.parse(readFileSync(path.join(app, 'tsconfig.server.json'), 'utf8'));
  assert.ok(config.include.includes('**/*.mts'));
});

test('bản build có module trong thư mục domain và lib', () => {
  for (const file of ['server.mjs', 'domain/inbox.mjs', 'domain/knowledge-base.mjs', 'lib/web-content.mjs', 'lib/text.mjs']) {
    assert.ok(existsSync(path.join(app, 'dist', file)), `thiếu dist/${file}`);
  }
});
