import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { startShell, waitFor, type Shell } from './helpers/desktop-shell.mts';

const cleanlyStopped = async (shell: Shell) => {
  await waitFor(async () => !(await shell.health()), 'backend tắt', 20_000);
  await waitFor(() => fs.readFileSync(path.join(shell.dataDir, 'logs', 'desktop-backend.log'), 'utf8').includes('Máy chủ đã tắt sạch'), 'log tắt sạch', 5_000);
};

test('Windows kết thúc phiên: backend được tắt sạch, không tự bật lại', async () => {
  const shell = await startShell();
  try {
    await waitFor(() => shell.windows.length, 'khởi động');
    shell.windows[0].emit('session-end', {});
    await cleanlyStopped(shell);
    assert.deepEqual(shell.errors, []);
  } finally { await shell.close(); }
});

test('bộ cài gọi app với --quit-app: bản đang chạy tắt sạch rồi thoát', async () => {
  const shell = await startShell();
  try {
    await waitFor(() => shell.windows.length, 'khởi động');
    shell.app.emit('second-instance', {}, ['ChannelCue.exe', '--quit-app']);
    await waitFor(() => shell.app.exited, 'app thoát');
    await cleanlyStopped(shell);
  } finally { await shell.close(); }
});

test('--quit-app khi không có bản nào đang chạy: thoát ngay, không bật backend', async () => {
  const shell = await startShell({ argv: ['--quit-app'] });
  try {
    assert.equal(shell.app.exited, true);
    await new Promise((done) => setTimeout(done, 2000));
    assert.equal(await shell.health(), null);
    assert.equal(shell.windows.length, 0);
  } finally { await shell.close(); }
});
