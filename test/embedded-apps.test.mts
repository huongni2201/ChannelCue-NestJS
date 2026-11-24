import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const root = path.resolve(import.meta.dirname, '..');

test('embedded apps recover when missing build files are restored', { timeout: 15_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'channelcue-embedded-'));
  const video = 'apps/dung-video';
  const chat = 'apps/kenh-chat';
  const chatServer = path.join(dir, chat, 'dist/server.mjs');
  const videoScript = path.join(dir, video, 'dist/client/trang.js');
  const files = [
    'dist/src/embedded-apps.js',
    `${video}/dist/server.mjs`, `${video}/dist/http.mjs`, `${video}/dist/make-video.mjs`, `${video}/dist/trend-research.mjs`,
    `${video}/dist/client/trang.js`,
    `${video}/trang/web.html`, `${video}/trang/web.js`, `${video}/trang/web.css`, `${video}/trang/trang.css`,
    `${chat}/quan-tri.html`, `${chat}/dist/client/web-widget.js`,
  ];
  for (const file of files) {
    await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
    await copyFile(path.join(root, file), path.join(dir, file));
  }
  await writeFile(path.join(dir, 'package.json'), '{"type":"module"}');
  await symlink(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'junction');   // dung-video imports axios
  await mkdir(path.join(dir, 'dist/src/core'), { recursive: true });
  await writeFile(path.join(dir, 'dist/src/core/store.js'), `export const ROOT = ${JSON.stringify(dir)};`);
  const runner = path.join(dir, 'server.mjs');
  await writeFile(runner, `
    import { createServer } from 'node:http';
    import { forward, status } from './dist/src/embedded-apps.js';
    const server = createServer(async (req, res) => {
      if (req.url === '/status') return res.end(JSON.stringify(await status()));
      await forward(req, res);
    });
    server.listen(0, '127.0.0.1', () => process.send(server.address().port));
  `);
  const child = fork(runner, { env: { ...process.env, KENH_DATA: path.join(dir, 'chat-data') } });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exit = once(child, 'exit');
      child.kill();
      await exit;
    }
    await rm(dir, { recursive: true, force: true });
  });
  const [port] = await once(child, 'message', { signal: AbortSignal.timeout(5000) });
  const get = (url: string) => fetch(`http://127.0.0.1:${port}${url}`, { signal: AbortSignal.timeout(2000) });

  const unavailable = await get('/kenh-chat/quan-tri');
  assert.equal(unavailable.status, 503);
  assert.match(unavailable.headers.get('content-type') ?? '', /application\/json/);
  assert.equal((await (await get('/status')).json())['kenh-chat'].ok, false);

  await writeFile(chatServer, `
    import { createServer } from 'node:http';
    export const server = createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/javascript' });
      res.end('/* chat */');
    });
  `);
  const chatResponses = await Promise.all([get('/kenh-chat/quan-tri'), get('/kenh-chat/quan-tri')]);
  for (const response of chatResponses) {
    assert.equal(response.status, 200);
    assert.equal(await response.text(), '/* chat */');
  }
  await rename(videoScript, videoScript + '.bak');
  assert.equal((await get('/dung-video/trang.js')).status, 404);
  assert.equal((await (await get('/status')).json())['dung-video'].ok, false);
  await rename(videoScript + '.bak', videoScript);
  assert.equal((await get('/dung-video/trang.js')).status, 200);
  assert.deepEqual(await (await get('/status')).json(), {
    'kenh-chat': { ok: true },
    'dung-video': { ok: true },
  });
});
