import assert from 'node:assert/strict';
import { test } from 'node:test';
import { query } from '../dist/src/core/db.js';
import { withTestDb } from './helpers/db.mts';

test('bốn bảng analytics tồn tại và khoá chính chống trùng', withTestDb(async () => {
  const { rows } = await query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_name LIKE 'an\\_%'`);
  assert.deepEqual(rows.map((r) => r.table_name).sort(), ['an_breakdown', 'an_daily', 'an_import', 'an_post_snapshot']);

  const ins = () => query(`INSERT INTO an_daily(platform, account, day, metric, value) VALUES('tiktok','acc1','2026-11-07','views',200)`);
  await ins();
  await assert.rejects(ins(), (e: { code?: string }) => e.code === '23505');
}));
