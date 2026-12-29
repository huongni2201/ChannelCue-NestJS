// App tắt giữa chừng hoặc đổi chế độ: không kẹt, không đếm đôi, không tự gửi lại thứ có thể đã gửi.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, rmSync, utimesSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-interrupted-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const base = '../dist/backend/modules/social';
const store = await import('../dist/backend/infrastructure/store.js');
const care = await import(`${base}/social/customer-care.js`);
const campaigns = await import(`${base}/social/campaigns.js`);
const leads = await import(`${base}/social/marketing-leads.js`);
const outreach = await import(`${base}/social/outreach.js`);
const agy = await import(`${base}/ai/agy.js`);

const run = (fn: () => Promise<void> | void) => withTestDb(async () => {
  await store.initializeStore();
  await fn();
  await store.flushDb();
});

test('chuyển sang tự động khi chưa có cài đặt chăm khách: autoSend được bật', run(() => {
  delete store.getDb().outreach;
  care.setCareMode('automatic');
  assert.equal(store.getDb().outreach.settings.autoSend, true);
}));

test('bình luận chờ duyệt rồi đăng chỉ tính một lần trong ngày', () => {
  const at = new Date().toISOString();
  assert.equal(campaigns.todayCount({ history: [{ status: 'queued', url: 'u1', at }, { status: 'ok', url: 'u1', at }, { status: 'ok', url: 'u2', at }] }), 2);
});

test('mục duyệt đang gửi dở quay về hàng chờ kèm cảnh báo; mục chờ không bị cắt', run(() => {
  const d = store.getDb();
  d.approvals = [{ id: 'x1', tool: 'reply_message', args: {}, status: 'running' }, ...Array.from({ length: 500 }, (_, i) => ({ id: `d${i}`, tool: 'engage', args: {}, status: 'done' })), { id: 'old', tool: 'engage', args: {}, status: 'pending' }] as never;
  care.recoverApprovals();
  care.enqueueAgentAction('engage', {});
  const pending = care.listPending().filter((x: { kind: string }) => x.kind === 'agent');
  assert.ok(pending.some((x: { id: string }) => x.id === 'ag:old'));
  assert.match(String(pending.find((x: { id: string }) => x.id === 'ag:x1')?.note), /app tắt giữa lúc gửi/);
}));

test('khách đã trả lời không gửi lại; cờ đang gửi được gỡ', run(() => {
  store.getDb().leads = [{ id: 'l1', status: 'sent', commentUrl: 'https://www.facebook.com/c', reply: 'chào' }, { id: 'l2', sending: true }] as never;
  assert.throws(() => leads.sendLeadReply('l1'), /đã trả lời/);
  leads.recoverLeadSends();
  const l2 = store.getDb().leads[1];
  assert.equal(l2.sending, undefined);
  assert.match(l2.error, /kiểm tra/);
}));

test('tin có thể đã gửi không được duyệt lại theo lô', run(() => {
  store.getDb().outreach = { settings: {}, items: [{ id: 'm1', status: 'sending' }, { id: 'm2', status: 'draft' }] } as never;
  outreach.abortSend('m1', 'app tắt giữa lúc gửi', { maybeSent: true });
  assert.deepEqual(outreach.approve(['m1', 'm2']).map((x: { id: string }) => x.id), ['m2']);
  assert.deepEqual(outreach.approve(['m1'], { confirmed: true }).map((x: { id: string }) => x.id), ['m1']);
}));

test('tắt app dừng agy đang chạy; thư mục việc cũ được dọn, mới thì giữ', async () => {
  const done = agy.spawnAgy(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], '', os.tmpdir(), 60_000);
  setTimeout(() => agy.stopAgy(), 200);
  const started = Date.now();
  await assert.rejects(done);
  assert.ok(Date.now() - started < 20_000);

  const root = path.join(dataDir, 'tmp');
  const [old, fresh] = [path.join(root, 'cc-agy-old'), path.join(root, 'cc-agy-new')];
  mkdirSync(old, { recursive: true });
  mkdirSync(fresh, { recursive: true });
  const past = new Date(Date.now() - 2 * 3_600_000);
  utimesSync(old, past, past);
  agy.cleanStaleAgyDirs(root);
  assert.deepEqual([existsSync(old), existsSync(fresh)], [false, true]);
});
