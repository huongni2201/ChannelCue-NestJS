import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Script } from 'node:vm';
import { test } from 'node:test';
import { parseCookies, renderTemplate } from '../dist/src/util.js';
import { render, seededRng, variantCount } from '../dist/src/spin.js';
import { listPlatforms } from '../dist/src/ops.js';
import { ROOT, DATA_DIR } from '../dist/src/store.js';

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

test('the dashboard shell is built and the Social page and embedded apps have all browser scripts after build', () => {
  assert.match(readFileSync(path.join(ROOT, 'apps/dashboard/index.html'), 'utf8'), /id="root"/);
  const pages = [
    ['public/index.html', 'dist/client'],
    ['apps/dung-video/trang/index.html', 'apps/dung-video/dist/client'],
    ['apps/dung-video/trang/web.html', 'apps/dung-video/trang'],
  ];
  for (const [page, dir] of pages) {
    const html = readFileSync(path.join(ROOT, page), 'utf8');
    const scripts = [...html.matchAll(/<script\s+src="\/([^"]+)"/g)];
    assert.ok(scripts.length, `No scripts found in ${page}`);
    for (const [, script] of scripts) {
      const file = path.join(ROOT, dir, script);
      assert.doesNotThrow(() => new Script(readFileSync(file, 'utf8'), { filename: file }));
    }
  }
  const widget = path.join(ROOT, 'apps/kenh-chat/dist/client/web-widget.js');
  assert.doesNotThrow(() => new Script(readFileSync(widget, 'utf8'), { filename: widget }));
});
