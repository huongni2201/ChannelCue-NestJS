import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { handleRequest } from '../dist/src/app.js';
import { ALL_KEYS, dashboardPath } from '../dist/apps/dashboard/web/src/nav.js';

test('dashboard serves the React shell at / and nothing of the old UI', async (t) => {
  const server = createServer(handleRequest);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const { port } = server.address() as { port: number };
  const get = (url: string) => fetch(`http://127.0.0.1:${port}${url}`, { redirect: 'manual' });

  for (const url of ['/', '/index.html', '/video-studio', '/video-studio?from=dashboard', '/post/calendar', '/post/facebook', '/post/tiktok', '/analytics/tiktok', '/analytics/facebook', '/inbox/message', '/inbox/chat']) {
    const shell = await get(url);
    assert.equal(shell.status, 200);
    assert.match(shell.headers.get('content-type') ?? '', /text\/html/);
    const html = await shell.text();
    assert.match(html, /id="root"/);
    assert.match(html, /\/channelcue-extension\.zip/);
  }
  // Every nav key has its own URL, and each one serves the shell (so a reload or a shared link opens the right tab).
  const paths = [...ALL_KEYS].map(dashboardPath);
  assert.equal(new Set(paths).size, paths.length, 'two nav keys share one URL');
  for (const url of paths) assert.equal((await get(url)).status, 200, url);
  const expectedZip = await readFile(new URL('../apps/dashboard/assets/channelcue-extension.zip', import.meta.url));
  for (const url of ['/channelcue-extension.zip', '/revidapi-social-extension.zip', '/extension.zip']) {
    const download = await get(url);
    assert.equal(download.status, 200, url);
    assert.equal(download.headers.get('content-type'), 'application/zip');
    assert.equal(download.headers.get('content-disposition'), 'attachment; filename="channelcue-extension.zip"');
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), expectedZip);
  }
  // The old per-tab scripts and the old page under /cu/ are gone.
  for (const url of ['/cu/', '/cu', '/app.js', '/style.css', '/api/nonexistent', '/video-studio-unknown', '/mk-rotate', '/mk-bump', '/analytics', '/an-tiktok', '/post-facebook']) assert.equal((await get(url)).status, 404, url);
  assert.equal((await get('/favicon.ico')).status, 204);
});
