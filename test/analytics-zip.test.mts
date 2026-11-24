import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readZip } from '../dist/src/analytics/zip.js';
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
