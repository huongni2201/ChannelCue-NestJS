import assert from 'node:assert/strict';
import { test } from 'node:test';
import { query } from '../dist/backend/infrastructure/db.js';
import { lockAccount, unlockAccount, isAccountLocked, accountLockSnapshot, withAccountLock } from '../dist/backend/modules/social/queue/account-locks.js';
import { withTestDb } from './helpers/db.mts';

test('lockAccount lần hai cùng account bị từ chối', withTestDb(async () => {
  assert.equal((await lockAccount('a1', { what: 'đăng bài' })).ok, true);
  const second = await lockAccount('a1', { what: 'khác' });
  assert.equal(second.ok, false);
  assert.match(second.ok ? '' : second.reason, /kênh đang bận: đăng bài/);
  assert.equal(await isAccountLocked('a1'), true);
  assert.equal((await accountLockSnapshot()).length, 1);
}));

test('unlockAccount mở khóa rồi lock lại được', withTestDb(async () => {
  const lock = await lockAccount('a1');
  assert.ok(lock.ok);
  assert.equal(await unlockAccount(lock.owner), true);
  assert.equal(await unlockAccount(lock.owner), false);
  assert.equal((await lockAccount('a1')).ok, true);
}));

test('khóa quá hạn được thu hồi', withTestDb(async () => {
  await lockAccount('a1');
  await query("UPDATE cc_account_locks SET locked_until = now_plus(-1000)");
  assert.equal(await isAccountLocked('a1'), false);
  assert.equal((await lockAccount('a1')).ok, true);
}));

test('hai lockAccount song song chỉ một ok', withTestDb(async () => {
  const r = await Promise.all([lockAccount('a1'), lockAccount('a1')]);
  assert.equal(r.filter((x) => x.ok).length, 1);
}));

test('accountId rỗng bị từ chối, không ghi DB', withTestDb(async () => {
  const r = await lockAccount('');
  assert.equal(r.ok, false);
  assert.equal((await accountLockSnapshot()).length, 0);
}));

test('withAccountLock mở khóa khi fn ném lỗi', withTestDb(async () => {
  await assert.rejects(withAccountLock('a1', 'x', async () => { throw new Error('boom'); }), /boom/);
  assert.equal(await isAccountLocked('a1'), false);
  const busy = await lockAccount('a1');
  assert.equal(busy.ok, true);
  const skipped = await withAccountLock('a1', 'y', async () => 1);
  assert.deepEqual({ ok: skipped.ok, skipped: !skipped.ok && skipped.skipped }, { ok: false, skipped: true });
}));

test('khóa cũ không thể mở khóa mới của cùng tài khoản', withTestDb(async () => {
  const old = await lockAccount('x');
  assert.ok(old.ok);
  await query("UPDATE cc_account_locks SET locked_until=now_plus(-1)");
  const next = await lockAccount('x');
  assert.ok(next.ok);
  assert.equal(await unlockAccount(old.owner), false);
  assert.equal(await isAccountLocked('x'), true);
}));
