import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-publisher-guards-test-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import('../dist/backend/infrastructure/store.js');
const { publishPost, queuePost, publishNow } = await import('../dist/backend/modules/social/social/publisher.js');
const { drain } = await import('../dist/backend/modules/social/queue/task-queue.js');

test('bài bị ngắt giữa chừng: việc cũ chạy lại không đăng lại nơi đã xong', withTestDb(async () => {
  await store.initializeStore();
  try {
    // Trạng thái recover() để lại sau khi app tắt giữa lúc đăng; việc cũ gọi publishPost với onlyFailed=false.
    const ok = { status: 'ok', at: '2026-01-01T00:00:00.000Z', url: 'https://fb/1' };
    store.getDb().posts = [{
      id: 'cut', status: 'scheduled', retryOnly: true, content: 'x',
      targets: [{ accountId: 'gone', type: 'group', targetId: '1' }, { accountId: 'gone', type: 'group', targetId: '2' }],
      results: { 'gone:group:1': ok, 'gone:group:2': { status: 'running' } },
    }];
    const post = await publishPost('cut');
    assert.deepEqual(post.results!['gone:group:1'], ok, 'nơi đã đăng phải giữ nguyên');
    assert.equal(post.results!['gone:group:2'].status, 'failed', 'nơi dở dang được thử lại (tài khoản giả nên lỗi)');
  } finally {
    await store.flushDb();
  }
}));

for (const [name, patch] of [
  ['đã về nháp', { status: 'draft' }],
  ['đã dời sang giờ sau', { status: 'scheduled', scheduledAt: '2999-01-01T00:00:00.000Z' }],
] as const) {
  test(`bài ${name} trong lúc việc đang đợi thì không đăng`, withTestDb(async () => {
    await store.initializeStore();
    try {
      store.getDb().posts = [{
        id: 'held', status: 'scheduled', scheduledAt: '2026-01-01T00:00:00.000Z', content: 'x',
        targets: [{ accountId: 'gone', type: 'group', targetId: '1' }],
      }];
      await queuePost('held');
      Object.assign(store.getDb().posts[0], patch);
      assert.equal((await drain({ max: 1 })).ran, 1);
      const post = store.getDb().posts[0];
      assert.equal(post.status, patch.status);
      assert.equal(post.results, undefined, 'không được mở đích nào');
    } finally {
      await store.flushDb();
    }
  }));
}

test('đăng ngay một bài hẹn giờ sau thì vẫn chạy', withTestDb(async () => {
  await store.initializeStore();
  try {
    store.getDb().posts = [{
      id: 'now', status: 'scheduled', scheduledAt: '2999-01-01T00:00:00.000Z', content: 'x',
      targets: [{ accountId: 'gone', type: 'group', targetId: '1' }],
    }];
    await publishNow('now');
    await drain({ max: 1 });
    assert.equal(store.getDb().posts[0].results['gone:group:1'].status, 'failed', 'đã thử đăng (tài khoản giả nên lỗi)');
  } finally {
    await store.flushDb();
  }
}));

const twice = [{ accountId: 'a1', type: 'group', targetId: '1' }, { accountId: 'a1', type: 'group', targetId: '1' }];

test('lưu bài có đích trùng chỉ giữ một', withTestDb(async () => {
  await store.initializeStore();
  try {
    store.getDb().accounts = [{ id: 'a1', platform: 'facebook' }] as never;
    const { createPost } = await import('../dist/backend/modules/social/social/posts.js');
    assert.equal(createPost({ content: 'x', targets: twice }).targets!.length, 1);
  } finally {
    await store.flushDb();
  }
}));

// Đăng hai lần thì giữa hai lượt có nghỉ 30–60 giây, vượt timeout của test.
test('bài cũ còn đích trùng chỉ đăng một lần', { timeout: 10_000 }, withTestDb(async () => {
  await store.initializeStore();
  try {
    store.getDb().posts = [{ id: 'dup', status: 'scheduled', content: 'x', targets: twice }];
    const post = await publishPost('dup');
    assert.equal(post.status, 'failed', 'tài khoản giả nên lỗi');
  } finally {
    await store.flushDb();
  }
}));
