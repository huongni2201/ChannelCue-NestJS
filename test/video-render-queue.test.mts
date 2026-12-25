// Hàng đợi render: HTTP thật, tiến trình dựng là giả.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-video-render-'));
process.env.VIDEO_STUDIO_DATA = tmp;

const cp = createRequire(import.meta.url)('node:child_process');
const spawned: { detached?: boolean; killed: boolean }[] = [];
cp.spawn = (_bin: string, _args: string[], options: { detached?: boolean }) => {
  const record = { detached: options.detached, killed: false };
  spawned.push(record);
  const child = Object.assign(new EventEmitter(), {
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    kill: () => { record.killed = true; setImmediate(() => child.emit('close', null)); return true; },
  });
  return child;
};
syncBuiltinESMExports();

const { startStudioApp } = await import('./helpers/studio-app.mts');
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const project = '1'.repeat(32);
const render = (base: string) => fetch(`${base}/create/render`, {
  method: 'POST',
  headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
  body: JSON.stringify({ projectId: project, scenes: [{ narration: 'a' }] }),
});

test('tắt ứng dụng khi còn việc chờ: giết việc đang chạy, không khởi chạy việc kế tiếp', async () => {
  const app = await startStudioApp();
  assert.equal((await render(app.base)).status, 200);
  assert.equal((await render(app.base)).status, 200);
  assert.equal(spawned.length, 1);
  await app.close();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(spawned.length, 1, 'không được spawn việc thứ hai khi đang tắt');
  assert.equal(spawned[0].killed, true);
  // Windows: không tách tiến trình, để việc đang dựng chết cùng ứng dụng kể cả khi ứng dụng sập.
  assert.equal(spawned[0].detached, process.platform !== 'win32');
});

test('xếp lô biến thể hook mà ghi spec lần hai lỗi: không còn việc nào trong hàng, không còn tệp spec', async (t) => {
  const { queue, jobs, state } = await import('../dist/backend/modules/video-studio/service.mjs');
  const app = await startStudioApp();
  t.after(() => app.close());
  const dir = path.join(tmp, 'products', '2'.repeat(32));
  const jobsBefore = jobs.size;
  const spawnedBefore = spawned.length;
  const write = fs.writeFileSync;
  let specWrites = 0;
  t.mock.method(fs, 'writeFileSync', (file: string, ...rest: [string]) => {
    if (String(file).includes('.spec-') && ++specWrites === 2) throw new Error('ENOSPC: đĩa đầy');
    return write(file, ...rest);
  });
  const res = await fetch(`${app.base}/create/render-variants`, {
    method: 'POST',
    headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
    body: JSON.stringify({ projectId: '2'.repeat(32), scenes: [{ narration: 'a' }], hooks: [{ text: 'h1', title: 't1' }, { text: 'h2', title: 't2' }] }),
  });
  assert.equal(res.status, 500);
  assert.equal(queue.length, 0);
  assert.equal(jobs.size, jobsBefore);
  assert.equal(spawned.length, spawnedBefore);
  assert.equal(state.isRunning, false);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith('.spec-')), []);
});
