import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-first-comment-test-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import('../dist/backend/infrastructure/store.js');
const { listActivities } = await import('../dist/backend/infrastructure/activity.js');
const { handlerNames } = await import('../dist/backend/modules/social/queue/task-queue.js');
const { createPost, updatePost } = await import('../dist/backend/modules/social/social/posts.js');
const {
  normalizeFirstComment,
  firstCommentTask,
  runFirstComment,
} = await import('../dist/backend/modules/social/social/first-comment.js');

function seedAccount(id: string) {
  const db = store.getDb();
  db.accounts ||= [];
  db.accounts.push({ id, platform: 'facebook', label: `FB ${id}`, cookies: {} });
}

test('normalizeFirstComment: kẹp delay 30..600, mặc định 45, rỗng → null', () => {
  assert.deepEqual(normalizeFirstComment({ text: 'link', delaySec: 5 }), { text: 'link', delaySec: 30 });
  assert.deepEqual(normalizeFirstComment({ text: 'link', delaySec: 999 }), { text: 'link', delaySec: 600 });
  assert.deepEqual(normalizeFirstComment({ text: 'link' }), { text: 'link', delaySec: 45 });
  assert.equal(normalizeFirstComment({ text: '  ' }), null);
  assert.equal(normalizeFirstComment(null), null);
  assert.throws(() => normalizeFirstComment({ text: 'x'.repeat(2001) }), /2000/);
});

test('firstCommentTask: chỉ khi status ok và có url; notBefore = now + delay; actAs theo Page', () => {
  const post = { id: 'p1', firstComment: { text: 'link', delaySec: 60 } };
  const t = { accountId: 'a1', type: 'page', targetId: 'pg1' };
  assert.equal(firstCommentTask(post, t, { status: 'pending' }), null);
  assert.equal(firstCommentTask(post, t, { status: 'pending', url: 'https://www.facebook.com/groups/9/posts/1' }), null);
  assert.equal(firstCommentTask(post, t, { status: 'ok' }), null);
  assert.equal(firstCommentTask(post, t, { status: 'ok', url: '' }), null);

  const e = firstCommentTask(post, t, { status: 'ok', url: 'https://www.facebook.com/groups/9/posts/1' }, 0);
  assert.ok(e);
  assert.deepEqual(
    [e.kind, e.notBefore, e.dedupeKey, e.payload?.actAs],
    ['post.first-comment', new Date(60_000).toISOString(), 'first:p1:a1:page:pg1:https://www.facebook.com/groups/9/posts/1', 'pg1'],
  );
  assert.equal(e.maxAttempts, 1, 'bình luận lỗi hay đứt giữa chừng không được tự làm lại');

  const prof = firstCommentTask(post, { accountId: 'a1', type: 'profile', targetId: 'u1' }, { status: 'ok', url: 'https://www.facebook.com/groups/9/posts/1' }, 0);
  assert.equal(prof?.payload?.actAs, '');
});

test('createPost và updatePost lưu firstComment chuẩn hóa', withTestDb(async () => {
  await store.initializeStore();
  try {
    seedAccount('a1');
    const p = createPost({
      content: 'Bài viết mới',
      targets: [{ accountId: 'a1', type: 'page', targetId: 'pg1' }],
      firstComment: { text: '  Link mua: https://s.shopee.vn/a  ', delaySec: 10 },
    });
    assert.deepEqual(p.firstComment, { text: 'Link mua: https://s.shopee.vn/a', delaySec: 30 });

    const p2 = updatePost(p.id, { status: 'draft' });
    assert.deepEqual(p2.firstComment, { text: 'Link mua: https://s.shopee.vn/a', delaySec: 30 });

    const p3 = updatePost(p.id, { firstComment: { text: '' } });
    assert.equal(p3.firstComment, null);
  } finally {
    await store.flushDb();
  }
}));

