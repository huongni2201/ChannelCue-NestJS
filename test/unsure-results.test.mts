// Lỗi sau khi đã bấm gửi/đăng là "chưa rõ đã lên chưa": không được tự làm lại.
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

process.env.REVID_DATA_DIR = path.join(os.tmpdir(), `cc-unsure-${process.pid}`);
const store = await import('../dist/backend/infrastructure/store.js');
const browser = await import('../dist/backend/modules/social/social/browser.js');
const campaigns = await import('../dist/backend/modules/social/social/campaigns.js');

test('lỗi sau khi nhấn gửi được gắn cờ chưa rõ', async () => {
  await assert.rejects(browser.afterSubmit(async () => { throw new Error('Target page, context or browser has been closed'); }),
    (e: Error & { unsure?: boolean }) => e.unsure === true && /closed/.test(e.message));
});

test('chiến dịch: lỗi chưa rõ thì lượt sau không bình luận bài đó lần hai', withTestDb(async () => {
  await store.initializeStore();
  try {
    const d = store.getDb();
    d.settings.careMode = 'automatic';
    d.accounts = [{ id: 'A', platform: 'facebook', label: 'A', cookies: {}, extra: {} }];
    const c = { id: 'c', name: 'c', accountId: 'A', autoApprove: true, groups: [{ id: '1', name: 'G' }], keywords: [], comments: ['hi'], actAs: [], images: [], dailyLimit: 5, done: {}, history: [] as { error?: string }[] };
    let posted = 0;
    const io = {
      readGroupFeed: (async () => [{ url: 'https://www.facebook.com/groups/1/posts/2', text: 'cần mua' }]) as never,
      engagePost: (async () => { posted++; throw Object.assign(new Error('mất trang sau khi nhấn Enter'), { unsure: true }); }) as never,
      jitter: (async () => {}) as never,
    };
    await campaigns.runCampaign(c, io);
    await campaigns.runCampaign(c, io);
    assert.equal(posted, 1);
    assert.match(c.history.find((h) => h.error)!.error!, /kiểm tra/);
  } finally {
    await store.flushDb();
  }
}));

test('trình duyệt đóng ngay sau khi bấm Đăng thì không tính là đã đăng', async () => {
  const closed = async () => { throw new Error('Target page, context or browser has been closed'); };
  const locator: Record<string, unknown> = { waitFor: closed, isVisible: closed };
  for (const name of ['getByRole', 'filter', 'first', 'last']) locator[name] = () => locator;
  await assert.rejects(browser.submitComposer({ shot: async () => '' } as never, locator as never, { click: async () => {} } as never, 0),
    (e: Error & { unsure?: boolean }) => e.unsure === true);
});
