// Số trong Sheet viết kiểu nào cũng phải đọc đúng; không đọc được thì giữ giá cũ (P1-011).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const { parseAmount } = await import('../dist/backend/modules/chat-hub/lib/text.mjs');
const { Erp } = await import('../dist/backend/modules/chat-hub/domain/erp.mjs');
const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');

test('đọc số: dấu ngăn nghìn kiểu Việt và Anh, đuôi k/tr/đ, số lẻ; chữ thì trả null', () => {
  const cases: [string, number | null][] = [['250,000', 250000], ['250.000', 250000], ['1,250,000', 1250000], ['1.250.000', 1250000], ['250k', 250000],
    ['250,000 đ', 250000], ['250000đ', 250000], ['1,2tr', 1200000], ['1.250.000 VNĐ', 1250000], ['1.250,50', 1250.5], ['1,250.50', 1250.5], ['12,5', 12.5],
    ['-3', -3], ['250.000 đồng', 250000], ['250k/cái', 250000], ['₫250,000', 250000], ['10 cái', 10], ['1,200', 1200], ['Liên hệ', null], ['1tr2', null], ['', null]];
  for (const [raw, expected] of cases) assert.equal(parseAmount(raw), expected, raw);
});

test('nhập Sheet: ô giá không đọc được giữ giá cũ và ghi nhật ký', withTestDb(async () => {
  const db = await openDatabase();
  const logged: string[] = [];
  const erp = new Erp(db, { log: (_kind: string, text: string) => { logged.push(text); } });
  await erp.importCsv('Mã,Tên,Giá bán,Tồn\nA1,Áo,"250,000","1,200"\n', 'products');
  await erp.importCsv('Mã,Tên,Giá bán,Tồn\nA1,Áo,Liên hệ,5\n', 'products');
  const [row] = await erp.readAll('revidapi-erp', 'products');
  assert.deepEqual([row.salePrice, row.stock], [250000, 5]);
  assert.match(logged.join('\n'), /Liên hệ/);
  await db.close();
}));

test('nhập Sheet không có mã: mã SP tự sinh không trùng hàng đang có hay mã ghi ở dòng sau', withTestDb(async () => {
  const db = await openDatabase();
  const erp = new Erp(db, { log: () => {} });
  const codes = async () => Object.fromEntries((await erp.readAll('revidapi-erp', 'products')).map((p: { name: string; code: string }) => [p.name, p.code]));
  await erp.importCsv('Tên,Giá bán\nÁo,1000\nQuần,2000\nMũ,3000\n', 'products', 's#1');
  const before = await codes();
  await erp.importCsv('Tên,Giá bán\nÁo,1000\nGiày,9000\nQuần,2000\nMũ,3000\n', 'products', 's#1');   // chèn vào giữa
  const after = await codes();
  assert.deepEqual({ ...after, ...before }, after);   // hàng cũ giữ mã
  assert.equal(new Set(Object.values(after)).size, 4);
  await erp.importCsv('Mã,Tên,Giá bán\n,Tất,500\nSP5,Khăn,700\n', 'products');
  const mixed = await codes();
  assert.equal(mixed['Khăn'], 'SP5');
  assert.equal(new Set(Object.values(mixed)).size, 6);
  await db.close();
}));
