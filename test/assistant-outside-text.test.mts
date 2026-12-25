// Chữ do người lạ viết không được lái trợ lý; tên và số điện thoại khách không rời máy.
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-outside-text-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import('../dist/backend/infrastructure/store.js');
const { suggestNow } = await import('../dist/backend/modules/social/social/inbox.js');
const { __runTool } = await import('../dist/backend/modules/social/ai/agent-tools.js');
const { applyAgentSettings } = await import('../dist/backend/modules/social/ai/agent-state.js');

const withStore = (fn: () => Promise<void>) => withTestDb(async () => {
  await store.initializeStore();
  try { await fn(); } finally { await store.flushDb(); }
});

function seed() {
  const db = store.getDb();
  db.inbox = [{ id: 'm1', key: 'm1', platform: 'facebook', accountId: 'a1', kind: 'message', author: 'Trần Thị Bình', text: 'gọi mình 0912 345 678 nhé', status: 'new' }];
  return db;
}

test('gợi ý trả lời: không gửi tên và số điện thoại cho AI, tên được điền lại sau', withStore(async () => {
  seed();
  const prompts: string[] = [];
  const item = await suggestNow('m1', { ask: async (p: string) => { prompts.push(p); return { text: 'Dạ [TEN], em gọi ngay ạ', provider: 'fake' }; }, search: async () => [] });
  assert.doesNotMatch(prompts[0], /0912|345 678|Trần Thị Bình/);
  assert.equal(item.suggestion, 'Dạ Trần Thị Bình, em gọi ngay ạ');
}));

test('đã đọc hộp thư thì bài trợ lý tạo phải chờ duyệt, kể cả khi không bật duyệt', withStore(async () => {
  const db = seed();
  applyAgentSettings({ requireApproval: false });
  db.accounts = [{ id: 'a1', platform: 'facebook', label: 'A', cookies: {} }];
  const run = { id: 'run1', credits: 0 } as Record<string, unknown>;
  const listed = await __runTool('list_inbox', {}, run) as { items: { text: string }[] };
  assert.doesNotMatch(listed.items[0].text, /0912/);
  await __runTool('create_post', { content: 'x', targets: [{ accountId: 'a1', type: 'profile', targetId: 'a1' }], scheduledAt: new Date(Date.now() + 3_600_000).toISOString() }, run);
  assert.equal(db.posts[0].status, 'review');
}));
