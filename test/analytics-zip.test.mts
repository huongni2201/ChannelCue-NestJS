import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readZip } from '../dist/backend/modules/social/analytics/zip.js';
import { zipOf } from './helpers/zip.mts';

const files = { 'Overview.csv': '"Date","Video Views"\n"November 7","200"\n', 'Sub/Viewers.csv': 'Tiếng Việt ✓' };

for (const method of [0, 8] as const) {
  test(`readZip đọc đúng nội dung zip method ${method}`, () => {
    const out = readZip(zipOf(files, method));
    assert.deepEqual(out.map((f) => f.name), ['Overview.csv', 'Sub/Viewers.csv']);
    assert.equal(out[0].data.toString('utf8'), files['Overview.csv']);
    assert.equal(out[1].data.toString('utf8'), files['Sub/Viewers.csv']);
  });
}

test('readZip từ chối dữ liệu không phải zip', () => {
  assert.throws(() => readZip(Buffer.from('không phải zip')), /không phải file zip/);
});

test('readZip từ chối zip lớn hơn maxBytes', () => {
  const zip = zipOf(files);
  assert.throws(() => readZip(zip, { maxBytes: zip.length - 1 }), /Zip lớn quá/);
  assert.equal(readZip(zip, { maxBytes: zip.length }).length, 2);
});

test('readZip chặn tổng dung lượng giải nén, không chỉ từng file', () => {
  const zeros = Buffer.alloc(3 * 1024 * 1024);   // nén còn rất nhỏ, nở ra 3 MB
  const zip = zipOf({ 'a.csv': zeros, 'b.csv': zeros, 'c.csv': zeros });
  assert.ok(zip.length < 20_000);
  assert.throws(() => readZip(zip, { maxUnpackedBytes: 5 * 1024 * 1024 }), /Zip giải nén quá lớn/);
  assert.equal(readZip(zip, { maxUnpackedBytes: 10 * 1024 * 1024 }).length, 3);
});

test('readZip báo "File zip hỏng" (không lộ lỗi thô của Node) khi offset trỏ ra ngoài file', () => {
  const zip = zipOf(files);
  const bad = Buffer.from(zip);
  bad.writeUInt32LE(0x00ffffff, bad.length - 22 + 16);   // offset thư mục trung tâm trỏ ra ngoài
  assert.throws(() => readZip(bad), /File zip hỏng/);

  const badLocal = Buffer.from(zip);
  const cd = badLocal.readUInt32LE(badLocal.length - 22 + 16);
  badLocal.writeUInt32LE(0x00ffffff, cd + 42);            // offset local header của file đầu trỏ ra ngoài
  assert.throws(() => readZip(badLocal), /File zip hỏng/);
});
