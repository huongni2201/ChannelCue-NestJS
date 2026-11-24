import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

test('Dashboard chat-hub tab opens the admin inbox in embed mode, not the optional /board', () => {
  const registry = read('apps/dashboard/web/src/tabs/registry.tsx');
  assert.match(registry, /src: "\/chat-hub\/admin\?embed=inbox"/);
  assert.doesNotMatch(registry, /\/board\//);
  // the built admin page must understand ?embed= (catches a stale committed admin.html)
  assert.match(read('apps/chat-hub/admin.html'), /URLSearchParams\(location\.search\)\.get\([`"']embed[`"']\)/);
});

test('Chat Hub never injects REVIDAPI_KEY into served HTML', () => {
  assert.doesNotMatch(read('apps/chat-hub/http/controllers/static.controller.mts'), /REVIDAPI_KEY/);
});

test('embedded apps get no HTML rewrite shim; Chat Hub sets its own API prefix', () => {
  assert.doesNotMatch(read('src/embedded-apps.ts'), /__gop|shimJs/);
  assert.match(read('apps/chat-hub/web/src/api/client.ts'), /baseURL: location\.pathname\.match\(/);
});
