// Lượt "chưa rõ đã gửi" vẫn có thể đã lên Facebook: phải tính vào hạn mức an toàn như lượt thành công.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-unsure-quota-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

const S = '../dist/backend/modules/social/social';
const store = await import('../dist/backend/infrastructure/store.js');
const guard = await import('../dist/backend/modules/social/accounts/guard.js');
const agent = await import('../dist/backend/modules/social/ai/agent-state.js');
const bridge = await import('../dist/backend/modules/social/platforms/bridge.js');
const tasks = await import(`${S}/browser-tasks.js`);
const campaigns = await import(`${S}/campaigns.js`);
const engage = await import(`${S}/engage.js`);
const leads = await import(`${S}/marketing-leads.js`);
const bumps = await import(`${S}/marketing-bumps.js`);
const inbox = await import(`${S}/inbox.js`);
const publisher = await import(`${S}/publisher.js`);
const { runCommentAction } = await import(`${S}/comment-actions.js`);
const { runFirstComment } = await import(`${S}/first-comment.js`);

const URL = 'https://www.facebook.com/groups/1/posts/2';
const unsure = async () => { throw Object.assign(new Error('mất trang sau khi nhấn Enter'), { unsure: true }); };
const notSent = async () => { throw new Error('không thấy ô bình luận'); };
const used = (kind?: string) => guard.quota('a', kind ? { kind } : {}).usedDay;

const dbTest = (fn: (d: ReturnType<typeof store.getDb>) => Promise<void>) => withTestDb(async () => {
  await store.initializeStore();
  const d = store.getDb();
  d.settings.automationPaused = false;
  d.settings.careMode = 'automatic';
  d.accounts = [{ id: 'a', platform: 'facebook', label: 'A', cookies: {}, extra: { profileId: 'p1' } }] as never;
  fs.mkdirSync(path.join(dataDir, 'profiles', 'p1'), { recursive: true });
  try { await fn(d); } finally { await store.flushDb(); }
});
/** Chờ mọi việc đã xếp cho tài khoản chạy xong. */
const idle = () => new Promise<void>((resolve) => { publisher.enqueueTask(async () => resolve(), 'a'); });

test('tin chăm khách chưa rõ: tính vào hạn mức nhắn tin; chắc chắn chưa gửi thì không', dbTest(async (d) => {
  const real = { ...tasks.io };
  tasks.io.gap = async () => {};
  try {
    const run = async (result: object) => {
      const task = bridge.enqueueDmTask({ accountId: 'a', ref: 'dm', userId: '100', text: 'chào', author: 'An' });
      d.outreach = { items: [{ id: 'dm', status: 'sending', text: 'chào', author: 'An', accountId: 'a', profileUrl: 'https://facebook.com/profile.php?id=100', taskId: task.id }] };
      tasks.io.sendDm = async () => result;
      await tasks.executeBrowserTask(task.id);
    };
    await run({ ok: false, sent: false, error: 'không thấy ô soạn tin' });
    assert.equal(used('dm'), 0);
    await run({ ok: false, sent: false, maybeSent: true, error: 'chưa thấy ô soạn tin trống' });
    assert.equal(used('dm'), 1);
    assert.equal(d.outreach.items[0].maybeSent, true);
  } finally { Object.assign(tasks.io, real); }
}));

test('úp bài giao tay chưa rõ: tính hạn mức', dbTest(async () => {
  const real = { ...tasks.io };
  Object.assign(tasks.io, { bumpPost: unsure, gap: async () => {} });
  try {
    const task = bridge.enqueueScanTask({ action: 'bump', accountId: 'a', options: { url: URL, message: 'hi' } });
    await tasks.executeBrowserTask(task.id);
    assert.equal(used(), 1);
  } finally { Object.assign(tasks.io, real); }
}));

