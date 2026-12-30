import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-video-names-'));
process.env.VIDEO_STUDIO_DATA = tmp;
const { startStudioApp } = await import('./helpers/studio-app.mts');
const app = await startStudioApp();
after(async () => { await app.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const project = '4'.repeat(32);
const OWN = { 'sec-fetch-site': 'same-origin' };
const upload = (name: string) => fetch(`${app.base}/create/assets/${project}/${encodeURIComponent(name)}`, { method: 'POST', headers: OWN, body: 'ảnh' });

test('tải lên rồi đọc lại tệp tên tiếng Việt dài; tên quá dài được rút ngắn và giữ đuôi', async () => {
  const names = [
    'Ảnh sản phẩm áo thun nữ cổ tròn màu trắng.jpg',
    'Ảnh chụp thử sản phẩm áo khoác gió hai lớp chống nước cho nam và nữ mẫu mới.jpg',
    `${'Ưu đãi đặc biệt '.repeat(12)}.jpg`,
  ];
  for (const name of names) {
    const res = await upload(name);
    assert.equal(res.status, 200, name);
    const saved = await res.json() as { url: string; fileName: string; name: string };
    assert.ok(saved.name.endsWith('.jpg'));
    assert.ok([...saved.name].length <= 104 && Buffer.byteLength(saved.fileName) <= 220, saved.name);
    if (name.length < 100) assert.equal(saved.name, name);
    const read = await fetch(app.base + saved.url, { headers: OWN });
    assert.equal(read.status, 200, name);
    assert.equal(await read.text(), 'ảnh');
  }
});

test('mã phần trăm hỏng trong tên tệp: 400, không phải 500', async () => {
  const { port } = new URL(app.base);
  const status = (method: string) => new Promise<number>((resolve, reject) => {
    http.request({ port, method, path: `/video-studio/create/assets/${project}/%E0%A4%A.jpg`, headers: OWN }, (res) => { res.resume(); resolve(res.statusCode!); })
      .on('error', reject).end();
  });
  assert.equal(await status('POST'), 400);
  assert.equal(await status('GET'), 400);
});

test('đĩa ghi chậm: chờ đĩa thay vì giữ cả tệp trong bộ nhớ', async (t) => {
  const real = fs.createWriteStream;
  let peak = 0;
  t.mock.method(fs, 'createWriteStream', ((...args: Parameters<typeof real>) => {
    const w = real(...args);
    const write = w._write.bind(w);
    w._writev = undefined;
    w._write = (chunk, encoding, done) => { setTimeout(() => { peak = Math.max(peak, w.writableLength); write(chunk, encoding, done); }, 2); };
    return w;
  }) as typeof real);
  const body = Buffer.alloc(4 * 1024 * 1024, 7);
  const res = await fetch(`${app.base}/create/assets/${project}/cham.mp4`, { method: 'POST', headers: OWN, body });
  assert.equal(res.status, 200);
  const { fileName } = await res.json() as { fileName: string };
  assert.ok(fs.readFileSync(path.join(tmp, 'products', project, fileName)).equals(body));
  assert.ok(peak < 1024 * 1024, `đang giữ ${peak} byte`);
});
