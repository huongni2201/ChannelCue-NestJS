import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb, voiSchema } from './helpers/db.mts';

// Dữ liệu nào được đi vào prompt trả lời khách (audit AI prompt, PROMPT-001).
const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { KnowledgeBase } = await import('../dist/backend/modules/chat-hub/domain/knowledge-base.mjs');
const { Erp } = await import('../dist/backend/modules/chat-hub/domain/erp.mjs');

const withDb = (fn: (db: Awaited<ReturnType<typeof openDatabase>>) => Promise<void>) =>
  withTestDb(async (schema) => {
    await voiSchema(schema, async () => {
      const db = await openDatabase();
      try { await fn(db); } finally { await db.close(); }
    });
  });

const doc = (id: string, folder: string, body: string) => ({
  db: 'revidapi-vanhanh', kho: 'taiLieu', id, v: { id, thuMuc: folder, ten: id, noiDung: body, sua: 1 },
});

test('kho tri thức của bot chỉ nhận tài liệu "Trả lời khách" và Google Drive', withDb(async (db) => {
  const knowledgeBase = new KnowledgeBase(db);
  const erp = new Erp(db, { knowledgeBase });
  await erp.writeMany([
    doc('cong-no', 'Kế toán', 'khoản nợ phải thu 45 triệu'),
    doc('doi-thu', 'Thị trường', 'đối thủ bán 150 nghìn'),
    doc('quy-trinh', 'Quy trình', 'quy trình nội bộ kho'),
    doc('ship', 'Trả lời khách', 'phí giao hàng 30 nghìn'),
    doc('drive-1', 'Drive/Gốc', 'bảo hành sáu tháng'),
  ], 'ai:ai-ke-toan');
  assert.deepEqual((await knowledgeBase.list()).map((d) => d.name).sort(), ['noi-bo-drive-1.md', 'noi-bo-ship.md']);
  await erp.writeMany([doc('ship', 'Báo cáo', 'phí giao hàng 30 nghìn')]);
  assert.deepEqual((await knowledgeBase.list()).map((d) => d.name), ['noi-bo-drive-1.md']);
}));

test('gỡ tài liệu nội bộ đã lỡ nạp, giữ tài liệu chủ tự tải lên', withDb(async (db) => {
  const knowledgeBase = new KnowledgeBase(db);
  const erp = new Erp(db);
  await erp.writeMany([doc('cong-no', 'Kế toán', 'x'), doc('ship', 'Trả lời khách', 'y')]);
  for (const name of ['noi-bo-cong-no.md', 'noi-bo-ship.md', 'noi-bo-da-xoa.md', 'chinh-sach.txt']) await knowledgeBase.save(name, 'nội dung');
  const app = new Erp(db, { knowledgeBase });
  assert.equal(await app.pruneKnowledge(), 2);
  assert.deepEqual((await knowledgeBase.list()).map((d) => d.name).sort(), ['chinh-sach.txt', 'noi-bo-ship.md']);
  assert.equal(await app.pruneKnowledge(), 0);
}));
