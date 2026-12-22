import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-auto-reply-test-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import('../dist/backend/infrastructure/store.js');
const { autoSendVerdict } = await import('../dist/backend/modules/social/social/auto-reply-policy.js');
const care = await import('../dist/backend/modules/social/social/customer-care.js');

const NOW = Date.parse('2026-12-22T10:00:00Z');
const at = (hoursAgo: number) => new Date(NOW - hoursAgo * 3600_000).toISOString();
const ctx = { now: NOW, newerFromSameThread: false, zaloHandledByChatHub: false };
const verdict = (item: Record<string, unknown>, extra = {}) =>
  autoSendVerdict({ platform: 'facebook', createdAt: at(1), sources: ['ship.txt'], ...item }, { ...ctx, ...extra }).auto;

test('chỉ tự gửi khi có tài liệu hoặc là lời chào', () => {
  assert.equal(verdict({ text: 'ship tỉnh bao nhiêu' }), true);
  assert.equal(verdict({ text: 'chào shop', sources: [] }), true);
  assert.equal(verdict({ text: 'có xuất hóa đơn đỏ không', sources: [] }), false);
});

test('khiếu nại, hoàn tiền, mặc cả → cần người duyệt, dù có tài liệu', () => {
  assert.equal(verdict({ text: 'giá bao nhiêu, hàng lỗi hoàn tiền đi' }), false);
  assert.equal(verdict({ text: 'bớt cho mình chút được không' }), false);
  assert.equal(verdict({ text: 'bot cho minh chut duoc khong' }), false);
});

test('đã có luật xử lý, tin mới hơn, tin cũ, Zalo do Kênh Chat lo → không tự gửi', () => {
  const text = 'ship tỉnh bao nhiêu';
  assert.equal(verdict({ text, auto: { steps: [] } }), false);
  assert.equal(verdict({ text, autoTaskAt: at(0) }), false);
  assert.equal(verdict({ text }, { newerFromSameThread: true }), false);
  assert.equal(verdict({ text, createdAt: at(25) }), false);
  assert.equal(verdict({ text, platform: 'zalo' }, { zaloHandledByChatHub: true }), false);
  assert.equal(verdict({ text }, { zaloHandledByChatHub: true }), true);
});

const withStore = (fn: () => Promise<void>) => withTestDb(async () => {
  await store.initializeStore();
  try { care.setCareMode('tu-dong'); await fn(); } finally { await store.flushDb(); }
});

function seed(id: string, extra: Record<string, unknown> = {}) {
  const db = store.getDb();
  db.inbox ||= [];
  const item = { id, key: id, platform: 'facebook', accountId: 'a1', kind: 'message', threadId: id, author: 'An', text: 'ship tỉnh bao nhiêu', status: 'new', suggestion: 'Dạ 35k ạ', sources: ['ship.txt'], createdAt: new Date().toISOString(), ...extra };
  db.inbox.unshift(item);
  return item;
}

function fakeSend(sent: string[], delayMs = 0) {
  return { sendReply: async (itemId: string) => {
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    sent.push(itemId);
    const it = store.getDb().inbox.find((x: { id: string }) => x.id === itemId);
    it.status = 'replied';
    return it;
  } };
}

test('autoTick chỉ gửi câu an toàn, tin bị chặn không chiếm chỗ và hiện lý do', withStore(async () => {
  const sent: string[] = [];
  seed('ok');
  for (const id of ['k1', 'k2', 'k3']) seed(id, { text: 'hàng lỗi, hoàn tiền' });
  await care.autoTick(fakeSend(sent));
  assert.deepEqual(sent, ['ok']);
  const blocked = care.listPending().find((x) => x.id === 'ib:k1')!;
  assert.match(String(blocked.note), /cần bạn duyệt/i);
  assert.deepEqual(blocked.sources, ['ship.txt']);
}));

test('tin mới hơn trong cùng cuộc → không gửi nháp cũ', withStore(async () => {
  const sent: string[] = [];
  seed('cu', { threadId: 't', createdAt: new Date(Date.now() - 60_000).toISOString() });
  seed('moi', { threadId: 't', suggestion: '' });
  await care.autoTick(fakeSend(sent));
  assert.deepEqual(sent, []);
}));

test('duyệt không tự trừ hạn mức lần hai (sendReply đã trừ)', withStore(async () => {
  seed('a');
  await care.approvePending('ib:a', {}, fakeSend([]));
  assert.equal(Object.values<any>(store.getDb().agentUsage || {}).reduce((n, u) => n + u.comments, 0), 0);
}));

test('một tin chỉ gửi một lần, kể cả bấm duyệt hai lần cùng lúc', withStore(async () => {
  const sent: string[] = [];
  seed('a');
  const deps = fakeSend(sent, 20);
  const results = await Promise.allSettled([care.approvePending('ib:a', {}, deps), care.approvePending('ib:a', {}, deps)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  await assert.rejects(care.approvePending('ib:a', {}, deps));
  assert.deepEqual(sent, ['a']);
}));
