import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-comment-actions-test-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import('../dist/backend/infrastructure/store.js');
const { listTasks, handlerNames } = await import('../dist/backend/modules/social/queue/task-queue.js');
const { saveRule } = await import('../dist/backend/modules/social/social/comment-rules.js');
const { HIDE_COMMENT_LABEL, PRIVATE_REPLY_LABEL } = await import('../dist/backend/modules/social/social/browser.js');
const { planCommentAction, runCommentAction } = await import('../dist/backend/modules/social/social/comment-actions.js');
const { pollGap, watchedPostUrls } = await import('../dist/backend/modules/social/social/inbox.js');

function seedAccount(id: string) {
  const db = store.getDb();
  db.accounts ||= [];
  db.accounts.push({ id, platform: 'facebook', label: `FB ${id}`, cookies: {} });
  // Luật mà basePayload trỏ tới: việc trong hàng đợi chỉ chạy khi luật còn bật.
  if (id === 'a1') (db.commentRules ||= []).push({ id: 'r1', accountId: 'a1', active: true, mode: 'live', keywords: [], replies: [], postUrls: [], createdAt: new Date().toISOString() });
}

function seedInboxItem(id: string, extra: Record<string, unknown> = {}) {
  const db = store.getDb();
  db.inbox ||= [];
  const item = {
    id,
    key: `fb:a1:${id}`,
    platform: 'facebook',
    accountId: 'a1',
    kind: 'comment',
    author: 'An',
    text: 'Cho mình xin link 0912345678',
    url: 'https://www.facebook.com/p/1?comment_id=999',
    postUrl: 'https://www.facebook.com/p/1',
    createdAt: new Date().toISOString(),
    ...extra,
  };
  db.inbox.unshift(item);
  return item;
}

function fillActionLog(accountId: string, kind: string, count: number) {
  const db = store.getDb();
  db.actionLog ||= [];
  const at = new Date().toISOString();
  for (let i = 0; i < count; i++) {
    db.actionLog.push({ accountId, url: `https://www.facebook.com/p/${i}`, at, kind });
  }
}

const okDeps = {
  hide: async () => ({ ok: true }),
  reply: async () => ({ ok: true }),
  dm: async () => ({ ok: true }),
};

const basePayload = {
  itemId: 'i1',
  ruleId: 'r1',
  accountId: 'a1',
  actAs: 'p1',
  reply: 'ok',
  dm: 'link',
  hide: false,
  phones: [] as string[],
  dryRun: true,
};

test('nhãn nút: khớp tiếng Việt và tiếng Anh', () => {
  assert.ok(HIDE_COMMENT_LABEL.test('Ẩn bình luận'));
  assert.ok(HIDE_COMMENT_LABEL.test('Hide comment'));
  assert.ok(PRIVATE_REPLY_LABEL.test('Send message'));
  assert.ok(PRIVATE_REPLY_LABEL.test('Nhắn tin'));
  assert.equal(HIDE_COMMENT_LABEL.test('Ẩn bình luận khỏi bài'), false);
});

test('runCommentAction: thứ tự hide → reply → dm, truyền dryRun và actAs', withTestDb(async () => {
  await store.initializeStore();
  try {
    const calls: [string, boolean | undefined, string | undefined][] = [];
    const deps = {
      hide: async (_a: unknown, _u: string, o?: { dryRun?: boolean; actAs?: string }) => {
        calls.push(['hide', o?.dryRun, o?.actAs]);
        return { ok: true, dryRun: o?.dryRun, shot: 'hide.png' };
      },
      reply: async (_a: unknown, _u: string, _t: string, o?: { dryRun?: boolean; actAs?: string }) => {
        calls.push(['reply', o?.dryRun, o?.actAs]);
        return { ok: true, dryRun: o?.dryRun, shot: 'reply.png' };
      },
      dm: async (_a: unknown, _u: string, _t: string, o?: { dryRun?: boolean; actAs?: string }) => {
        calls.push(['dm', o?.dryRun, o?.actAs]);
        return { ok: true, dryRun: o?.dryRun, shot: 'dm.png' };
      },
    };
    seedAccount('a1');
    const it = seedInboxItem('i1');
    const out = await runCommentAction(
      { itemId: 'i1', ruleId: 'r1', accountId: 'a1', actAs: 'p1', reply: 'ok', dm: 'link', hide: true, phones: [], dryRun: true },
      deps,
    );
    assert.deepEqual(calls.map((c) => c[0]), ['hide', 'reply', 'dm']);
    assert.ok(calls.every((c) => c[1] === true && c[2] === 'p1'));
    assert.deepEqual(out.map((s) => s.status), ['dry', 'dry', 'dry']);
    assert.deepEqual((store.getDb().actionLog || []).length, 0);
    assert.equal(it.auto.ruleId, 'r1');
    assert.equal(it.auto.steps.length, 3);
    assert.equal(store.getDb().commentAutoLog.length, 0);
  } finally {
    await store.flushDb();
  }
}));

