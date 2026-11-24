import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { initDb, query, tx } from '../dist/src/core/db.js';
import { runMigrations } from '../dist/src/core/migrate.js';
import { openStore, closeStore } from '../dist/src/core/postgres.js';
import { withTestDb } from './helpers/db.mts';

test('initDb không có URL thì báo lỗi rõ', async () => {
  await assert.rejects(initDb({ url: '' }), /Thiếu DATABASE_URL/);
});

test('runMigrations áp dụng 001 đúng một lần', withTestDb(async () => {
  const first = await runMigrations();
  assert.deepEqual(first, readdirSync(path.resolve(import.meta.dirname, '../migrations')).filter((f) => f.endsWith('.sql')).sort());
  assert.deepEqual(await runMigrations(), []);
  const { rows } = await query('SELECT version FROM schema_migrations');
  assert.equal(rows.length, readdirSync(path.resolve(import.meta.dirname, '../migrations')).filter((f) => f.endsWith('.sql')).length);
}, { migrate: false }));

test('hai runMigrations song song không lỗi và không áp dụng lặp', withTestDb(async () => {
  const [a, b] = await Promise.all([runMigrations(), runMigrations()]);
  assert.equal(a.length + b.length, readdirSync(path.resolve(import.meta.dirname, '../migrations')).filter((f) => f.endsWith('.sql')).length);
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
  const dir = mkdtempSync(path.join(tmpdir(), 'cc-'));
  const state = await openStore(dir, { accounts: [], jobs: [] });
  assert.deepEqual(state.accounts, []);
  const { rows } = await query('SELECT count(*)::int AS n FROM cc_state');
  assert.ok(rows[0].n > 0);
  await closeStore();
  assert.equal((await query('SELECT 1 AS x')).rows[0].x, 1);
}));
