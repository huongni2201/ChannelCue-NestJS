import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { handleRequest } from '../dist/src/app.js';

test('dashboard serves the React shell at / and the legacy UI at /cu/', async (t) => {
  const server = createServer(handleRequest);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const { port } = server.address() as { port: number };
  const get = (url: string) => fetch(`http://127.0.0.1:${port}${url}`, { redirect: 'manual' });

  const shell = await get('/');
  assert.equal(shell.status, 200);
  assert.match(await shell.text(), /id="root"/);

  const legacy = await get('/cu/');
  assert.equal(legacy.status, 200);
  assert.match(await legacy.text(), /data-tab="overview"/);

  assert.equal((await get('/app.js')).status, 200);

  const bare = await get('/cu');
  assert.equal(bare.status, 302);
  assert.equal(bare.headers.get('location'), '/cu/');
});
