// Hàng đợi render: ứng dụng thật, tiến trình dựng là giả.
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

/** Trang không còn đường xuất MP4: xếp thẳng việc vào hàng như các bước dựng khác. */
async function render() {
  const { queue, jobs, runNext } = await import('../dist/backend/modules/video-studio/service.mjs');
  const id = String(jobs.size);
  jobs.set(id, { status: 'pending', logs: [], mode: 'tao-video', createdAt: Date.now() });
  queue.push({ id, parameters: { specFile: path.join(tmp, 'spec.json') } });
  runNext();
}

test('tắt ứng dụng khi còn việc chờ: giết việc đang chạy, không khởi chạy việc kế tiếp', async () => {
  const app = await startStudioApp();
  await render();
  await render();
  assert.equal(spawned.length, 1);
  await app.close();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(spawned.length, 1, 'không được spawn việc thứ hai khi đang tắt');
  assert.equal(spawned[0].killed, true);
  // Windows: không tách tiến trình, để việc đang dựng chết cùng ứng dụng kể cả khi ứng dụng sập.
  assert.equal(spawned[0].detached, process.platform !== 'win32');
});
