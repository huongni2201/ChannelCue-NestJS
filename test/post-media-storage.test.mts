// Ảnh/video của bài đăng nằm trong tệp, không nằm trong DB; dữ liệu lớn không được làm app không mở được (P0-001).
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-post-storage-test-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import('../dist/backend/infrastructure/store.js');
const { MEDIA_DIR } = await import('../dist/backend/infrastructure/media.js');
const posts = await import('../dist/backend/modules/social/social/posts.js');

const targets = [{ accountId: 'a1', type: 'page', targetId: '10' }];
const png = 'data:image/png;base64,' + Buffer.from('ảnh giả').toString('base64');
const fileOf = (url: string) => path.join(MEDIA_DIR, path.basename(url));
const withStore = (fn: () => void) => withTestDb(async () => {
  await store.initializeStore();
  store.getDb().accounts.push({ id: 'a1', platform: 'facebook', label: 'A' } as any);
  try { fn(); } finally { await store.flushDb(); }
});

test('tạo bài: ghi ảnh ra tệp, trạng thái không còn base64', withStore(() => {
  const post = posts.createPost({ content: 'x', targets, media: [{ name: 'a.png', type: 'image/png', dataUrl: png }] });
  assert.match(post.media![0].url!, /^\/media\/post-[0-9a-f]{32}\.png$/);
  assert.equal(readFileSync(fileOf(post.media![0].url!), 'utf8'), 'ảnh giả');
  assert.doesNotMatch(JSON.stringify(store.getDb().posts), /data:/);
}));

test('xoá bài: tệp chỉ mất khi không còn bài nào dùng', withStore(() => {
  const make = () => posts.createPost({ content: 'x', targets, media: [{ name: 'a', type: 'image/png', dataUrl: png }] });
  const first = make(), second = make();
  const file = fileOf(first.media![0].url!);
  posts.deletePost(first.id);
  assert.equal(existsSync(file), true);
  posts.updatePost(second.id, { media: [], format: 'status' });
  assert.equal(existsSync(file), false);
}));

test('dữ liệu cũ còn base64 được chuyển ra tệp, chạy lại không đổi gì', withStore(() => {
  store.getDb().posts = [{ id: 'old', status: 'draft', media: [{ name: 'a', type: 'image/png', dataUrl: png }] }];
  assert.equal(posts.moveMediaToFiles(), 1);
  const [media] = store.getDb().posts[0].media;
  assert.equal(media.dataUrl, '');
  assert.equal(readFileSync(fileOf(media.url), 'utf8'), 'ảnh giả');
  assert.equal(posts.moveMediaToFiles(), 0);
}));

test('healOrphans chạy được khi media vượt giới hạn độ dài chuỗi của Node', withStore(() => {
  const huge = 'data:video/mp4;base64,' + 'A'.repeat(100_000_000);   // 6 bài cùng chuỗi: JSON.stringify cả mảng sẽ ném RangeError
  const db = store.getDb();
  db.accounts = [{ id: 'acc_00000000000000aa', platform: 'facebook', label: 'mới', cookies: { c_user: '1' } }];
  db.removedAccounts = { 'acc_00000000000000bb': { platform: 'facebook', identity: '1' } };
  db.posts = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, targets: [{ accountId: 'acc_00000000000000bb' }], results: { 'acc_00000000000000bb:page:1': { ok: true } }, media: [{ dataUrl: huge }] }));
  try {
    assert.equal(store.healOrphans(), 1);
    assert.equal(db.posts[5].targets[0].accountId, 'acc_00000000000000aa');
    assert.deepEqual(Object.keys(db.posts[5].results), ['acc_00000000000000aa:page:1']);
    assert.equal(db.posts[5].media[0].dataUrl.length, huge.length);
  } finally { db.posts = []; }
}));