test('hai chiến dịch cùng gặp một bài: bình luận chưa rõ thì chiến dịch sau bỏ qua', dbTest(async () => {
  const campaign = (id: string) => ({ id, name: id, accountId: 'a', autoApprove: true, groups: [{ id: '1', name: 'G' }], keywords: [], comments: ['hi'], actAs: [], images: [], dailyLimit: 5, done: {}, history: [] });
  let posted = 0;
  const before = agent.usage().comments;
  const io = { readGroupFeed: async () => [{ url: URL, text: 'cần mua' }], engagePost: async () => { posted++; return unsure(); }, jitter: async () => {} };
  await campaigns.runCampaign(campaign('c1'), io);
  await campaigns.runCampaign(campaign('c2'), io);
  assert.equal(posted, 1);
  assert.equal(used(), 1);
  assert.equal(agent.usage().comments, before + 1, 'trần bình luận mỗi ngày của trợ lý cũng phải tính');
}));

test('bình luận chiến dịch đã duyệt mà chưa rõ: tính hạn mức, không gửi lần hai, có cảnh báo', dbTest(async (d) => {
  const c = { id: 'c', name: 'c', accountId: 'a', groups: [], history: [] as { error?: string }[] };
  d.campaigns = [c] as never;
  const args = { campaignId: 'c', accountId: 'a', url: URL, text: 'hi' };
  await assert.rejects(campaigns.postCampaignComment(args, { engagePost: unsure }), /có thể đã lên/);
  assert.match(c.history[0].error!, /có thể đã lên/);
  assert.equal(used(), 1);
  await assert.rejects(campaigns.postCampaignComment(args, { engagePost: unsure }), /đã được bình luận/);
}));

for (const [name, engagePost, count, marked] of [['chưa rõ', unsure, 1, true], ['chắc chắn chưa gửi', notSent, 0, false]] as const) {
  test(`tương tác hàng loạt, lỗi ${name}: hạn mức ${count}`, dbTest(async () => {
    const real = { ...engage.io };
    Object.assign(engage.io, { engagePost, jitter: async () => {} });
    try {
      engage.createJob({ accountIds: ['a'], urls: [URL], comments: ['hi'] });
      await idle();
      assert.equal(used(), count);
      assert.equal(guard.alreadyCommented(URL), marked);
    } finally { Object.assign(engage.io, real); }
  }));
}

test('trả lời khách tiềm năng chưa rõ: tính hạn mức và báo người dùng kiểm tra', dbTest(async (d) => {
  const real = { ...leads.io };
  leads.io.replyToComment = unsure;
  const lead: Record<string, unknown> = { id: 'l', accountId: 'a', commentUrl: `${URL}?comment_id=3`, reply: 'chào', status: 'new' };
  d.leads = [lead] as never;
  try {
    leads.sendLeadReply('l');
    await idle();
    assert.equal(used(), 1);
    assert.match(String(lead.error), /có thể đã lên/);
  } finally { Object.assign(leads.io, real); }
}));

test('úp bài chưa rõ: tính hạn mức', dbTest(async (d) => {
  const real = { ...bumps.io };
  bumps.io.bumpPost = unsure;
  d.bumps = [{ id: 'x', accountId: 'a', label: 'x', postUrl: URL, times: ['08:00'], comments: ['hi'], active: true, dryRun: false, history: [] }] as never;
  try {
    bumps.runBumpNow('x');
    await idle();
    assert.equal(used(), 1);
  } finally { Object.assign(bumps.io, real); }
}));

test('đăng bài chưa rõ: tính hạn mức', dbTest(async (d) => {
  const real = { ...publisher.io };
  Object.assign(publisher.io, { createPost: unsure, jitter: async () => {} });
  d.posts = [{ id: 'p', status: 'scheduled', scheduledAt: '2026-01-01T00:00:00.000Z', content: 'x', targets: [{ accountId: 'a', type: 'group', targetId: '1' }] }] as never;
  try {
    await publisher.publishPost('p');
    assert.equal(used(), 1);
  } finally { Object.assign(publisher.io, real); }
}));

