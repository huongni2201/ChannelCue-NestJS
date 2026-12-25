import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { startShell, waitFor, type Shell } from './helpers/desktop-shell.mts';

const cli = path.resolve(import.meta.dirname, '../dist/backend/backup-cli.js');
const RECOVER = 'Khôi phục từ bản sao';

/** Một thư mục dữ liệu chạy được, có cài đặt `maxLogs` để nhận ra, cùng bản sao lưu của nó. */
async function backedUp() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-shell-'));
  const archive = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cc-archive-')), 'snapshot');
  const shell = await startShell({ dataDir });
  await waitFor(() => shell.windows.length, 'khởi động');
  const res = await fetch(`http://127.0.0.1:${shell.port}/api/settings`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ maxLogs: 123 }) });
  assert.equal(res.status, 200);
  shell.app.quit();
  await waitFor(() => shell.app.exited, 'thoát');
  await waitFor(async () => !(await shell.health()), 'backend tắt');
  execFileSync(process.execPath, [cli, 'create', archive], { env: { ...process.env, REVID_DATA_DIR: dataDir, CHAT_HUB_DATA: path.join(dataDir, 'chat-hub'), VIDEO_STUDIO_DATA: path.join(dataDir, 'video-studio') }, stdio: 'pipe' });
  return { dataDir, archive };
}

const settings = async (shell: Shell) => (await (await fetch(`http://127.0.0.1:${shell.port}/api/state`)).json()).settings;

test('CSDL hỏng: khôi phục ngay từ hộp thoại lỗi khởi động, app mở lại với dữ liệu cũ', async () => {
  const { dataDir, archive } = await backedUp();
  fs.writeFileSync(path.join(dataDir, 'channelcue.db'), 'đây không phải SQLite '.repeat(200));
  const seen: string[][] = [];
  const shell = await startShell({
    dataDir, folder: archive,
    answer: (box) => {
      seen.push(box.buttons ?? []);
      if (box.buttons?.includes('Mở thư mục nhật ký') && seen.length === 1) return box.buttons.indexOf('Mở thư mục nhật ký');
      if (box.buttons?.includes(RECOVER)) return box.buttons.indexOf(RECOVER);
      return box.buttons?.includes('Khôi phục') ? 1 : 0;
    },
  });
  try {
    await waitFor(() => shell.windows.length, 'mở lại sau khôi phục');
    assert.equal((await settings(shell)).maxLogs, 123);
    assert.ok(shell.opened.includes(path.join(dataDir, 'logs')));
    assert.match(shell.boxes[0].detail ?? '', /not a database/);
    assert.deepEqual(shell.errors, []);
  } finally { await shell.close(); fs.rmSync(path.dirname(archive), { recursive: true, force: true }); }
});

test('backend đã sập: khôi phục từ menu khay vẫn chạy và bật lại backend', async () => {
  const { dataDir, archive } = await backedUp();
  const shell = await startShell({ dataDir, folder: archive, answer: (box) => (box.buttons?.includes('Khôi phục') ? 1 : 0) });
  try {
    await waitFor(() => shell.windows.length, 'khởi động');
    process.kill((await shell.health())!.pid);
    await waitFor(async () => (await shell.health())?.tasks?.booted, 'tự bật lại');
    await waitFor(() => shell.windows[0].reloads, 'tải lại');
    process.kill((await shell.health())!.pid);
    await waitFor(() => shell.errors.length, 'báo sập');
    shell.errors.length = 0;

    shell.tray.menu.find((item) => item.label === 'Khôi phục dữ liệu…')!.click!();
    await waitFor(async () => shell.boxes.some((box) => box.message === 'Đã khôi phục') && (await shell.health())?.tasks?.booted, 'khôi phục xong');
    assert.deepEqual(shell.errors, []);
  } finally { await shell.close(); fs.rmSync(path.dirname(archive), { recursive: true, force: true }); }
});

test('không có backend nào mở được và người dùng chọn Thoát: app đóng', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-shell-'));
  fs.writeFileSync(path.join(dataDir, 'channelcue.db'), 'hỏng '.repeat(400));
  const shell = await startShell({ dataDir });
  try {
    await waitFor(() => shell.app.exited, 'thoát');
    assert.equal(shell.windows.length, 0);
  } finally { await shell.close(); }
});
