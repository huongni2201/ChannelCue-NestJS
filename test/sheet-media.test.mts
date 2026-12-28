import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const dataDir = path.join(os.tmpdir(), `cc-sheet-media-test-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const { MEDIA_DIR } = await import('../dist/backend/infrastructure/media.js');
const { appendSheetChunk, checkSheetFile, sheetMediaName, sheetMediaProgress } = await import('../dist/backend/modules/social/social/sheet-media.js');

const f = { id: 'drive_1', rev: '2026-12-24T00:00:00Z', size: 6, type: 'video/mp4' };
const file = () => path.join(MEDIA_DIR, sheetMediaName(f));

test('ghép đủ khúc mới có tệp', () => {
  assert.deepEqual(appendSheetChunk(f, 0, Buffer.from('abc')), { done: false, offset: 3 });
  assert.equal(existsSync(file()), false);
  assert.deepEqual(sheetMediaProgress(f), { done: false, offset: 3 });
  assert.deepEqual(appendSheetChunk(f, 3, Buffer.from('def')), { done: true, offset: 6 });
  assert.equal(readFileSync(file(), 'utf8'), 'abcdef');
  assert.deepEqual(sheetMediaProgress(f), { done: true, offset: 6 });
});

test('gửi lại khúc cũ hoặc sai offset không làm hỏng tệp', () => {
  const g = { ...f, id: 'drive_2' };
  appendSheetChunk(g, 0, Buffer.from('abc'));
  assert.deepEqual(appendSheetChunk(g, 0, Buffer.from('abc')), { done: false, offset: 3 });
  assert.deepEqual(appendSheetChunk(g, 5, Buffer.from('z')), { done: false, offset: 3 });
});

test('khúc vượt kích thước đã khai bị từ chối', () => {
  assert.throws(() => appendSheetChunk({ ...f, id: 'drive_3' }, 0, Buffer.alloc(7)), /lớn hơn kích thước/);
});

test('đổi rev hoặc size là tệp khác, đuôi theo loại tệp', () => {
  assert.notEqual(sheetMediaName(f), sheetMediaName({ ...f, rev: 'other' }));
  assert.notEqual(sheetMediaName(f), sheetMediaName({ ...f, size: 7 }));
  assert.match(sheetMediaName(f), /^sheet-[0-9a-f]{20}\.mp4$/);
  assert.match(sheetMediaName({ ...f, type: 'video/quicktime' }), /\.mov$/);
});

test('từ chối HEIC, tệp quá 1GB, id lạ', () => {
  assert.deepEqual(checkSheetFile({ ...f, name: 'a.mp4' }), { ...f, name: 'a.mp4' });
  assert.throws(() => checkSheetFile({ ...f, type: 'image/heif' }), /đổi sang JPG/);
  assert.throws(() => checkSheetFile({ ...f, size: 1024 ** 3 + 1 }), /1GB/);
  assert.throws(() => checkSheetFile({ ...f, id: '../x' }), /link Drive/);
  assert.throws(() => checkSheetFile(null), /link Drive/);
});

test('ổ đĩa gần đầy thì dừng từ khúc đầu', () => {
  assert.throws(() => appendSheetChunk({ ...f, id: 'drive_4' }, 0, Buffer.from('a'), () => 1024 ** 3), /hết chỗ trống/);
});

test('tệp tải dở bỏ quá 7 ngày bị xoá khi một tệp mới bắt đầu', () => {
  const stale = { ...f, id: 'drive_stale' }, recent = { ...f, id: 'drive_recent' };
  appendSheetChunk(stale, 0, Buffer.from('a'));
  appendSheetChunk(recent, 0, Buffer.from('a'));
  const part = (x: typeof f) => path.join(MEDIA_DIR, `${sheetMediaName(x)}.part`);
  const other = path.join(MEDIA_DIR, 'post-other.mp4.part'); // không phải của Sheet: không đụng
  writeFileSync(other, 'x');
  const old = new Date(Date.now() - 8 * 86_400_000);
  utimesSync(part(stale), old, old);
  utimesSync(other, old, old);
  appendSheetChunk({ ...f, id: 'drive_new' }, 0, Buffer.from('a'));
  assert.deepEqual([part(stale), part(recent), other].map((p) => existsSync(p)), [false, true, true]);
});
