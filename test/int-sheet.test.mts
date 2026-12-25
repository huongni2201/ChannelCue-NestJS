// Nhập Google Sheet: giá, tồn, độ mới của dữ liệu (GS-02…GS-10, UX-02). Mạng luôn giả.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const { Erp } = await import('../dist/backend/modules/chat-hub/domain/erp.mjs');
const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');

type Db = Awaited<ReturnType<typeof openDatabase>>;
const withErp = (fn: (erp: InstanceType<typeof Erp>, db: Db) => Promise<void>) => withTestDb(async () => {
  const db = await openDatabase();
  try { await fn(new Erp(db, { log: () => {} }), db); } finally { await db.close(); }
});
const products = async (erp: InstanceType<typeof Erp>) => (await erp.readAll('revidapi-erp', 'sanPham')).sort((a, b) => a.ma.localeCompare(b.ma));

test('GS-02: không nhận ra cột giá thì dừng, nói tiêu đề đang thấy, kho không đổi', withErp(async (erp) => {
  await erp.importCsv('Mã,Tên,Giá bán\nA1,Áo,250000\n', 'sanPham', 'sheet#0');
  const before = await products(erp);
  await assert.rejects(erp.importCsv('Mã,Tên,Bảng giá mới\nA1,Áo,300000\nA2,Quần,100000\n', 'sanPham', 'sheet#0'), /cột giá.*Mã, Tên, Bảng giá mới/s);
  assert.deepEqual(await products(erp), before);
}));

test('GS-02: nhận "Giá bán (VNĐ)" và "Đơn giá"; có cả "Giá bán" thì "Giá bán" thắng', withErp(async (erp) => {
  await erp.importCsv('Mã,Tên,Giá bán (VNĐ)\nA1,Áo,300000\n', 'sanPham');
  await erp.importCsv('Mã,Tên,Đơn giá\nA2,Quần,100000\n', 'sanPham');
  await erp.importCsv('Mã,Tên,Đơn giá,Giá bán\nA3,Mũ,1000,90000\n', 'sanPham');
  assert.deepEqual((await products(erp)).map((s) => s.giaBan), [300000, 100000, 90000]);
}));
