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
const { publishPost, queuePost, publishNow, tick, io: publisherIo } = await import('../dist/backend/modules/social/social/publisher.js');
const { drain, cancelTask, listTasks } = await import('../dist/backend/modules/social/queue/task-queue.js');
const { isAccountLocked } = await import('../dist/backend/modules/social/queue/account-locks.js');
const { submitComposer } = await import('../dist/backend/modules/social/social/browser.js');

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

test('lỗi sau khi đã bấm Đăng: lượt đăng nốt không đăng lại nơi đó, người bấm thì mới đăng', withTestDb(async () => {
  await store.initializeStore();
  const real = { ...publisherIo };
  try {
    const d = store.getDb();
    d.accounts = [{ id: 'a', platform: 'facebook' }, { id: 'b', platform: 'facebook' }] as never;
    const calls: string[] = [];
    let bFull = true;
    publisherIo.jitter = async () => {};
    publisherIo.createPost = (async (account: { id: string }) => {
      calls.push(account.id);
      if (account.id === 'a') throw Object.assign(new Error('hộp soạn bài không đóng'), { unsure: true });
      if (bFull) throw Object.assign(new Error('đủ lượt'), { limit: true });
      return { ok: true, url: 'https://fb/b' };
    }) as never;
    d.posts = [{ id: 'p', status: 'scheduled', scheduledAt: '2026-01-01T00:00:00.000Z', content: 'x',
      targets: [{ accountId: 'a', type: 'group', targetId: '1' }, { accountId: 'b', type: 'group', targetId: '2' }] }];
    await publishPost('p');
    assert.equal(d.posts[0].status, 'scheduled', 'b hết lượt nên bài chờ đăng nốt');
    bFull = false;
    await publishPost('p', { onlyFailed: true });
    assert.deepEqual(calls, ['a', 'b', 'b'], 'a có thể đã lên: không tự đăng lần hai');
    assert.equal(d.posts[0].status, 'partial');
    assert.match(d.posts[0].results['a:group:1'].error, /[Kk]iểm tra/);
    await publishNow('p', { onlyFailed: true });
    await drain({ max: 1 });
    assert.deepEqual(calls, ['a', 'b', 'b', 'a']);
  } finally {
    Object.assign(publisherIo, real);
    await store.flushDb();
  }
}));

test('hộp soạn bài kẹt sau khi bấm Đăng thì báo là chưa rõ đã lên chưa', async () => {
  const locator: Record<string, unknown> = { click: async () => {}, waitFor: async () => { throw new Error('hết giờ'); }, isVisible: async () => true };
  for (const name of ['getByRole', 'filter', 'first', 'last']) locator[name] = () => locator;
  await assert.rejects(submitComposer({ shot: async () => 'x.png' } as never, locator as never, locator as never, 0),
    (e: { unsure?: boolean; shot?: string }) => e.unsure === true && e.shot === 'x.png');
});

for (const when of ['đang chờ', 'đang chạy'] as const) {
  test(`huỷ việc đăng ${when} thì bài về nháp và không đăng thêm`, withTestDb(async () => {
    await store.initializeStore();
    const real = { ...publisherIo };
    try {
      const d = store.getDb();
      d.accounts = [{ id: 'a', platform: 'facebook' }] as never;
      d.posts = [{ id: 'c', status: 'scheduled', scheduledAt: '2026-01-01T00:00:00.000Z', content: 'x',
        targets: [{ accountId: 'a', type: 'group', targetId: '1' }, { accountId: 'a', type: 'group', targetId: '2' }] }];
      const cancel = async () => cancelTask((await listTasks({ kind: 'post.publish', live: true }))[0].id);
      const calls: string[] = [];
      const lockedAfterCancel: boolean[] = [];
      publisherIo.jitter = async () => {};
      publisherIo.createPost = (async (_a: unknown, where: { targetId: string }) => {
        calls.push(where.targetId);
        await cancel();
        lockedAfterCancel.push(await isAccountLocked('a'));
        return { ok: true, url: 'https://fb/x' };
      }) as never;

      await queuePost('c');
      if (when === 'đang chờ') await cancel();
      await drain({ max: 1 });
      await tick();
      await drain({ max: 1 });

      assert.deepEqual(calls, when === 'đang chờ' ? [] : ['1']);
      assert.equal(d.posts[0].status, 'draft');
      assert.equal(await isAccountLocked('a'), false);
      if (when === 'đang chạy') {
        assert.deepEqual(lockedAfterCancel, [true], 'trình duyệt chưa dừng thì chưa nhả khoá');
        assert.equal(d.posts[0].retryOnly, true, 'đăng lại sau này không lặp nơi đã xong');
      }
    } finally {
      Object.assign(publisherIo, real);
      await store.flushDb();
    }
  }));
}
