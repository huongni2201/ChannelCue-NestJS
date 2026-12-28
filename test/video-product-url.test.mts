import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { browserExecutable } from '../dist/backend/modules/social/public-api.js';
import {
  PRODUCT_HOSTS,
  assertNavigation,
  assertProductHasTitle,
  assertProductUrl,
  assertPublicHost,
  guardNavigation,
  isPrivateIp,
  parseProductHtml,
} from '../dist/backend/modules/video-studio/product-url.mjs';

test('assertProductUrl: nhận shopee https, từ chối http, tên miền lạ, IP', () => {
  assert.ok(PRODUCT_HOSTS.includes('shopee.vn'));
  assert.equal(assertProductUrl('https://shopee.vn/a-i.1.2').hostname, 'shopee.vn');
  assert.equal(assertProductUrl('https://www.tiki.vn/sp-p123.html').hostname, 'www.tiki.vn');
  assert.equal(assertProductUrl('https://vt.tiktok.com/ZSY123/').hostname, 'vt.tiktok.com');
  for (const u of [
    'http://shopee.vn/x',
    'https://evil.com/x',
    'https://127.0.0.1/x',
    'https://[::1]/x',
    'https://shopee.vn.evil.com/x',
    'not-a-url',
  ]) {
    assert.throws(() => assertProductUrl(u), /Chỉ nhận link/);
  }
});

test('isPrivateIp: nhận diện IP nội bộ IPv4 và IPv6', () => {
  for (const ip of ['127.0.0.1', '10.0.0.1', '172.16.0.5', '192.168.1.10', '169.254.169.254', '0.0.0.0', '::1', 'fe80::1', 'fc00::1', '::ffff:127.0.0.1']) {
    assert.equal(isPrivateIp(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) {
    assert.equal(isPrivateIp(ip), false, ip);
  }
});

test('parseProductHtml: JSON-LD Product', () => {
  const p = parseProductHtml(readFileSync('test/fixtures/product-jsonld.html', 'utf8'), 'https://shopee.vn/x');
  assert.deepEqual([p.title, p.price, p.currency, p.images.length, p.rating], ['Kem chống nắng X', 199000, 'VND', 3, 4.8]);
  assert.equal(p.reviewCount, 320);
  assert.equal(p.images[1], 'https://shopee.vn/images/img-2.jpg');
});

test('parseProductHtml: chỉ có og meta', () => {
  const p = parseProductHtml(readFileSync('test/fixtures/product-og.html', 'utf8'), 'https://tiki.vn/x');
  assert.deepEqual([p.title, p.price, p.images], ['Bình giữ nhiệt Y', 250000, ['https://salt.tikicdn.com/y.jpg']]);
});

test('parseProductHtml: trang rỗng → title rỗng, không ném', () => {
  const empty = parseProductHtml('<html></html>', 'https://shopee.vn/x');
  assert.equal(empty.title, '');
  assert.throws(() => assertProductHasTitle(empty), /Không đọc được trang sản phẩm, hãy tải ảnh lên tay/);
});

test('assertPublicHost: chặn IP nội bộ sau chuyển hướng', async () => {
  await assert.rejects(() => assertPublicHost('127.0.0.1'), /Chỉ nhận link/);
  await assert.rejects(() => assertPublicHost('192.168.1.1'), /Chỉ nhận link/);
  await assert.rejects(() => assertPublicHost('::1'), /Chỉ nhận link/);
});

test('assertNavigation: bước chuyển hướng chỉ cần công khai, lượt tải mới phải đúng danh sách', async () => {
  await assertNavigation('http://8.8.8.8/track', true); // link rút gọn đi qua trang theo dõi
  for (const [url, redirected] of [['http://192.168.1.1/', true], ['http://localhost:8788/', true], ['ftp://8.8.8.8/', true], ['https://8.8.8.8/', false]] as const) {
    await assert.rejects(() => assertNavigation(url, redirected), /Chỉ nhận link/, url);
  }
});

test('guardNavigation: kiểm từng bước chuyển hướng trước khi gửi request', { skip: browserExecutable() ? false : 'máy không có Chrome' }, async () => {
  const hits: string[] = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url!);
    // '/to-ok' sang tên miền khác: Chrome đổi tiến trình, bộ chặn vẫn phải còn.
    const location = { '/to-private': '/private', '/to-ok': `http://localhost:${req.socket.localPort}/ok` }[req.url!];
    if (location) { res.writeHead(302, { location }); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<title>ok</title>');
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const browser = await chromium.launch({ executablePath: browserExecutable(), headless: true });
  try {
    const page = await browser.newPage();
    const redirects: boolean[] = [];
    const blocked = await guardNavigation(page, async (url, redirected) => {
      redirects.push(redirected);
      if (url.endsWith('/private')) throw new Error('bị cấm');
    });
    await page.goto(`${origin}/to-ok`);
    assert.deepEqual([page.url(), await page.title(), blocked()], [`${origin.replace('127.0.0.1', 'localhost')}/ok`, 'ok', null]);
    assert.deepEqual(redirects, [false, true]);
    hits.length = 0;
    await assert.rejects(() => page.goto(`${origin}/to-private`));
    assert.deepEqual(hits.filter((url) => url !== '/favicon.ico'), ['/to-private']);
    assert.equal(blocked()?.message, 'bị cấm');
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
});
