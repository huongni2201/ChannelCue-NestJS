import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const root = path.resolve(import.meta.dirname, '..');

test('tsconfig.json biên dịch cả chat-hub và video-studio vào dist/backend', () => {
  const config = JSON.parse(readFileSync(path.join(root, 'tsconfig.json'), 'utf8'));
  assert.ok(config.include.includes('backend/**/*.mts'));
});

test('bản build có module trong thư mục domain và lib', () => {
  for (const file of ['chat-hub.module.mjs', 'domain/inbox.mjs', 'domain/knowledge-base.mjs', 'lib/web-content.mjs', 'lib/text.mjs']) {
    assert.ok(existsSync(path.join(root, 'dist/backend/modules/chat-hub', file)), `thiếu dist/backend/modules/chat-hub/${file}`);
  }
});
