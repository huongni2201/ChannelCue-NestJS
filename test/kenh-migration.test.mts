import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { query, tx } from '../dist/src/db.js';
import { runMigrations } from '../dist/src/migrate.js';
import { withTestDb } from './helpers/db.mts';

const sql = (name: string) => readFileSync(path.resolve(import.meta.dirname, '../migrations', name), 'utf8');
const TABLES = ['tai_lieu', 'doan', 'cuoc', 'tin', 'nho_khach', 'hoc', 'erp', 'erp_dem', 'nhat_ky', 've', 'da_nhac'];

test('máy mới: tạo đủ 11 bảng và chạy lại không lỗi', withTestDb(async () => {
  for (const t of TABLES) assert.ok((await query('SELECT to_regclass($1) AS r', [t])).rows[0].r, `thiếu bảng ${t}`);
  assert.deepEqual(await runMigrations(), []);
}));

test('chuyển dữ liệu từ schema kenh_chat cũ sang schema hiện hành', withTestDb(async (t) => {
  // Toàn bộ trong một giao dịch giữ khóa migration: test song song không thấy schema kenh_chat tạm.
  const ran = await tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(13478, 1)');
    if ((await c.query("SELECT to_regnamespace('kenh_chat') AS n")).rows[0].n) return false;
    await c.query('CREATE SCHEMA kenh_chat');
    await c.query(`CREATE TABLE kenh_chat.cuoc (khoa text PRIMARY KEY, kenh text NOT NULL, ma text NOT NULL, ten text, loai text,
      tiep_quan_den bigint NOT NULL DEFAULT 0, chua_doc integer NOT NULL DEFAULT 0, tin_cuoi text, luc bigint NOT NULL,
      ghi_nho text NOT NULL DEFAULT '{}', giao text, the text NOT NULL DEFAULT '[]', xong integer NOT NULL DEFAULT 0)`);
    await c.query("INSERT INTO kenh_chat.cuoc(khoa, kenh, ma, luc) VALUES ('zalo:1', 'zalo', '1', 5)");
    await c.query("CREATE TABLE kenh_chat.migrations (version integer PRIMARY KEY, source text NOT NULL)");
    await c.query(sql('001-hang-doi.sql'));
    await c.query(sql('002-kenh-chat.sql'));
    const rows = (await c.query('SELECT khoa, luc FROM cuoc')).rows;
    assert.deepEqual(rows, [{ khoa: 'zalo:1', luc: '5' }]);
    assert.equal((await c.query("SELECT to_regnamespace('kenh_chat') AS n")).rows[0].n, null);
    assert.equal((await c.query("SELECT to_regclass('migrations') AS r")).rows[0].r, null);
    return true;
  });
  if (!ran) t.skip('schema kenh_chat đã tồn tại trong DB test, không đụng vào');
}, { migrate: false }));
