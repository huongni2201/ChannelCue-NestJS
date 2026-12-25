import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mock, test } from 'node:test';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-backoff-'));
process.env.REVID_DATA_DIR = dir;
const { withTestDb } = await import('./helpers/db.mts');
const { query } = await import('../dist/backend/infrastructure/db.js');
const store = await import('../dist/backend/infrastructure/store.js');
const { dashboardHealth } = await import('../dist/backend/modules/social/app.js');

const settle = () => new Promise((done) => setImmediate(done));

test('lưu state lỗi liên tiếp: khoảng chờ tăng dần tới 30 giây, health báo lỗi; hết lỗi thì lưu lại được', withTestDb(async () => {
  await store.initializeStore();
  await store.saveDbNow();
  await query("CREATE TRIGGER disk_full BEFORE INSERT ON cc_state BEGIN SELECT RAISE(FAIL, 'đĩa đầy'); END");
  mock.timers.enable({ apis: ['setTimeout'] });
  let attempts = 0;
  mock.method(console, 'error', () => { attempts++; });
  const pass = async (ms: number) => { mock.timers.tick(ms); for (let i = 0; i < 20; i++) await settle(); };
  try {
    store.loadDb().settings.maxLogs = 321;
    store.saveDb('settings');
    await pass(120);
    assert.equal(attempts, 1);
    for (let i = 0; i < 100; i++) await pass(120);   // 12 giây: trước đây là 100 lần thử
    assert.ok(attempts <= 7, `đã thử ${attempts} lần`);
    for (let i = 0; i < 5; i++) await pass(30_000);
    const before = attempts;
    await pass(29_000);
    await pass(1_000);
    assert.equal(attempts, before + 1, 'khoảng chờ dừng ở 30 giây');

    const bad = await dashboardHealth({});
    assert.deepEqual([bad.ok, bad.apps.storage?.ok], [false, false]);

    await query('DROP TRIGGER disk_full');
    await pass(30_000);
    const { rows } = await query("SELECT payload FROM cc_state WHERE section='settings' AND slot=-1");
    assert.equal(JSON.parse(rows[0].payload).value.maxLogs, 321);
    const good = await dashboardHealth({});
    assert.deepEqual([good.ok, good.apps.storage], [true, undefined]);
  } finally {
    mock.restoreAll();
    mock.timers.reset();
    await query('DROP TRIGGER IF EXISTS disk_full');
    await store.flushDb();
  }
}));

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
