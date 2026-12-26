import assert from 'node:assert/strict';
import { test } from 'node:test';
import { query } from '../dist/backend/infrastructure/db.js';
import { runMigrations } from '../dist/backend/infrastructure/migrate.js';
import { withTestDb } from './helpers/db.mts';

test('mở database của bản 1.x (cột tiếng Việt) bị từ chối, dữ liệu không đổi', withTestDb(async () => {
  await query("CREATE TABLE schema_migrations(version integer PRIMARY KEY, name text); INSERT INTO schema_migrations VALUES(1,'001-init.sql')");
  await query("CREATE TABLE erp(db text, kho text, id text, v text, seq integer, nguon text); INSERT INTO erp VALUES('d','donHang','1','{}',1,null)");
  await assert.rejects(runMigrations(), /bản ChannelCue cũ/);
  assert.equal((await query('SELECT kho FROM erp')).rows[0].kho, 'donHang');
  assert.equal((await query('SELECT count(*) AS n FROM schema_migrations')).rows[0].n, 1);
}, { migrate: false }));
