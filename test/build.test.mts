import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Script } from 'node:vm';
import { test } from 'node:test';
import { parseCookies, renderTemplate } from '../dist/src/core/util.js';
import { render, seededRng, variantCount } from '../dist/src/core/spin.js';
import { listPlatforms } from '../dist/src/platforms/ops.js';
import { ROOT, DATA_DIR } from '../dist/src/core/store.js';

test('compiled modules still use the repository root for manifests and data', () => {
  assert.equal(ROOT, path.resolve(import.meta.dirname, '..'));
  assert.equal(DATA_DIR, path.resolve(process.env.REVID_DATA_DIR || path.join(ROOT, 'data')));
  const platforms = listPlatforms().map(platform => platform.platform);
  for (const platform of ['facebook', 'tiktok', 'zalo']) {
    assert.ok(platforms.includes(platform), `Missing manifest for ${platform}`);
  }
});

test('cookie parsing and template rendering work after compilation', () => {
  assert.deepEqual(parseCookies('user=demo; mode=local'), { user: 'demo', mode: 'local' });
  assert.equal(renderTemplate('q={{value|url}}', { value: 'mây trắng' }), 'q=m%C3%A2y%20tr%E1%BA%AFng');
  assert.throws(() => renderTemplate('{{missing}}'), /missing variable/);
  assert.equal(variantCount('{a|{b|c}}'), 3);
  const output = render('Chào {{name}} {bạn|nhé}', { name: 'Mây' }, { rng: seededRng(1) });
  assert.match(output, /^Chào Mây (bạn|nhé)$/);
});

test('the dashboard shell and the Video Studio page are built, and Chat Hub has its widget script', () => {
  assert.match(readFileSync(path.join(ROOT, 'apps/dashboard/index.html'), 'utf8'), /id="root"/);
  // studio.html is the Vite build of apps/video-studio/ui: its module script and stylesheet must exist next to it.
  const studio = readFileSync(path.join(ROOT, 'apps/video-studio/web/studio.html'), 'utf8');
  for (const asset of ['studio.js', 'studio.css']) {
    assert.ok(studio.includes(`./${asset}`), `studio.html does not reference ${asset}`);
    assert.ok(readFileSync(path.join(ROOT, 'apps/video-studio/web', asset), 'utf8').length > 100);
  }
  const widget = path.join(ROOT, 'apps/chat-hub/dist/client/web-widget.js');
  assert.doesNotThrow(() => new Script(readFileSync(widget, 'utf8'), { filename: widget }));
});
