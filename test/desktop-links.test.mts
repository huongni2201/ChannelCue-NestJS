import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { startShell, waitFor, type FakeContents } from './helpers/desktop-shell.mts';

test('cửa sổ chính và cửa sổ con chỉ mở liên kết web/thư ra ngoài, quyền lạ bị từ chối', async () => {
  const shell = await startShell();
  try {
    await waitFor(() => shell.windows.length, 'khởi động');
    const origin = `http://127.0.0.1:${shell.port}`;
    let handler = (_: { url: string }) => ({ action: 'allow' });
    const child = Object.assign(new EventEmitter(), { setWindowOpenHandler(next: typeof handler) { handler = next; }, open: (url: string) => handler({ url }) }) as FakeContents;
    shell.app.emit('web-contents-created', {}, child);

    for (const contents of [shell.windows[0].webContents, child]) {
      shell.opened.length = 0;
      for (const url of ['ms-settings:display', 'file:///C:/Windows/notepad.exe', 'javascript:alert(1)']) assert.equal(contents.open(url).action, 'deny', url);
      assert.deepEqual(shell.opened, []);
      for (const url of ['https://example.com/a', 'mailto:a@example.com', 'tel:0900000000']) assert.equal(contents.open(url).action, 'deny', url);
      assert.deepEqual(shell.opened, ['https://example.com/a', 'mailto:a@example.com', 'tel:0900000000']);
      assert.equal(contents.open(origin + '/lab/x/report.html').action, 'allow');

      shell.opened.length = 0;
      let blocked = 0;
      const event = { preventDefault: () => { blocked++; } };
      contents.emit('will-navigate', event, 'file:///C:/secret.txt');
      contents.emit('will-navigate', event, origin + '/post/calendar');
      assert.equal(blocked, 1);
      assert.deepEqual(shell.opened, []);
    }

    const allowed = (permission: string) => { let ok: boolean | undefined; shell.permissions!({}, permission, (value) => { ok = value; }); return ok; };
    for (const permission of ['geolocation', 'media', 'notifications', 'openExternal']) assert.equal(allowed(permission), false, permission);
    for (const permission of ['clipboard-sanitized-write', 'fullscreen']) assert.equal(allowed(permission), true, permission);
  } finally { await shell.close(); }
});
