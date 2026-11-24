import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { handleRequest } from '../dist/src/app.js';

test('dashboard serves the React shell at / and nothing of the old UI', async (t) => {
  const server = createServer(handleRequest);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const { port } = server.address() as { port: number };
  const get = (url: string) => fetch(`http://127.0.0.1:${port}${url}`, { redirect: 'manual' });

  for (const url of ['/', '/index.html']) {
    const shell = await get(url);
    assert.equal(shell.status, 200);
    assert.match(shell.headers.get('content-type') ?? '', /text\/html/);
    assert.match(await shell.text(), /id="root"/);
  }
  // The old per-tab scripts and the old page under /cu/ are gone.
  for (const url of ['/cu/', '/cu', '/app.js', '/style.css']) assert.equal((await get(url)).status, 404, url);
  assert.equal((await get('/favicon.ico')).status, 204);
});
