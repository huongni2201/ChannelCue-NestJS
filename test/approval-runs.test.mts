// "AI soạn, tôi duyệt": mặc định phải chờ duyệt, và bấm Duyệt thì làm thật.
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

process.env.REVID_DATA_DIR = path.join(os.tmpdir(), `cc-approval-runs-${process.pid}`);
const store = await import('../dist/backend/infrastructure/store.js');
const agent = await import('../dist/backend/modules/social/ai/agent.js');
const care = await import('../dist/backend/modules/social/social/customer-care.js');
const dbTest = (fn: () => Promise<void>) => withTestDb(async () => { try { await fn(); } finally { await store.flushDb(); } });

async function setup() {
  await store.initializeStore();
  const d = store.getDb();
  delete d.settings.careMode;
  d.settings.agent = {};
  d.settings.automationPaused = false;
  d.approvals = [];
  d.posts = [];
  d.engagements = [];
  d.inbox = [];
  d.leads = [];
  d.agentUsage = {};
  d.bridge = { tasks: [] };
  d.accounts = [{ id: 'fb1', platform: 'facebook', label: 'Nick thử', cookies: {}, extra: {} }];
  return d;
}
const approve = (tool: string, args: object) => { care.setCareMode('review'); return care.approvePending(`ag:${care.enqueueAgentAction(tool, args).approvalId}`); };
const dmDraft = (profileUrl: string) => ({ settings: {}, templates: [], items: [{ id: 'dm_1', status: 'draft', text: 'chào', author: 'An', accountId: 'fb1', profileUrl }] });

test('phân biệt thao tác gửi trực tiếp với đọc dữ liệu và tạo bài chờ duyệt', () => {
  for (const tool of ['engage', 'reply_message', 'send_outreach', 'join_groups']) {
    assert.equal(care.isSendAction(tool), true, tool);
  }
  for (const tool of ['list_channels', 'check_posts', 'create_post']) {
    assert.equal(care.isSendAction(tool), false, tool);
  }
});

test('cài mới ở chế độ "tôi duyệt": bài trợ lý tạo phải chờ duyệt', dbTest(async () => {
  const d = await setup();
  assert.equal(care.getCareMode(), 'review');
  await agent.__runTool('create_post', { content: 'x', targets: [{ accountId: 'fb1', type: 'profile', targetId: 'fb1' }], scheduledAt: new Date(Date.now() + 86400e3).toISOString() });
  assert.equal(d.posts[0].status, 'review');
}));

test('duyệt tương tác thì tạo lượt tương tác', dbTest(async () => {
  const d = await setup();
  d.settings.automationPaused = true; // không mở trình duyệt thật trong test
  await approve('engage', { urls: ['https://www.facebook.com/groups/g/posts/1'], accountIds: ['fb1'], comments: ['hay quá'] });
  assert.equal(d.engagements.length, 1);
}));

test('duyệt tin chăm khách thì tin vào hàng gửi', dbTest(async () => {
  const d = await setup();
  d.outreach = dmDraft('https://www.facebook.com/profile.php?id=100');
  const r: any = await approve('send_outreach', { ids: ['dm_1'] });
  // Tài khoản giả chưa đăng nhập nên trình duyệt không mở; chỉ kiểm tin đã vào hàng gửi.
  assert.equal(r.result[0].queued, true);
  assert.equal(d.bridge.tasks.length, 1);
}));

test('duyệt mà không gửi được tin nào thì báo lỗi, không ghi là xong', dbTest(async () => {
  const d = await setup();
  d.outreach = dmDraft('');
  await assert.rejects(approve('send_outreach', { ids: ['dm_1'] }), /link hồ sơ/);
  assert.equal(d.approvals[0].status, 'failed');
}));

test('duyệt trả lời hộp thư thì đi tới bước gửi, không chỉ lưu nháp', dbTest(async () => {
  const d = await setup();
  d.inbox = [{ id: 'ib_1', status: 'new', text: 'giá?', accountId: 'đã-xoá' }];
  await assert.rejects(approve('reply_message', { itemId: 'ib_1', text: 'dạ 100k' }), /tài khoản đã bị xoá/);
}));
