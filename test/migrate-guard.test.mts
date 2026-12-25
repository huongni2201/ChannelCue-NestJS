import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';
import { query } from '../dist/backend/infrastructure/db.js';
import { runMigrations } from '../dist/backend/infrastructure/migrate.js';

const migrations = (...names: string[]) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-migrations-'));
  for (const name of names) fs.writeFileSync(path.join(dir, name), `CREATE TABLE t_${Number.parseInt(name, 10)}(x)`);
  return dir;
};

test('database của bản mới hơn: từ chối mở, dữ liệu không đổi', withTestDb(async () => {
  await query("INSERT INTO schema_migrations(version, name) VALUES(999, '999-tuong-lai.sql')");
  const before = (await query('SELECT sql FROM sqlite_master ORDER BY name')).rows;
  await assert.rejects(runMigrations(), /mới hơn/);
  assert.deepEqual((await query('SELECT sql FROM sqlite_master ORDER BY name')).rows, before);
}));

test('có migration mới trên database đã có dữ liệu: giữ một bản chụp trước khi chạy', withTestDb(async (file) => {
  const dir = migrations('001-a.sql');
  const snapshot = file + '.before-migration-v1';
  try {
    await runMigrations(dir);
    assert.equal(fs.existsSync(snapshot), false, 'database trống không cần chụp');
    fs.writeFileSync(path.join(dir, '002-b.sql'), 'CREATE TABLE t_2(x)');
    assert.deepEqual(await runMigrations(dir), ['002-b.sql']);
    const copy = new DatabaseSync(snapshot, { readOnly: true });
    assert.equal(copy.prepare('SELECT max(version) AS v FROM schema_migrations').get()?.v, 1);
    copy.close();
    assert.deepEqual(await runMigrations(dir), []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}, { migrate: false }));
