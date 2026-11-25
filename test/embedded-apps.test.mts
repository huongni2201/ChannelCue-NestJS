import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const root = path.resolve(import.meta.dirname, '..');

test('embedded apps recover when missing build files are restored', { timeout: 30_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'channelcue-embedded-'));
  const video = 'backend/video-studio';
  const chat = 'backend/chat-hub';
  const chatServer = path.join(dir, chat, 'dist/server.mjs');
  const videoScript = path.join(dir, 'frontend/build/studio.js');
  const files = [
    'dist/backend/src/embedded-apps.js',
    'dist/backend/src/core/logger.js',
    'dist/backend/src/core/util.js',
    `${video}/dist/server.mjs`, `${video}/dist/app.mjs`, `${video}/dist/controller.mjs`, `${video}/dist/service.mjs`, `${video}/dist/http.mjs`, `${video}/dist/render-storyboard.mjs`, `${video}/dist/trend-research.mjs`, `${video}/dist/logger.mjs`,
    'frontend/build/studio.html', 'frontend/build/studio.js', 'frontend/build/studio.css',
    'frontend/build/admin.html', `${chat}/dist/client/web-widget.js`,
  ];
  for (const file of files) {
    await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
    await copyFile(path.join(root, file), path.join(dir, file));
  }
  await writeFile(path.join(dir, 'package.json'), '{"type":"module"}');
  await symlink(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'junction');   // video-studio imports axios
  await mkdir(path.join(dir, 'dist/backend/src/core'), { recursive: true });
  await writeFile(path.join(dir, 'dist/backend/src/core/store.js'), `export const ROOT = ${JSON.stringify(dir)};`);
  await mkdir(path.join(dir, 'dist/backend/src/ai/webchat'), { recursive: true });
  await writeFile(
    path.join(dir, 'dist/backend/src/ai/webchat/run.js'),
    `const off = () => ({ ready: false, provider: '', providerLabel: '', accountLabel: '', problem: '', providers: [] });
export const askWebChat = async () => ({ text: '', provider: '' });
export const makeWebMedia = async () => ({ buf: Buffer.alloc(0), type: 'image/png', provider: '' });
export const webChatStatus = off;
export const webMediaStatus = off;
export const webVideoStatus = off;`,
  );
  const runner = path.join(dir, 'server.mjs');
  await writeFile(runner, `
    import { createServer } from 'node:http';
    import { forward, status } from './dist/backend/src/embedded-apps.js';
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
  const get = (url: string) => fetch(`http://127.0.0.1:${port}${url}`, { signal: AbortSignal.timeout(10_000) });   // first request boots the Nest app

  const unavailable = await get('/chat-hub/admin');
  assert.equal(unavailable.status, 503);
  assert.match(unavailable.headers.get('content-type') ?? '', /application\/json/);
  assert.equal((await (await get('/status')).json())['chat-hub'].ok, false);

  await writeFile(chatServer, `
    import { createServer } from 'node:http';
    export const server = createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/javascript' });
      res.end('/* chat */');
    });
  `);
  const chatResponses = await Promise.all([get('/chat-hub/admin'), get('/chat-hub/admin')]);
  for (const response of chatResponses) {
    assert.equal(response.status, 200);
    assert.equal(await response.text(), '/* chat */');
  }
  await rename(videoScript, videoScript + '.bak');
  assert.equal((await get('/video-studio/studio.js')).status, 404);
  assert.equal((await (await get('/status')).json())['video-studio'].ok, false);
  await rename(videoScript + '.bak', videoScript);
  assert.equal((await get('/video-studio/studio.js')).status, 200);
  assert.deepEqual(await (await get('/status')).json(), {
    'chat-hub': { ok: true },
    'video-studio': { ok: true },
  });
});