test('hạn mức dm chạm trần → dm skipped, không ném lỗi', withTestDb(async () => {
  await store.initializeStore();
  try {
    seedAccount('a1');
    seedInboxItem('i1');
    fillActionLog('a1', 'dm', 25);
    fillActionLog('a1', 'hide', 10);
    const out = await runCommentAction({ ...basePayload, hide: true, dryRun: false }, okDeps);
    assert.deepEqual(out.map((s) => [s.step, s.status]), [['hide', 'ok'], ['reply', 'ok'], ['dm', 'skipped']]);
    assert.equal((store.getDb().actionLog || []).filter((x: { kind: string }) => x.kind === 'comment').length, 1);

    // Ẩn bình luận đạt 30/giờ thì bị skipped
    fillActionLog('a1', 'hide', 20);
    const out2 = await runCommentAction({ ...basePayload, hide: true, reply: '', dm: '', dryRun: false }, okDeps);
    assert.deepEqual(out2.map((s) => [s.step, s.status]), [['hide', 'skipped']]);
  } finally {
    await store.flushDb();
  }
}));

test('bị chặn giữa chừng → noteFailure và dừng các bước sau', withTestDb(async () => {
  await store.initializeStore();
  try {
    seedAccount('a1');
    seedInboxItem('i1');
    let dmCalled = false;
    const deps = {
      hide: async () => ({ ok: true }),
      reply: async () => { throw new Error('Facebook tạm thời bị chặn bình luận'); },
      dm: async () => { dmCalled = true; return { ok: true }; },
    };
    const out = await runCommentAction({ ...basePayload, hide: true, dryRun: false }, deps);
    assert.deepEqual(out.map((s) => [s.step, s.status]), [['hide', 'ok'], ['reply', 'failed']]);
    assert.equal(dmCalled, false);
    assert.ok(store.getDb().accounts[0].blockedUntil);
  } finally {
    await store.flushDb();
  }
}));

test('có phones → tạo lead với postUrl = link bình luận, source comment-rule', withTestDb(async () => {
  await store.initializeStore();
  try {
    seedAccount('a1');
    const it = seedInboxItem('i1', { text: 'Gọi mình 0912345678' });
    await runCommentAction({ ...basePayload, reply: '', dm: '', hide: true, phones: ['0912345678'], dryRun: true }, okDeps);
    const leads = store.getDb().leads || [];
    assert.equal(leads.length, 1);
    assert.equal(leads[0].postUrl, it.url);
    assert.equal(leads[0].source, 'comment-rule');
    assert.deepEqual(leads[0].phones, ['0912345678']);
  } finally {
    await store.flushDb();
  }
}));

test('planCommentAction hai lần cùng item → một việc sống', withTestDb(async () => {
  await store.initializeStore();
  try {
    seedAccount('a1');
    saveRule({ accountId: 'a1', actAs: 'p1', keywords: ['link'], replies: ['Đã ib'], dm: 'Link đây' });
    const item = seedInboxItem('i1', { createdAt: new Date(Date.now() + 1000).toISOString() });
    const t1 = await planCommentAction(item);
    const t2 = await planCommentAction(item);
    assert.ok(t1);
    assert.ok(t2);
    assert.equal(t1.id, t2.id);
    assert.equal(t1.dedupeKey, `comment.auto:${item.key}`);
    const live = await listTasks({ kind: 'comment.auto', live: true });
    assert.equal(live.length, 1);
    assert.ok(handlerNames().includes('comment.auto'));
  } finally {
    await store.flushDb();
  }
}));

