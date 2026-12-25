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

const answer = async (erp: InstanceType<typeof Erp>, question: string) => (await erp.findProducts(question))!.text;

test('GS-03: Sheet không có cột tồn thì tồn là chưa biết, không báo HẾT HÀNG', withErp(async (erp) => {
  await erp.importCsv('Mã,Tên,Giá\nA1,Áo thun,100000\n', 'sanPham', 'sheet#0');
  assert.equal((await products(erp))[0].ton, null);
  const text = await answer(erp, 'áo thun giá bao nhiêu');
  assert.match(text, /100\.000đ/);
  assert.doesNotMatch(text, /HẾT HÀNG|còn \d/);
}));

test('GS-03: tồn 0 ghi trên Sheet vẫn là HẾT HÀNG; ô tồn trống ở hàng mới là chưa biết, hàng cũ giữ số', withErp(async (erp) => {
  await erp.importCsv('Mã,Tên,Giá,Tồn\nA1,Áo thun,100000,0\nA2,Quần jean,200000,\nA3,Mũ len,50000,4\n', 'sanPham', 'sheet#0');
  assert.deepEqual((await products(erp)).map((s) => s.ton), [0, null, 4]);
  assert.match(await answer(erp, 'áo thun'), /HẾT HÀNG/);
  await erp.importCsv('Mã,Tên,Giá,Tồn\nA1,Áo thun,100000,0\nA2,Quần jean,200000,-\nA3,Mũ len,50000,\n', 'sanPham', 'sheet#0');
  assert.deepEqual((await products(erp)).map((s) => s.ton), [0, null, 4]);
}));

test('GS-03: số 0 do bản cũ tự điền được sửa lại, số 0 có phiếu kho thì giữ', withErp(async (erp) => {
  const row = (id: string, ma: string, ten: string) => ({ db: 'revidapi-erp', kho: 'sanPham', id, v: { id, ma, ten, giaBan: 100000, ton: 0, nguonSheet: 'sheet#0' } });
  await erp.writeMany([row('s1', 'A1', 'Áo thun'), row('s2', 'A2', 'Quần jean'),
    { db: 'revidapi-erp', kho: 'phieuKho', id: 'pk1', v: { id: 'pk1', spId: 's2', sl: -1, tonSau: 0 } }], 'google-sheet');
  await erp.importCsv('Mã,Tên,Giá\nA1,Áo thun,100000\nA2,Quần jean,100000\n', 'sanPham', 'sheet#0');
  assert.deepEqual((await products(erp)).map((s) => s.ton), [null, 0]);
}));
