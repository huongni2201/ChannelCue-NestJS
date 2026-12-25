import assert from 'node:assert/strict';
import { test } from 'node:test';
import { query } from '../dist/backend/infrastructure/db.js';
import { lockAccount, isAccountLocked } from '../dist/backend/modules/social/queue/account-locks.js';
import { enqueue, getTask, listTasks, stats, claimNext, finishTask, cancelTask, drain, recoverStale, registerHandler, queueCounts } from '../dist/backend/modules/social/queue/task-queue.js';
import { withTestDb } from './helpers/db.mts';

const mk = (o = {}) => enqueue({ kind: 'k', what: 'việc', ...o });

test('enqueue rồi getTask trả cùng dữ liệu, status queued, priority mặc định 1', withTestDb(async () => {
  const t = await mk({ payload: { a: 1 }, accountId: 'acc1' });
  const got = await getTask(t.id);
  assert.equal(got?.status, 'queued');
  assert.equal(got?.priority, 1);
  assert.deepEqual(got?.payload, { a: 1 });
  assert.equal(got?.accountId, 'acc1');
  assert.equal(got?.createdBy, 'human');
}));

test('enqueue không có what ném lỗi tiếng Việt', withTestDb(async () => {
  await assert.rejects(enqueue({ kind: 'k', what: '' }), /việc mới phải có mô tả \(what\)/);
  await assert.rejects(enqueue({ kind: '', what: 'x' }), /việc mới phải có loại \(kind\)/);
}));

test('dedupeKey đang sống trả cùng id; sau khi xong thì tạo mới', withTestDb(async () => {
  const a = await mk({ dedupeKey: 'post:1' });
  const b = await mk({ dedupeKey: 'post:1' });
  assert.equal(a.id, b.id);
  const claimed = await claimNext();
  await finishTask(claimed!, { ok: true });
  const c = await mk({ dedupeKey: 'post:1' });
  assert.notEqual(c.id, a.id);
}));

test('claimNext song song trên 1 việc: chỉ một bên nhận được', withTestDb(async () => {
  await mk();
  const r = await Promise.all([claimNext(), claimNext(), claimNext()]);
  assert.equal(r.filter(Boolean).length, 1);
}));

test('claimNext bỏ qua việc của account đang bị khóa, lấy việc kế', withTestDb(async () => {
  await lockAccount('busy');
  await mk({ accountId: 'busy', what: 'bị chặn' });
  const free = await mk({ what: 'tự do' });
  assert.equal((await claimNext())?.id, free.id);
  assert.equal(await claimNext(), null);
}));

test('claimNext theo priority rồi thứ tự tạo; giữ khóa account', withTestDb(async () => {
  const low = await mk({ priority: 'low' });
  const n1 = await mk({ accountId: 'a' });
  const hi = await mk({ priority: 'high' });
  assert.equal((await claimNext())?.id, hi.id);
  assert.equal((await claimNext())?.id, n1.id);
  assert.equal(await isAccountLocked('a'), true);
  assert.equal((await claimNext())?.id, low.id);
}));

test('việc có notBefore trong tương lai chưa được nhận', withTestDb(async () => {
  await mk({ notBefore: new Date(Date.now() + 3600_000).toISOString() });
  assert.equal(await claimNext(), null);
}));

test('finishTask lỗi retryable: về queued có notBefore tương lai; hết lượt thì dead', withTestDb(async () => {
  const t = await mk({ maxAttempts: 2, accountId: 'a' });
  const attempt1 = await claimNext();
  assert.equal(attempt1?.id, t.id);
  const r1 = await finishTask(attempt1!, { ok: false, error: 'lỗi mạng' });
  assert.equal(r1?.status, 'queued');
  assert.ok(Date.parse(r1!.notBefore!) > Date.now());
  assert.equal(await isAccountLocked('a'), false);
  await query('UPDATE cc_tasks SET not_before = now()');
  const attempt2 = await claimNext();
  const r2 = await finishTask(attempt2!, { ok: false, error: 'lại lỗi' });
  assert.equal(r2?.status, 'dead');
  assert.equal(r2?.error, 'lại lỗi');
}));

test('finishTask ok:false retryable:false thì failed', withTestDb(async () => {
  const t = await mk();
  const claim = await claimNext();
  assert.equal(claim?.id, t.id);
  assert.equal((await finishTask(claim!, { ok: false, error: 'sai tham số', retryable: false }))?.status, 'failed');
}));

test('recoverStale({ all }) đưa việc running về queued, mở khóa account; việc done không đổi', withTestDb(async () => {
  const run = await mk({ accountId: 'a' });
  const done = await mk();
  await claimNext();
  const second = await claimNext();
  await finishTask(second!, { ok: true });
  assert.equal(await recoverStale({ all: true }), 1);
  assert.equal((await getTask(run.id))?.status, 'queued');
  assert.equal((await getTask(done.id))?.status, 'done');
  assert.equal(await isAccountLocked('a'), false);
}));

test('recoverStale mặc định chỉ lấy việc quá hạn khóa', withTestDb(async () => {
  const t = await mk();
  await claimNext();
  assert.equal(await recoverStale(), 0);
  await query("UPDATE cc_tasks SET locked_until = now_plus(-1000)");
  assert.equal(await recoverStale(), 1);
  assert.equal((await getTask(t.id))?.status, 'queued');
}));

