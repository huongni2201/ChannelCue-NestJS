import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startShell, waitFor, type Shell } from './helpers/desktop-shell.mts';

const healthy = async (shell: Shell, not: number[] = []) => {
  const status = await shell.health();
  return status?.tasks?.booted && !not.includes(status.pid) ? status.pid : 0;
};

test('backend sập hai lần: mở lại app từ biểu tượng bật lại backend, khay báo đã dừng', async () => {
  const shell = await startShell();
  try {
    const first = await waitFor(() => shell.windows.length && healthy(shell), 'khởi động');
    process.kill(first);
    const second = await waitFor(() => healthy(shell, [first]), 'tự bật lại lần đầu');
    await waitFor(() => shell.windows[0].reloads, 'tải lại cửa sổ');

    process.kill(second);
    await waitFor(() => shell.errors.length, 'báo sập lần hai');
    assert.equal(await shell.health(), null);
    assert.match(shell.tray.tooltip, /đã dừng/);

    shell.app.emit('second-instance', {}, []);
    await waitFor(() => healthy(shell, [first, second]), 'bật lại theo người dùng', 15_000);
    await waitFor(() => shell.windows[0].reloads >= 2, 'tải lại cửa sổ sau khi bật lại');
    assert.equal(shell.tray.tooltip, 'ChannelCue');
    assert.equal(shell.windows.length, 1);
    assert.equal(shell.errors.length, 1);
  } finally { await shell.close(); }
});

test('menu khay có mục khởi động lại máy chủ, thay tiến trình backend đang chạy', async () => {
  const shell = await startShell();
  try {
    const first = await waitFor(() => shell.windows.length && healthy(shell), 'khởi động');
    const item = shell.tray.menu.find((entry) => entry.label === 'Khởi động lại máy chủ');
    assert.ok(item?.click);
    item.click();
    await waitFor(() => healthy(shell, [first]), 'khởi động lại');
    await waitFor(() => shell.windows[0].reloads, 'tải lại cửa sổ');
    assert.deepEqual(shell.errors, []);
  } finally { await shell.close(); }
});
