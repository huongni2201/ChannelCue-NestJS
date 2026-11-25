import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

test('Dashboard chat-hub tab is native React, not an iframe of the admin page', () => {
  const registry = read('frontend/src/tabs/registry.tsx');
  assert.match(registry, /"chat-hub": \{ component: /);
  assert.doesNotMatch(registry, /\/chat-hub\/admin|\/board\//);
});

test('Chat Hub never injects REVIDAPI_KEY into served HTML', () => {
  assert.doesNotMatch(read('backend/chat-hub/http/controllers/static.controller.mts'), /REVIDAPI_KEY/);
});

test('embedded apps get no HTML rewrite shim; Chat Hub sets its own API prefix', () => {
  assert.doesNotMatch(read('backend/src/embedded-apps.ts'), /__gop|shimJs/);
  assert.match(read('frontend/src/staff/main.tsx'), /setApiBase\(location\.pathname\.match\(/);
});
