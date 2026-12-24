import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const src = path.resolve(import.meta.dirname, '../frontend/src');

// A menu entry with no page in the registry would open a blank screen; catch it without a browser.
test('every dashboard menu key has a page in the registry', () => {
  const nav = readFileSync(path.resolve(src, '../../shared/nav.ts'), 'utf8');
  const registry = readFileSync(path.join(src, 'app/routing/registry.tsx'), 'utf8');
  const navKeys = new Set([...nav.matchAll(/\bt\("([^"]+)"/g)].map((m) => m[1]).concat([...nav.matchAll(/\["([a-z][\w:-]*)", "[^"]+"\]/g)].map((m) => m[1])));
  const pageKeys = new Set([...registry.matchAll(/^\s+"?([a-z][\w:-]*)"?: \{/gm)].map((m) => m[1]));
  assert.ok(navKeys.size > 30, `parsed only ${navKeys.size} menu keys`);
  assert.deepEqual([...navKeys].filter((k) => !pageKeys.has(k)), []);
});
