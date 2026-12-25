import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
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

test('nâng cấp từ 001 lập lịch cho dữ liệu cũ, giữ nguyên tài liệu và dấu xóa', withTestDb(async () => {
  await query(readFileSync(new URL('../backend/migrations/001-init.sql', import.meta.url), 'utf8'));
  await query("CREATE TABLE schema_migrations(version integer PRIMARY KEY, name text); INSERT INTO schema_migrations VALUES(1,'001-init.sql')");
  const values = [
    JSON.stringify({ folder: 'Lịch đăng bài', content: '{"status":"approved","timestamp":123}' }),
    JSON.stringify({ folder: 'Lịch đăng bài', content: '{"status":"pending","results":{"a":{"pending":true}}}' }),
    JSON.stringify({ folder: 'Lịch đăng bài', content: 'không hợp lệ' }),
    JSON.stringify({ folder: 'Khác', content: 'văn bản' }),
    null,
  ];
  for (const [i, v] of values.entries()) {
    await query("INSERT INTO erp(db,store,id,v,seq) VALUES ('revidapi-operations','documents',$1,$2,$3)", [String(i), v, i]);
  }
  await runMigrations();
  assert.deepEqual((await query('SELECT id, due FROM erp_calendar ORDER BY id')).rows.map(r => [r.id, r.due]), [['0', 123], ['1', 0]]);
  assert.deepEqual((await query('SELECT v FROM erp ORDER BY seq')).rows.map(r => r.v), values);
  assert.deepEqual(await runMigrations(), []);
}, { migrate: false }));

test('việc nền tạo trong tx, chạy sau COMMIT: tx của nó lỗi thì vẫn hoàn tác', withTestDb(async () => {
  const insert = "INSERT INTO cc_account_locks(account_id, locked_until) VALUES ($1, now())";
  let later!: Promise<unknown>;
  await tx(async () => {
    later = new Promise((done) => setImmediate(() => done(tx(async (c) => {
      await c.query(insert, ['platform']);
      throw new Error('boom');
    }).catch((e: Error) => e.message))));
  });
  assert.equal(await later, 'boom');
  assert.equal((await query('SELECT * FROM cc_account_locks')).rowCount, 0);
}));

test('việc nền tạo trong tx cũ không chen vào giao dịch đang mở sau đó', withTestDb(async () => {
  const insert = "INSERT INTO cc_account_locks(account_id, locked_until) VALUES ($1, now())";
  let wake!: () => void, background!: Promise<unknown>;
  const woken = new Promise<void>((done) => { wake = done; });
  await tx(async () => { background = woken.then(() => query(insert, ['platform'])); });
  await assert.rejects(tx(async () => {
    wake();
    await new Promise((done) => setImmediate(done));
    throw new Error('boom');
  }), /boom/);
  await background;
  assert.deepEqual((await query('SELECT account_id FROM cc_account_locks')).rows.map((r) => r.account_id), ['platform']);
}));
