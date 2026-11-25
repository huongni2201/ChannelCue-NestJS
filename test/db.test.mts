import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { initDb, query, tx } from '../dist/backend/infrastructure/db.js';
import { runMigrations } from '../dist/backend/infrastructure/migrate.js';
import { openStore, closeStore } from '../dist/backend/infrastructure/state-store.js';
import { withTestDb } from './helpers/db.mts';

test('initDb không có đường dẫn file thì báo lỗi rõ', async () => {
  await assert.rejects(initDb({ file: '' }), /Thiếu đường dẫn file SQLite/);
});

test('khóa độc quyền: kết nối thứ hai vào cùng file bị từ chối', withTestDb(async (file) => {
  const second = new DatabaseSync(file);
  try {
    second.exec('PRAGMA busy_timeout = 0');
    assert.throws(() => second.exec('SELECT count(*) FROM sqlite_master'), /locked|busy/i);
  } finally { second.close(); }
}));

test('runMigrations áp dụng 001 đúng một lần', withTestDb(async () => {
  const first = await runMigrations();
  assert.deepEqual(first, readdirSync(path.resolve(import.meta.dirname, '../backend/migrations')).filter((f) => f.endsWith('.sql')).sort());
  assert.deepEqual(await runMigrations(), []);
  const { rows } = await query('SELECT version FROM schema_migrations');
  assert.equal(rows.length, readdirSync(path.resolve(import.meta.dirname, '../backend/migrations')).filter((f) => f.endsWith('.sql')).length);
}, { migrate: false }));

test('hai runMigrations song song không lỗi và không áp dụng lặp', withTestDb(async () => {
  const [a, b] = await Promise.all([runMigrations(), runMigrations()]);
  assert.equal(a.length + b.length, readdirSync(path.resolve(import.meta.dirname, '../backend/migrations')).filter((f) => f.endsWith('.sql')).length);
}, { migrate: false }));

test('tx hoàn tác khi lỗi', withTestDb(async () => {
  await assert.rejects(tx(async (c) => {
    await c.query("INSERT INTO cc_account_locks(account_id, locked_until) VALUES ('a', now())");
    throw new Error('boom');
  }), /boom/);
  const { rows } = await query('SELECT 1 FROM cc_account_locks');
  assert.equal(rows.length, 0);
}));

test('openStore dùng pool chung và closeStore không đóng pool', withTestDb(async () => {
  const state = await openStore({ accounts: [], jobs: [] });
  assert.deepEqual(state.accounts, []);
  const { rows } = await query('SELECT count(*)::int AS n FROM cc_state');
  assert.ok(rows[0].n > 0);
  await closeStore();
  assert.equal((await query('SELECT 1 AS x')).rows[0].x, 1);
}));
