// Quét thư mục Drive và nhập Sheet: không ghi lại vô ích, gỡ tệp đã xoá, giữ hai mã cùng tên.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const { ErpSync } = await import('../dist/backend/modules/chat-hub/domain/erp-sync.mjs');

const folder = mkdtempSync(path.join(os.tmpdir(), 'cc-drive-'));
after(() => rmSync(folder, { recursive: true, force: true }));

const store = () => {
  const rows = new Map<string, Record<string, unknown>>();
  return {
    rows,
    records: {
      readAll: async () => [...rows.values()],
      writeMany: async (changes: { id: string; v?: Record<string, unknown> }[]) => { for (const c of changes) { if (c.v) rows.set(c.id, c.v); else rows.delete(c.id); } },
    },
  };
};

test('mtime lẻ không bị ghi lại; tệp xoá thì tài liệu được gỡ', async () => {
  const { rows, records } = store();
  const sync = new ErpSync(records as never, () => {}, () => 'x');
  const file = path.join(folder, 'a.md');
  writeFileSync(file, 'noi dung');
  writeFileSync(path.join(folder, 'b.md'), 'other');
  utimesSync(file, 1700000000.0004, 1700000000.0004);
  assert.equal(await sync.scanFolder(folder), 2);
  assert.equal(await sync.scanFolder(folder), 0);
  rmSync(file);
  await sync.scanFolder(folder);
  assert.equal(rows.size, 1);
});

test('hai mã khác nhau cùng tên đều được nhập', async () => {
  const { rows, records } = store();
  const sync = new ErpSync(records as never, () => {}, () => `id${rows.size}-${Math.random()}`);
  await sync.importCsv('Mã,Tên,Giá\nA1,Áo thun,100000\nA2,Áo thun,120000\n', 'products');
  assert.equal(rows.size, 2);
});

test('nhập lại Sheet không đổi thì không ghi gì', async () => {
  const written: number[] = [];
  const { records } = store();
  const sync = new ErpSync({ ...records, writeMany: async (changes: { id: string; v?: Record<string, unknown> }[]) => { written.push(changes.length); await records.writeMany(changes); } } as never, () => {}, () => `id${Math.random()}`);
  const csv = 'Mã,Tên,Giá\nA1,Áo,100000\nA2,Quần,200000\n';
  await sync.importCsv(csv, 'products');
  await sync.importCsv(csv, 'products');
  await sync.importCsv(csv.replace('200000', '210000'), 'products');
  assert.deepEqual(written.filter(Boolean), [2, 1]);
});
