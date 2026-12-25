import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ALL_KEYS } from '../dist/shared/nav.js';

const src = path.resolve(import.meta.dirname, '../frontend/src');

// A menu entry with no page in the registry would open a blank screen; catch it without a browser.
test('every dashboard menu key has a page in the registry', () => {
  const registry = readFileSync(path.join(src, 'app/routing/registry.tsx'), 'utf8');
  const pageKeys = new Set([...registry.matchAll(/^\s+"?([a-z][\w:-]*)"?: \{/gm)].map((m) => m[1]));
  assert.ok(ALL_KEYS.size > 30, `only ${ALL_KEYS.size} menu keys`);
  assert.deepEqual([...ALL_KEYS].filter((k) => !pageKeys.has(k)), []);
});
