import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb, withSchema } from './helpers/db.mts';

const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { openTickets } = await import('../dist/backend/modules/chat-hub/domain/tickets.mjs');
const { openReminded } = await import('../dist/backend/modules/chat-hub/domain/reminded.mjs');

const withDatabase = (fn: (db: Awaited<ReturnType<typeof openDatabase>>) => Promise<void>) =>
  withTestDb(async (schema) => {
    await withSchema(schema, async () => {
      const db = await openDatabase();
      try { await fn(db); } finally { await db.close(); }
    });
  });

test('moi hai lần cùng khoa trong 10 phút: cùng số, hỏi được nối', withDatabase(async (db) => {
  const tickets = openTickets(db);
  const a = await tickets.create('zalo:1', 'giá bao nhiêu', 'An');
  const b = await tickets.create('zalo:1', 'có ship không', 'An');
  assert.equal(a.ticketNo, '1001');
  assert.equal(b.ticketNo, a.ticketNo);
  assert.equal((await tickets.get(a.ticketNo))?.question, 'giá bao nhiêu\ncó ship không');
}));

test('khoa khác: số tăng dần; sau dong thì vé mới', withDatabase(async (db) => {
  const tickets = openTickets(db);
  const a = await tickets.create('zalo:1', 'a', 'A');
  const b = await tickets.create('zalo:2', 'b', 'B');
  assert.equal(b.ticketNo, String(Number(a.ticketNo) + 1));
  await tickets.close(a.ticketNo);
  assert.equal((await tickets.get(a.ticketNo))?.resolved, true);
  const c = await tickets.create('zalo:1', 'c', 'A');
  assert.notEqual(c.ticketNo, a.ticketNo);
}));

test('số vé không trùng sau khi khởi động lại (tạo lại openTickets)', withDatabase(async (db) => {
  const a = await openTickets(db).create('k:1', 'x', '');
  const b = await openTickets(db).create('k:2', 'y', '');
  assert.equal(Number(b.ticketNo), Number(a.ticketNo) + 1);
}));

test('vé quá 3 ngày bị dọn khi mở vé mới; lay số lạ trả null', withDatabase(async (db) => {
  const tickets = openTickets(db);
  const oldTicket = await tickets.create('k:1', 'cũ', '');
  await db.exec('UPDATE tickets SET created_at = $1', [Date.now() - 4 * 86400e3]);
  await tickets.create('k:2', 'mới', '');
  assert.equal(await tickets.get(oldTicket.ticketNo), null);
  assert.equal(await tickets.get('abc'), null);
}));

test('chỉ giữ 200 vé mới nhất', withDatabase(async (db) => {
  const tickets = openTickets(db);
  for (let i = 0; i < 205; i += 1) await tickets.create(`k:${i}`, 'x', '');
  assert.equal((await db.get('SELECT count(*)::int AS n FROM tickets')).n, 200);
}));

test('da-nhac: them rồi tatCa; trùng không lỗi; giữ 2000', withDatabase(async (db) => {
  const dn = openReminded(db);
  await dn.add('text', 'v1' + '2026-11-25');
  await dn.add('text', 'v1' + '2026-11-25');
  await dn.add('nv', 'v2');
  assert.deepEqual(await dn.all('text'), ['v12026-11-25']);
  for (let i = 0; i < 2005; i += 1) await dn.add('nv', `k${i}`);
  assert.equal((await dn.all('nv')).length, 2000);
}));
