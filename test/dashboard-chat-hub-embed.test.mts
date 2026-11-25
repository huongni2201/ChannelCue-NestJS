import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

test('Dashboard chat-hub tab is native React, not an iframe', () => {
  const registry = read('frontend/src/app/routing/registry.tsx');
  assert.match(registry, /"chat-hub": \{ component: /);
  assert.doesNotMatch(registry, /\/chat-hub\/admin|\/board\//);
});

test('Chat Hub never injects REVIDAPI_KEY into served HTML', () => {
  assert.doesNotMatch(read('backend/modules/chat-hub/http/controllers/static.controller.mts'), /REVIDAPI_KEY/);
});

test('no request forwarding between HTTP servers; Chat Hub API calls carry the /chat-hub prefix', () => {
  assert.equal(existsSync(path.join(root, 'backend/src/embedded-apps.ts')), false);
  assert.match(read('frontend/src/features/chat-hub/api.ts'), /baseURL: "\/chat-hub"/);
});
