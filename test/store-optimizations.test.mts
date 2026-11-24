import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

process.env.REVID_DATA_DIR = path.join(os.tmpdir(), `cc-store-test-${process.pid}`);
const { query } = await import('../dist/src/core/db.js');
const { closeStore } = await import('../dist/src/core/postgres.js');
const store = await import('../dist/src/core/store.js');
const { splitLines, foldVi, fieldPicker } = await import('../dist/src/core/util.js');

test('util: splitLines / foldVi / fieldPicker giữ nguyên hành vi cũ của các bản sao', () => {
  assert.deepEqual(splitLines(' a \n\n b'), ['a', 'b']);
  assert.deepEqual(splitLines([' x ', '', 3]), ['x', '3']);
  assert.deepEqual(splitLines(undefined), []);
  assert.equal(foldVi('Đà Nẵng GIÁ sỉ'), 'da nang gia si');
  assert.equal(foldVi(undefined), '');
  const pick = fieldPicker({ a: 0, b: undefined }, { b: 'cũ', c: null });
  assert.equal(pick('a', 9), 0);
  assert.equal(pick('b', 9), 'cũ');
  assert.equal(pick('c', 9), null);
  assert.equal(pick('d', 9), 9);
});

test('store: log cắt theo lô, tailLogs không vượt maxLogs; persist xoá dòng thừa bằng một câu', withTestDb(async () => {
  await store.initializeStore();
  try {
    const d = store.getDb();
    d.settings.maxLogs = 50;
    for (let i = 0; i < 120; i++) store.log('info', `log ${i}`);
    assert.ok(d.logs.length <= 50 + 100, 'mảng log chỉ vượt maxLogs tối đa một lô');
    assert.equal(store.tailLogs(500).length, 50);
    assert.equal(store.tailLogs(500)[0].message, 'log 119');
    for (let i = 120; i < 200; i++) store.log('info', `log ${i}`);
    assert.ok(d.logs.length <= 150);
    assert.equal(d.logs.at(-1).message, 'log 199');

    d.jobs = Array.from({ length: 30 }, (_, i) => ({ id: `j${i}` }));
    await store.saveDbNow();
    d.jobs.length = 5;
    await store.saveDbNow();
    const { rows } = await query("SELECT count(*)::int AS n FROM cc_state WHERE section = 'jobs'");
    assert.equal(rows[0].n, 6); // 5 phần tử + dòng tiêu đề slot -1
    const { rows: last } = await query("SELECT max(slot)::int AS m FROM cc_state WHERE section = 'jobs'");
    assert.equal(last[0].m, 4);
  } finally {
    await closeStore();
  }
}));
