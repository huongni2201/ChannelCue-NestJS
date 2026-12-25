// Sửa bài đang đăng dở: lưu lại y nguyên không được đăng lại nơi đã xong.
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

process.env.REVID_DATA_DIR = path.join(os.tmpdir(), `cc-post-resave-${process.pid}`);
const { publishedChanged } = await import('../frontend/src/features/planner/composer/post-request.ts');
const store = await import('../dist/backend/infrastructure/store.js');
const { updatePost } = await import('../dist/backend/modules/social/social/posts.js');
const { publishPost, io: publisherIo } = await import('../dist/backend/modules/social/social/publisher.js');

const group = (n: string) => ({ accountId: 'a', type: 'group', targetId: n });
const ok = { status: 'ok', at: '2026-01-01T00:00:00.000Z', url: 'https://fb/1' };

async function withPartialPost(run: (calls: string[]) => Promise<void>) {
  await store.initializeStore();
  const real = { ...publisherIo };
  try {
    const d = store.getDb();
    d.accounts = [{ id: 'a', platform: 'facebook' }] as never;
    const calls: string[] = [];
    publisherIo.jitter = async () => {};
    publisherIo.createPost = (async (_a: unknown, where: { targetId: string }) => { calls.push(where.targetId); return { ok: true, url: 'https://fb/x' }; }) as never;
    // Nơi 1 đã đăng, nơi 2 bị hoãn vì hạn mức.
    d.posts = [{ id: 'p', kind: 'post', format: 'status', content: 'x', media: [], link: '', background: 0, postUrl: '', status: 'scheduled', retryOnly: true,
      scheduledAt: '2026-01-01T00:00:00.000Z', targets: [group('1'), group('2')], results: { 'a:group:1': ok, 'a:group:2': { status: 'skipped' } } }];
    await run(calls);
  } finally {
    Object.assign(publisherIo, real);
    await store.flushDb();
  }
}

// Trình soạn luôn gửi đủ trường, kể cả khi không đổi gì.
const resave = (patch = {}) => updatePost('p', { content: 'x', media: [], link: '', format: 'status', status: 'scheduled', scheduledAt: '2026-02-01T00:00:00.000Z', ...patch });

test('lưu lại cùng nội dung giữ kết quả; thêm nhóm chỉ đăng nhóm còn thiếu và nhóm mới', withTestDb(() => withPartialPost(async (calls) => {
  const post = resave({ targets: [group('1'), group('2'), group('3')] });
  assert.deepEqual(post.results!['a:group:1'], ok);
  await publishPost('p');
  assert.deepEqual(calls, ['2', '3']);
})));

test('bài đã đăng xong được hẹn lại y nguyên thì chỉ đăng nơi mới', withTestDb(() => withPartialPost(async (calls) => {
  Object.assign(store.getDb().posts[0], { status: 'published', retryOnly: undefined, targets: [group('1')], results: { 'a:group:1': ok } });
  resave({ targets: [group('1'), group('3')] });
  await publishPost('p');
  assert.deepEqual(calls, ['3']);
})));

test('nội dung đổi thật thì đăng lại từ đầu', withTestDb(() => withPartialPost(async (calls) => {
  const post = resave({ content: 'y' });
  assert.equal(post.results, undefined);
  await publishPost('p');
  assert.deepEqual(calls, ['1', '2']);
})));

test('trình soạn chỉ hỏi đăng lại khi nội dung hoặc tệp đổi', () => {
  const before = { content: 'x', format: 'photo', link: '', media: [{ name: 'a', type: 'image/png', dataUrl: '', url: '/media/a' }] };
  assert.equal(publishedChanged(before, { ...before, content: ' x ', link: 'https://bo-qua' }), false);
  assert.equal(publishedChanged(before, { ...before, content: 'y' }), true);
  assert.equal(publishedChanged(before, { ...before, media: [] }), true);
});
