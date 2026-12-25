// Phục vụ tệp: lỗi đọc và người dùng rời trang không được làm sập backend hay rò handle.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

const { sendFile } = await import('../dist/backend/infrastructure/send-file.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-send-file-'));
const big = path.join(dir, 'big.mp4');
fs.writeFileSync(big, Buffer.alloc(8 * 1024 * 1024, 1));
fs.mkdirSync(path.join(dir, 'folder.png'));

const opened: fs.ReadStream[] = [];
const realCreate = fs.createReadStream;
fs.createReadStream = ((...args: Parameters<typeof realCreate>) => {
  const stream = realCreate(...args);
  opened.push(stream);
  return stream;
}) as typeof realCreate;

const server = http.createServer((req, res) => sendFile(res, path.join(dir, path.basename(req.url!)), { 'content-type': 'video/mp4' }));
let base = '';
before(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => {
  fs.createReadStream = realCreate;
  server.closeAllConnections();
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('đường dẫn là thư mục hoặc tệp đã mất → 404, server vẫn sống', async () => {
  assert.equal((await fetch(`${base}/folder.png`)).status, 404);
  assert.equal((await fetch(`${base}/gone.mp4`)).status, 404);
});

test('Range trả đúng đoạn 206; không Range có Content-Length', async () => {
  const part = await fetch(`${base}/big.mp4`, { headers: { range: 'bytes=10-19' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 10-19/${8 * 1024 * 1024}`);
  assert.equal((await part.arrayBuffer()).byteLength, 10);
  assert.equal((await fetch(`${base}/big.mp4`, { headers: { range: `bytes=${9 * 1024 * 1024}-` } })).status, 416);
  const whole = await fetch(`${base}/big.mp4`);
  assert.equal(whole.headers.get('content-length'), String(8 * 1024 * 1024));
  await whole.arrayBuffer();
});

test('client ngắt giữa chừng → tệp được đóng', async () => {
  opened.length = 0;
  await new Promise<void>((done) => {
    const request = http.get(`${base}/big.mp4`, (res) => res.once('data', () => { request.destroy(); done(); }));
    request.on('error', () => {});
  });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(opened.length, 1);
  assert.equal(opened[0].destroyed, true);
});