test('pollGap: có luật bật → 4–6 phút; không → 10–15 phút', withTestDb(async () => {
  await store.initializeStore();
  try {
    seedAccount('a1');
    seedAccount('a2');
    saveRule({ accountId: 'a1', keywords: ['link'], dm: 'x' });
    saveRule({ accountId: 'a2', keywords: ['link'], dm: 'x', active: false });
    assert.equal(pollGap('a1', () => 0), 4 * 60_000);
    assert.equal(pollGap('a1', () => 1), 6 * 60_000);
    assert.equal(pollGap('a2', () => 0), 10 * 60_000);
    assert.equal(pollGap('a2', () => 1), 15 * 60_000);
  } finally {
    await store.flushDb();
  }
}));

test('watchedPostUrls gộp bài app đăng và bài trong luật, không trùng, tối đa 15', withTestDb(async () => {
  await store.initializeStore();
  try {
    seedAccount('a1');
    seedAccount('a2');
    const db = store.getDb();
    db.posts = [
      {
        id: 'p1',
        results: {
          'a1:page:pg1': { status: 'ok', url: 'https://www.facebook.com/page/posts/101' },
          'a1:page:pg2': { status: 'pending', url: 'https://www.facebook.com/page/posts/999' },
          'a2:page:pg3': { status: 'ok', url: 'https://www.facebook.com/page/posts/202' },
        },
      },
    ];
    saveRule({
      accountId: 'a1',
      keywords: ['link'],
      dm: 'x',
      postUrls: [
        'https://www.facebook.com/page/posts/101?ref=share',
        'https://www.facebook.com/page/posts/102',
      ],
    });
    saveRule({
      accountId: 'a1',
      keywords: ['price'],
      dm: 'y',
      active: false,
      postUrls: ['https://www.facebook.com/page/posts/103'],
    });
    saveRule({
      accountId: 'a2',
      keywords: ['link'],
      dm: 'z',
      postUrls: ['https://www.facebook.com/page/posts/204'],
    });

    const urls = watchedPostUrls('a1');
    assert.deepEqual(urls, [
      'https://www.facebook.com/page/posts/101',
      'https://www.facebook.com/page/posts/102',
    ]);

    // Tối đa 15 URL
    const many = Array.from({ length: 20 }, (_, i) => `https://www.facebook.com/page/posts/${300 + i}`);
    saveRule({ accountId: 'a1', keywords: ['mua'], dm: 'z', postUrls: many });
    assert.equal(watchedPostUrls('a1').length, 15);
  } finally {
    await store.flushDb();
  }
}));

test('luật đã trả lời thật → tin thành "replied", không gửi lần hai', withTestDb(async () => {
  await store.initializeStore();
  try {
    seedAccount('a1');
    const it: any = seedInboxItem('once', { status: 'new' });
    await runCommentAction({ ...basePayload, itemId: 'once', dm: '', dryRun: false }, okDeps as any);
    assert.equal(it.status, 'replied');
    let replies = 0;
    await runCommentAction({ ...basePayload, itemId: 'once', dm: '', dryRun: false }, { ...okDeps, reply: async () => { replies++; return { ok: true }; } } as any);
    assert.equal(replies, 0);
  } finally {
    await store.flushDb();
  }
}));

test('planCommentAction đánh dấu tin đã có luật xử lý', withTestDb(async () => {
  await store.initializeStore();
  try {
    seedAccount('a1');
    saveRule({ accountId: 'a1', actAs: '', keywords: ['link'], replies: ['ok'], dm: '', hidePhone: false, postUrls: [], mode: 'dry', active: true });
    const it: any = seedInboxItem('mark', { status: 'new' });
    assert.ok(await planCommentAction(it));
    assert.ok(Date.parse(it.autoTaskAt));
  } finally {
    await store.flushDb();
  }
}));

test('bước đã xong được lưu ngay, không đợi cả ba bước', withTestDb(async () => {
  await store.initializeStore();
  try {
    seedAccount('a1');
    const item = seedInboxItem('i1') as { status?: string; auto?: { steps: { step: string; status: string }[] } };
    let seen: unknown;
    await runCommentAction({ ...basePayload, dryRun: false }, {
      ...okDeps,
      dm: async () => { seen = [item.status, item.auto?.steps.map((s) => `${s.step}=${s.status}`)]; return { ok: true }; },
    });
    assert.deepEqual(seen, ['replied', ['reply=ok']]);
  } finally {
    await store.flushDb();
  }
}));
