import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  PRODUCT_HOSTS,
  assertProductHasTitle,
  assertProductUrl,
  assertPublicHost,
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
