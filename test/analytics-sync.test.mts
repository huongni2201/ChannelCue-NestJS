import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withDownload, NotLoggedInError } from '../dist/src/analytics/tiktok-sync.js';

/** Download giả: `delete()` chỉ đếm, không xoá — để chứng minh withDownload tự dọn file thật. */
async function fakeDownload(content: string, savedAs: boolean | null = true) {
  const dir = await mkdtemp(path.join(tmpdir(), 'an-dl-'));
  const file = path.join(dir, 'Overview.zip');
  await writeFile(file, content);
  const dl = { deletes: 0, path: async () => (savedAs ? file : null), delete: async () => { dl.deletes++; } };
  return { dl, file, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

test('withDownload đọc xong thì xoá file và gọi download.delete đúng 1 lần', async () => {
  const { dl, file, cleanup } = await fakeDownload('abc');
  try {
    assert.equal(await withDownload(dl, (buf) => buf.toString()), 'abc');
    assert.equal(dl.deletes, 1);
    assert.equal(existsSync(file), false);
  } finally { await cleanup(); }
});

test('withDownload: read ném lỗi thì file vẫn bị xoá và lỗi gốc được ném lại', async () => {
  const { dl, file, cleanup } = await fakeDownload('abc');
  try {
    await assert.rejects(withDownload(dl, () => { throw new Error('CSV hỏng'); }), /CSV hỏng/);
    assert.equal(dl.deletes, 1);
    assert.equal(existsSync(file), false);
  } finally { await cleanup(); }
});

test('withDownload: trình duyệt không lưu file thì báo lỗi tiếng Việt và vẫn gọi delete', async () => {
  const { dl, cleanup } = await fakeDownload('abc', null);
  try {
    await assert.rejects(withDownload(dl, () => 1), /Trình duyệt không lưu file tải về/);
    assert.equal(dl.deletes, 1);
  } finally { await cleanup(); }
});

test('NotLoggedInError không retry và có thông báo tiếng Việt', () => {
  const e = new NotLoggedInError();
  assert.ok(e instanceof Error);
  assert.equal(e.retryable, false);
  assert.match(e.message, /Chưa đăng nhập TikTok/);
});
