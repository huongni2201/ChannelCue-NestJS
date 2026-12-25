import assert from 'node:assert/strict';
import { test } from 'node:test';
import { query } from '../dist/backend/infrastructure/db.js';
import { runMigrations } from '../dist/backend/infrastructure/migrate.js';
import { withTestDb } from './helpers/db.mts';

const TABLES = ['documents', 'document_chunks', 'conversations', 'messages', 'customer_memory', 'learned_answers', 'erp', 'erp_counters', 'journal', 'tickets', 'reminded'];

test('máy mới: tạo đủ 11 bảng và chạy lại không lỗi', withTestDb(async () => {
  for (const t of TABLES) assert.ok((await query("SELECT 1 AS r FROM sqlite_master WHERE name = $1", [t])).rows[0]?.r, `thiếu bảng ${t}`);
  assert.deepEqual(await runMigrations(), []);
}));
