import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { startShell, waitFor } from './helpers/desktop-shell.mts';

test('desktop-backend.log được xoay ngay trong lúc app đang chạy', async () => {
  const shell = await startShell();
  try {
    await waitFor(() => shell.windows.length, 'khởi động');
    const log = path.join(shell.dataDir, 'logs', 'desktop-backend.log');
    fs.appendFileSync(log, 'x'.repeat(5_100_000));
    await fetch(`http://127.0.0.1:${shell.port}/api/khong-co-route`);   // backend ghi một dòng 404
    await waitFor(() => fs.existsSync(log + '.old'), 'xoay log', 10_000);
    assert.ok(fs.statSync(log + '.old').size > 5_000_000);
    await waitFor(() => fs.existsSync(log) && fs.readFileSync(log, 'utf8').includes('khong-co-route'), 'ghi tiếp vào tệp mới', 10_000);
  } finally { await shell.close(); }
});
