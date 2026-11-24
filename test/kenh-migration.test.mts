import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { query, tx } from '../dist/src/core/db.js';
import { runMigrations } from '../dist/src/core/migrate.js';
import { withTestDb } from './helpers/db.mts';

const sql = (name: string) => readFileSync(path.resolve(import.meta.dirname, '../migrations', name), 'utf8');
const TABLES = ['documents', 'document_chunks', 'conversations', 'messages', 'customer_memory', 'learned_answers', 'erp', 'erp_dem', 'journal', 'tickets', 'reminded'];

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

test('migration 003 đổi tên bảng và cột nhưng giữ nguyên dữ liệu hàng', withTestDb(async () => {
  // Máy cũ đã có dữ liệu ở bảng tên tiếng Việt: đưa DB về trạng thái sau 002, thêm hàng, rồi chạy 003.
  await query('DROP TABLE IF EXISTS reminded, journal, tickets, learned_answers, customer_memory, messages, conversations, document_chunks, documents CASCADE');
  await query('DROP SEQUENCE IF EXISTS ticket_no_seq');
  await query('DELETE FROM schema_migrations WHERE version = 3');
  await tx(async (c) => { await c.query(sql('002-kenh-chat.sql')); });
  await query("INSERT INTO cuoc(khoa, kenh, ma, ten, luc, giao) VALUES ('zalo:1', 'zalo', '1', 'An', 5, 'nv1')");
  await query("INSERT INTO tin(khoa, vai, chu, luc) VALUES ('zalo:1', 'khach', 'chào', 6)");
  await query("INSERT INTO ve(so, khoa, hoi, luc) VALUES (nextval('ve_so_seq'), 'zalo:1', 'hỏi', 7)");
  assert.deepEqual(await runMigrations(), ['003-english-names.sql']);
  const conv = (await query('SELECT key, channel, name, assignee, updated_at FROM conversations')).rows;
  assert.deepEqual(conv, [{ key: 'zalo:1', channel: 'zalo', name: 'An', assignee: 'nv1', updated_at: '5' }]);
  assert.deepEqual((await query('SELECT conversation_key, role, text FROM messages')).rows, [{ conversation_key: 'zalo:1', role: 'khach', text: 'chào' }]);
  assert.deepEqual((await query('SELECT ticket_no, resolved FROM tickets')).rows, [{ ticket_no: '1001', resolved: false }]);
  assert.equal((await query("SELECT nextval('ticket_no_seq') AS n")).rows[0].n, '1002');
  for (const old of ['cuoc', 'tin', 'tai_lieu', 'doan', 'hoc', 've', 'nho_khach', 'nhat_ky', 'da_nhac']) assert.equal((await query('SELECT to_regclass($1) AS r', [old])).rows[0].r, null, `bảng cũ ${old} còn tồn tại`);
}));
