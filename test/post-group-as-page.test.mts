// Đăng vào nhóm dưới tên Page: tư cách được lưu cùng đích và đi theo tới kênh đăng, bình luận đầu.
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-group-as-page-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import('../dist/backend/infrastructure/store.js');
const { createPost } = await import('../dist/backend/modules/social/social/posts.js');
const { publishPost, io } = await import('../dist/backend/modules/social/social/publisher.js');
const { firstCommentTask } = await import('../dist/backend/modules/social/social/first-comment.js');
const { assertActingAs } = await import('../dist/backend/modules/social/social/browser.js');

const group = (actAs?: string) => ({ accountId: 'a1', type: 'group', targetId: '1', actAs });

test('lưu bài giữ tư cách Page của đích nhóm, loại giá trị không phải ID', withTestDb(async () => {
  await store.initializeStore();
  try {
    store.getDb().accounts = [{ id: 'a1', platform: 'facebook' }] as never;
    assert.equal(createPost({ content: 'x', targets: [group('201')] }).targets![0].actAs, '201');
    assert.equal(createPost({ content: 'x', targets: [group()] }).targets![0].actAs, undefined);
    assert.throws(() => createPost({ content: 'x', targets: [group('abc')] }), /Page/);
  } finally {
    await store.flushDb();
  }
}));

test('đăng vào nhóm truyền tư cách Page xuống kênh đăng', withTestDb(async () => {
  await store.initializeStore();
  const real = { ...io };
  try {
    store.getDb().accounts = [{ id: 'a1', platform: 'facebook' }] as never;
    let where: unknown;
    io.createPost = (async (_account: unknown, to: unknown) => { where = to; return { ok: true, url: '' }; }) as never;
    store.getDb().posts = [{ id: 'p', status: 'scheduled', content: 'x', targets: [group('201')] }];
    await publishPost('p');
    assert.deepEqual(where, { type: 'group', targetId: '1', actAs: '201' });
  } finally {
    Object.assign(io, real);
    await store.flushDb();
  }
}));

test('bình luận đầu dưới bài trong nhóm dùng cùng tư cách Page', () => {
  const task = firstCommentTask(
    { id: 'p', firstComment: { text: 'link', delaySec: 60 } } as never,
    group('201'),
    { status: 'ok', url: 'https://www.facebook.com/groups/1/posts/9' } as never,
  );
  assert.equal((task!.payload as { actAs: string }).actAs, '201');
});

test('không chuyển được sang Page thì dừng, không đăng bằng trang cá nhân', async () => {
  const session = (cookies: { name: string; value: string }[]) => ({ context: { cookies: async () => cookies } }) as never;
  await assertActingAs(session([{ name: 'i_user', value: '201' }]), '201');
  await assertActingAs(session([]), '');
  await assert.rejects(assertActingAs(session([{ name: 'c_user', value: '100' }]), '201'), /chưa đăng/);
});