test('runFirstComment: checkAccount, gọi createComment, recordAction và lưu kết quả', withTestDb(async () => {
  await store.initializeStore();
  try {
    seedAccount('a1');
    const p = createPost({
      content: 'Bài viết mới',
      targets: [{ accountId: 'a1', type: 'page', targetId: 'pg1' }],
      firstComment: { text: 'Link affiliate', delaySec: 45 },
    });
    const targetKey = 'a1:page:pg1';
    p.results = { [targetKey]: { status: 'ok', url: 'https://www.facebook.com/p/1' } };

    const calls: unknown[][] = [];
    const res = await runFirstComment(
      {
        postId: p.id,
        targetKey,
        accountId: 'a1',
        actAs: 'pg1',
        url: 'https://www.facebook.com/p/1',
        text: 'Link affiliate',
      },
      {
        comment: async (_acc: unknown, url: string, opts?: { text?: string; actAs?: string }) => {
          calls.push([url, opts?.text, opts?.actAs]);
          return { ok: true };
        },
      },
    );

    assert.deepEqual(res, { ok: true });
    assert.deepEqual(calls, [['https://www.facebook.com/p/1', 'Link affiliate', 'pg1']]);
    assert.equal(p.results[targetKey].firstComment.status, 'ok');
    assert.ok(p.results[targetKey].firstComment.at);
    assert.equal(store.getDb().actionLog.filter((x: { kind: string }) => x.kind === 'comment').length, 1);
    assert.ok(handlerNames().includes('post.first-comment'));
  } finally {
    await store.flushDb();
  }
}));

test('runFirstComment: lỗi bị chặn gọi noteFailure và ghi trạng thái failed', withTestDb(async () => {
  await store.initializeStore();
  try {
    seedAccount('a1');
    const p = createPost({
      content: 'Bài viết mới',
      targets: [{ accountId: 'a1', type: 'page', targetId: 'pg1' }],
      firstComment: { text: 'Link affiliate', delaySec: 45 },
    });
    const targetKey = 'a1:page:pg1';
    p.results = { [targetKey]: { status: 'ok', url: 'https://www.facebook.com/p/2' } };

    await assert.rejects(
      () =>
        runFirstComment(
          {
            postId: p.id,
            targetKey,
            accountId: 'a1',
            actAs: 'pg1',
            url: 'https://www.facebook.com/p/2',
            text: 'Link affiliate',
          },
          {
            comment: async () => {
              throw new Error('Facebook tạm thời bị chặn');
            },
          },
        ),
      /bị chặn/,
    );
    assert.equal(p.results[targetKey].firstComment.status, 'failed');
    assert.match(p.results[targetKey].firstComment.error, /bị chặn/);
    assert.ok(store.getDb().accounts[0].blockedUntil);
  } finally {
    await store.flushDb();
  }
}));

// Nối đăng bài → bình luận đầu bằng đúng hai dạng link createPost trả về: link bài đọc được, hoặc trang đích khi không đọc được.
test('link createPost trả về: có link bài thì xếp bình luận, chỉ có link nhóm thì không', async () => {
  const { postLinkFromResponse } = await import('../dist/backend/modules/social/social/browser.js');
  const graphql = 'for (;;);{"data":{"story_create":{"story":{"url":"https://www.facebook.com/groups/9/posts/3/"}}}}';
  const post = { id: 'p', firstComment: { text: 'link', delaySec: 45 } };
  const target = { accountId: 'a1', type: 'group', targetId: '9' };
  const task = (postLink: string | null) => firstCommentTask(post, target, { status: 'ok', url: postLink || 'https://www.facebook.com/groups/9' });
  assert.equal((task(postLinkFromResponse(graphql))?.payload as { url: string }).url, 'https://www.facebook.com/groups/9/posts/3/');
  assert.equal(task(postLinkFromResponse('<html></html>')), null);
});

test('runFirstComment: báo tiến độ trong lúc bình luận', withTestDb(async () => {
  await store.initializeStore();
  try {
    seedAccount('a1');
    const p = createPost({ content: 'Bài', targets: [{ accountId: 'a1', type: 'page', targetId: 'pg1' }], firstComment: { text: 'link' } });
    p.results = { 'a1:page:pg1': { status: 'ok', url: 'https://www.facebook.com/p/9' } };
    let during: string[] = [];
    await runFirstComment(
      { postId: p.id, targetKey: 'a1:page:pg1', accountId: 'a1', actAs: 'pg1', url: 'https://www.facebook.com/p/9', text: 'link' },
      { comment: async () => { during = listActivities().map((a) => a.ref); return { ok: true }; } },
    );
    assert.deepEqual(during, [p.id]);
    assert.deepEqual(listActivities(), []);
  } finally {
    await store.flushDb();
  }
}));