test('trả lời hộp thư chưa rõ: tính hạn mức và trần của trợ lý', dbTest(async () => {
  const before = agent.usage().comments;
  const it = { id: 'i', accountId: 'a', platform: 'facebook', kind: 'message', url: 'https://www.facebook.com/messages/t/1/' };
  await assert.rejects(inbox.sendToItem(it, 'chào', { kind: 'reply', io: { replyMessenger: unsure, replyFacebook: unsure } }), { unsure: true });
  assert.equal(used('reply'), 1);
  assert.equal(agent.usage().comments, before + 1);
}));

test('luật bình luận: bước nhắn riêng chưa rõ thì tính vào hạn mức nhắn tin', dbTest(async (d) => {
  d.commentRules = [{ id: 'r', accountId: 'a', active: true, mode: 'live', keywords: [], replies: [], postUrls: [], createdAt: new Date().toISOString() }] as never;
  d.inbox = [{ id: 'i', key: 'fb:a:i', platform: 'facebook', accountId: 'a', kind: 'comment', author: 'An', text: 'giá?', url: `${URL}?comment_id=3`, postUrl: URL, createdAt: new Date().toISOString() }] as never;
  const steps = await runCommentAction({ itemId: 'i', ruleId: 'r', accountId: 'a', actAs: '', reply: '', dm: 'chào', hide: false, phones: [], dryRun: false },
    { hide: unsure, reply: unsure, dm: unsure } as never);
  assert.equal(steps[0].status, 'failed');
  assert.equal(used('dm'), 1);
}));

test('bình luận đầu chưa rõ: tính hạn mức bình luận', dbTest(async (d) => {
  d.posts = [{ id: 'p', status: 'done', content: 'x', firstComment: { text: 'link', delaySec: 45 }, targets: [{ accountId: 'a', type: 'group', targetId: '1' }], results: { 'a:group:1': { status: 'ok', url: URL } } }] as never;
  await assert.rejects(runFirstComment({ postId: 'p', targetKey: 'a:group:1', accountId: 'a', url: URL, text: 'link', actAs: '' }, { comment: unsure } as never));
  assert.equal(used('comment'), 1);
}));

test('app tắt giữa lúc gửi tin hoặc đăng bài: lượt dở dang cũng tính vào hạn mức', dbTest(async (d) => {
  const task = bridge.enqueueDmTask({ accountId: 'a', ref: 'dm', userId: '100', text: 'chào', author: 'An' });
  d.outreach = { items: [{ id: 'dm', status: 'sending', text: 'chào', author: 'An', accountId: 'a', profileUrl: 'https://facebook.com/profile.php?id=100', taskId: task.id }] };
  bridge.startTask(task.id);
  tasks.failStaleTasks();
  assert.equal(used('dm'), 1);

  d.posts = [{ id: 'p', status: 'publishing', content: 'x', targets: [{ accountId: 'a', type: 'group', targetId: '1' }], results: { 'a:group:1': { status: 'running' } } }] as never;
  await publisher.publishPost('p');
  assert.equal(used(), 2);
}));

test('hàng đợi chăm khách vượt trần: tin đã gửi, chưa rõ được giữ để không nhắn trùng', dbTest(async (d) => {
  const { draftBatch, MAX_ITEMS } = await import(`${S}/outreach.js`);
  const failed = Array.from({ length: MAX_ITEMS }, (_, i) => ({ id: `f${i}`, status: 'failed', leadId: `l${i}` }));
  d.outreach = { items: [...failed, { id: 'sent', status: 'sent', leadId: 's' }, { id: 'maybe', status: 'failed', maybeSent: true, leadId: 'm' }] } as never;
  await draftBatch({ limit: 1 });
  const ids = d.outreach.items.map((x: { id: string }) => x.id);
  assert.equal(ids.length, MAX_ITEMS);
  assert.deepEqual(ids.slice(-3), [`f${MAX_ITEMS - 3}`, 'sent', 'maybe']);
}));
