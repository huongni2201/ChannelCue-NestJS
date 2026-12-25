import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const freePort = () => new Promise<number>((done) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as net.AddressInfo; s.close(() => done(port)); }); });

test('tắt máy chủ khi còn client không đọc tiếp và request gửi dở: vẫn thoát mã 0 trong hạn', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-shutdown-'));
  const port = await freePort();
  const env: Record<string, string | undefined> = { ...process.env, PORT: String(port), REVID_DATA_DIR: dir, KENH_DATA: path.join(dir, 'chat'), VIDEO_STUDIO_DATA: path.join(dir, 'video'), CHANNELCUE_DB: path.join(dir, 'c.db'), KHONG_DUONG_HAM: '1' };
  for (const key of ['GEMINI_API_KEY', 'REVIDAPI_KEY', 'BUFFER_API_KEY', 'TU_VAN_HANH', 'TU_VAN_HANH_DEMO']) delete env[key];
  const child = fork(path.resolve(import.meta.dirname, '../dist/backend/server.js'), { env, execArgv: [], stdio: 'ignore' });
  const exited = new Promise<number | null>((done) => child.once('exit', done));
  const sockets: net.Socket[] = [];
  let timer: NodeJS.Timeout | undefined;
  try {
    const deadline = Date.now() + 60_000;
    while (!(await fetch(`http://127.0.0.1:${port}/api/health`, { headers: { connection: 'close' } }).then((r) => r.ok, () => false))) {
      assert.ok(Date.now() < deadline && child.exitCode === null, 'máy chủ không sẵn sàng');
      await new Promise((r) => setTimeout(r, 200));
    }
    fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'media', 'big.mp4'), Buffer.alloc(64 * 1024 * 1024));

    const open = async (head: string) => {
      const socket = net.connect(port, '127.0.0.1');
      sockets.push(socket);
      socket.on('error', () => {});
      await new Promise((done) => socket.once('connect', done));
      socket.write(head);
      return socket;
    };
    const video = await open(`GET /media/big.mp4 HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n\r\n`);
    await new Promise((done) => video.once('data', done));
    video.pause();
    await open(`PATCH /api/settings HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{`);

    child.send('channelcue:shutdown');
    const code = await Promise.race([exited, new Promise<string>((done) => { timer = setTimeout(() => done('vẫn chạy'), 14_000); })]);
    assert.equal(code, 0);
  } finally {
    clearTimeout(timer);
    for (const socket of sockets) socket.destroy();
    child.kill('SIGKILL');
    await exited;
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
