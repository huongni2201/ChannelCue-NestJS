import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { clickUntilDownload, withDownload, NotLoggedInError } from '../dist/backend/modules/social/analytics/tiktok-sync.js';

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

test('pruneShots giữ 3 ảnh lỗi mới nhất, không đụng ảnh khác', async () => {
  const { pruneShots } = await import('../dist/backend/modules/social/analytics/tiktok-sync.js');
  const dir = await mkdtemp(path.join(tmpdir(), 'an-shots-'));
  try {
    for (const t of [1, 2, 3, 4, 5]) await writeFile(path.join(dir, `${t}-tiktok-analytics-error.png`), 'x');
    await writeFile(path.join(dir, '9-khac.png'), 'x');
    await pruneShots(dir, 3);
    const { readdir } = await import('node:fs/promises');
    assert.deepEqual((await readdir(dir)).sort(), ['3-tiktok-analytics-error.png', '4-tiktok-analytics-error.png', '5-tiktok-analytics-error.png', '9-khac.png']);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('clickUntilDownload: cú bấm đầu bị nuốt thì bấm lại tới khi có file', async () => {
  let clicks = 0;
  let arrive!: (file: string) => void;
  const download = new Promise<string>((resolve) => { arrive = resolve; });
  assert.equal(await clickUntilDownload(download, async () => { if (++clicks === 2) arrive('file'); }, 5), 'file');
  assert.equal(clicks, 2);
});

test('clickUntilDownload: hết giờ chờ thì ném lỗi gốc và thôi bấm', async () => {
  let clicks = 0;
  const download = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Timeout download')), 40));
  await assert.rejects(clickUntilDownload(download, async () => { clicks++; }, 5), /Timeout download/);
  const after = clicks;
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.ok(after > 1);
  assert.equal(clicks, after);
});
