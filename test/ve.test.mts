import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb, voiSchema } from './helpers/db.mts';

const { openDatabase } = await import('../apps/kenh-chat/dist/postgres.mjs');
const { openTickets } = await import('../apps/kenh-chat/dist/domain/tickets.mjs');
const { openReminded } = await import('../apps/kenh-chat/dist/domain/reminded.mjs');

const voiDb = (fn: (db: Awaited<ReturnType<typeof openDatabase>>) => Promise<void>) =>
  withTestDb(async (schema) => {
    await voiSchema(schema, async () => {
      const db = await openDatabase();
      try { await fn(db); } finally { await db.close(); }
    });
  });

test('moi hai lần cùng khoa trong 10 phút: cùng số, hỏi được nối', voiDb(async (db) => {
  const ve = openTickets(db);
  const a = await ve.moi('zalo:1', 'giá bao nhiêu', 'An');
  const b = await ve.moi('zalo:1', 'có ship không', 'An');
  assert.equal(a.so, '1001');
  assert.equal(b.so, a.so);
  assert.equal((await ve.lay(a.so))?.hoi, 'giá bao nhiêu\ncó ship không');
}));

test('khoa khác: số tăng dần; sau dong thì vé mới', voiDb(async (db) => {
  const ve = openTickets(db);
  const a = await ve.moi('zalo:1', 'a', 'A');
  const b = await ve.moi('zalo:2', 'b', 'B');
  assert.equal(b.so, String(Number(a.so) + 1));
  await ve.dong(a.so);
  assert.equal((await ve.lay(a.so))?.xong, true);
  const c = await ve.moi('zalo:1', 'c', 'A');
  assert.notEqual(c.so, a.so);
}));

test('số vé không trùng sau khi khởi động lại (tạo lại openTickets)', voiDb(async (db) => {
  const a = await openTickets(db).moi('k:1', 'x', '');
  const b = await openTickets(db).moi('k:2', 'y', '');
  assert.equal(Number(b.so), Number(a.so) + 1);
}));

test('vé quá 3 ngày bị dọn khi mở vé mới; lay số lạ trả null', voiDb(async (db) => {
  const ve = openTickets(db);
  const cu = await ve.moi('k:1', 'cũ', '');
  await db.exec('UPDATE ve SET luc = $1', [Date.now() - 4 * 86400e3]);
  await ve.moi('k:2', 'mới', '');
  assert.equal(await ve.lay(cu.so), null);
  assert.equal(await ve.lay('abc'), null);
}));

test('chỉ giữ 200 vé mới nhất', voiDb(async (db) => {
  const ve = openTickets(db);
  for (let i = 0; i < 205; i += 1) await ve.moi(`k:${i}`, 'x', '');
  assert.equal((await db.get('SELECT count(*)::int AS n FROM ve')).n, 200);
}));

test('da-nhac: them rồi tatCa; trùng không lỗi; giữ 2000', voiDb(async (db) => {
  const dn = openReminded(db);
  await dn.them('chu', 'v1' + '2026-11-25');
  await dn.them('chu', 'v1' + '2026-11-25');
  await dn.them('nv', 'v2');
  assert.deepEqual(await dn.tatCa('chu'), ['v12026-11-25']);
  for (let i = 0; i < 2005; i += 1) await dn.them('nv', `k${i}`);
  assert.equal((await dn.tatCa('nv')).length, 2000);
}));