test('drain gọi handler, ghi done; loại không có handler thì dead', withTestDb(async () => {
  registerHandler('chay-duoc', async () => ({ ok: true, result: { n: 1 } }));
  const ok = await enqueue({ kind: 'chay-duoc', what: 'a' });
  const none = await enqueue({ kind: 'khong-co', what: 'b' });
  const out = await drain({ max: 5 });
  assert.equal(out.ran, 2);
  assert.equal((await getTask(ok.id))?.status, 'done');
  const dead = await getTask(none.id);
  assert.equal(dead?.status, 'dead');
  assert.match(dead?.error ?? '', /chưa có bộ xử lý/);
}));

test('cancelTask việc đã done trả ok:false; việc sống thì cancelled', withTestDb(async () => {
  const a = await mk();
  const b = await mk();
  const claim = await claimNext();
  await finishTask(claim!, { ok: true });
  assert.equal((await cancelTask(a.id)).ok, false);
  assert.equal((await cancelTask(b.id)).task?.status, 'cancelled');
  await assert.rejects(cancelTask('khong-co'), /không tìm thấy việc/);
}));

test('listTasks lọc và stats đếm', withTestDb(async () => {
  await mk({ kind: 'x', createdBy: 'ai' });
  await mk({ kind: 'y' });
  assert.equal((await listTasks({ kind: 'x' })).length, 1);
  assert.equal((await listTasks({ live: true, limit: 1 })).length, 1);
  const s = await stats();
  assert.equal(s.total, 2);
  assert.equal(s.byStatus.queued, 2);
  assert.equal(s.byCreatedBy.ai, 1);
}));

test('queueCounts trả số việc theo trạng thái cho /api/health', withTestDb(async () => {
  await mk();
  const t = await mk({ maxAttempts: 1 });
  await claimNext();
  const claim = await claimNext();
  assert.equal(claim?.id, t.id);
  await finishTask(claim!, { ok: false, error: 'x' });
  const c = await queueCounts();
  assert.deepEqual(c, { queued: 0, running: 1, blocked: 0, dead: 1 });
}));

test('việc đã huỷ giữa chừng không sống lại, chỉ nhả khóa account khi handler kết thúc', withTestDb(async () => {
  const a = await mk({ accountId: 'x', maxAttempts: 3 });
  const claim = await claimNext();
  assert.equal((await cancelTask(a.id)).ok, true);
  const b = await mk({ accountId: 'x' });
  assert.equal(await claimNext(), null, 'handler cũ còn chạy thì tài khoản vẫn bận');
  assert.equal((await finishTask(claim!, { ok: false, error: 'muộn' }))?.status, 'cancelled');
  assert.equal((await claimNext())?.id, b.id);
  assert.equal((await finishTask(claim!, { ok: true }))?.status, 'cancelled');
  assert.equal(await isAccountLocked('x'), true);
  assert.equal((await getTask(a.id))?.status, 'cancelled');
}));

test('bài A+B chặn bài B, cho phép C, gia hạn và giải phóng cả hai khóa', withTestDb(async () => {
  const { registerTaskAccounts } = await import('../dist/backend/modules/social/queue/task-queue.js');
  const { renewLease } = await import('../dist/backend/modules/social/queue/account-locks.js');
  registerTaskAccounts('multi', () => ['A', 'B', 'A']);
  const ab = await enqueue({ kind: 'multi', what: 'A+B', accountId: 'A' });
  const b = await mk({ accountId: 'B' });
  const c = await mk({ accountId: 'C' });
  const claim = await claimNext();
  assert.equal(claim?.id, ab.id);
  assert.deepEqual(claim!.accounts, ['A', 'B']);
  assert.equal((await claimNext())?.id, c.id);
  assert.equal(await claimNext(), null);
  await query("UPDATE cc_account_locks SET locked_until=now_plus(5000)");
  await query("UPDATE cc_tasks SET locked_until=now_plus(5000)");
  await renewLease(claim!.owner);
  assert.equal((await query("SELECT * FROM cc_account_locks WHERE locked_until > now_plus(60000)")).rows.length, 2);
  assert.equal((await query("SELECT * FROM cc_tasks WHERE locked_until > now_plus(60000)")).rows.length, 1);
  await finishTask(claim!, { ok: true });
  assert.equal(await isAccountLocked('A'), false);
  assert.equal((await claimNext())?.id, b.id);
}));

test('kết quả muộn không ghi đè lượt chạy mới của cùng việc', withTestDb(async () => {
  const task = await mk({ accountId: 'x' });
  const first = await claimNext();
  await query("UPDATE cc_tasks SET locked_until=now_plus(-1000)");
  await recoverStale();
  const next = await claimNext();
  assert.equal(next?.id, task.id);
  await finishTask(first!, { ok: true });
  assert.equal((await getTask(task.id))?.status, 'running');
  assert.equal(await isAccountLocked('x'), true);
}));

test('huỷ việc đang chạy thì báo rõ lượt này vẫn chạy nốt; việc đang chờ thì không', withTestDb(async () => {
  const a = await mk();
  const b = await mk();
  await claimNext();
  assert.match(String((await cancelTask(a.id)).warning), /vẫn chạy nốt/);
  assert.equal((await cancelTask(b.id)).warning, undefined);
}));

test('khởi động lại: việc đã hết lượt không được nhặt lại, chuyển lỗi để kiểm tra tay', withTestDb(async () => {
  const once = await mk({ maxAttempts: 1 });
  await claimNext();
  assert.equal(await recoverStale({ all: true }), 0);
  assert.equal(await claimNext(), null);
  const t = await getTask(once.id);
  assert.equal(t?.status, 'failed');
  assert.match(t?.error ?? '', /kiểm tra/);
}));
