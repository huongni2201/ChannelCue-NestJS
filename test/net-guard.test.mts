import assert from 'node:assert/strict';
import dns from 'node:dns';
import dnsPromises from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { mock, test } from 'node:test';
import axios from 'axios';
import { isPrivateIp } from '../dist/backend/infrastructure/net-guard.js';
import { downloadProductImages } from '../dist/backend/modules/video-studio/product-url.mjs';
import { readLink } from '../dist/backend/modules/chat-hub/lib/web-content.mjs';

test('isPrivateIp chặn mọi cách viết và dải nội bộ, chuyển tiếp của IPv4/IPv6', () => {
  const blocked = [
    '0.1.2.3', '10.1.1.1', '100.64.0.1', '127.1.2.3', '169.254.169.254', '172.31.255.255', '192.0.0.1', '192.0.2.5', '192.88.99.1', '192.168.0.1', '198.18.0.1', '198.51.100.7', '203.0.113.9', '224.0.0.1', '255.255.255.255',
    '::', '::1', '0:0:0:0:0:0:0:1', '0000:0000:0000:0000:0000:0000:0000:0001', '[::1]', 'fe80::1%eth0', '::127.0.0.1', '::7f00:1',
    '::ffff:127.0.0.1', '::FFFF:7F00:1', '0:0:0:0:0:ffff:a00:1', '0::ffff:192.168.1.1', '::ffff:0:127.0.0.1',
    '64:ff9b::a9fe:a9fe', '64:ff9b:1::1', '100::1', '2001::1', '2001:db8::1', '2002:7f00:1::1', '3fff::1', '5f00::1',
    'fc00::1', 'fdff::1', 'fec0::1', 'ff02::1', 'không-phải-ip', '',
  ];
  for (const ip of blocked) assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '93.184.216.34', '100.128.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8', '2a00:1450:4001::200e']) assert.equal(isPrivateIp(ip), false, ip);
});

/** DNS đổi câu trả lời: lần kiểm trả IP công khai, lần kết nối trả 127.0.0.1. Đếm số lần máy chủ nội bộ bị gọi tới. */
async function underRebinding(run: (port: number) => Promise<unknown>) {
  let hits = 0;
  const internal = net.createServer((socket) => { hits++; socket.destroy(); });
  await new Promise<void>((done) => internal.listen(0, '127.0.0.1', done));
  mock.method(dnsPromises, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
  mock.method(dns, 'lookup', (_host: string, options: { all?: boolean }, done: (...args: unknown[]) => void) =>
    options.all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4));
  try {
    await run((internal.address() as net.AddressInfo).port);
    return hits;
  } finally {
    mock.restoreAll();
    internal.close();
  }
}

test('đọc link của khách: DNS đổi sang IP nội bộ lúc kết nối thì bị chặn', async () => {
  assert.equal(await underRebinding((port) => readLink(`http://rebind.test:${port}/`)), 0);
  assert.equal(await underRebinding((port) => readLink(`https://rebind.test:${port}/`)), 0);
});

test('tải ảnh sản phẩm: DNS đổi sang IP nội bộ lúc kết nối thì bị chặn', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-images-'));
  try {
    assert.equal(await underRebinding((port) => downloadProductImages([`https://rebind.test:${port}/a.jpg`], dir)), 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('tải ảnh sản phẩm: ảnh công khai được lưu, phản hồi không phải ảnh bị bỏ', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-images-'));
  mock.method(dnsPromises, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
  mock.method(axios, 'get', async (url: string) => ({ headers: { 'content-type': url.endsWith('.png') ? 'image/png' : 'text/html' }, data: Buffer.from('dữ liệu') }));
  try {
    assert.deepEqual(await downloadProductImages(['https://cdn.test/a.png', 'https://cdn.test/b.html'], dir), ['ref-0.png']);
    assert.equal(fs.readFileSync(path.join(dir, 'ref-0.png'), 'utf8'), 'dữ liệu');
  } finally { mock.restoreAll(); fs.rmSync(dir, { recursive: true, force: true }); }
});
