// Nhập Google Sheet: giá, tồn, độ mới của dữ liệu (GS-02…GS-10, UX-02). Mạng luôn giả.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { mock, test } from 'node:test';
import vm from 'node:vm';
import { withTestDb } from './helpers/db.mts';

const { Erp } = await import('../dist/backend/modules/chat-hub/domain/erp.mjs');
const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { AiStaff, AI_STAFF } = await import('../dist/backend/modules/chat-hub/domain/ai-staff.mjs');
const { ErpController } = await import('../dist/backend/modules/chat-hub/http/controllers/erp.controller.mjs');
const { http } = await import('../dist/backend/modules/chat-hub/lib/http.mjs');
const { query } = await import('../dist/backend/infrastructure/db.js');
const { buildSheetScript } = await import('../dist/backend/modules/chat-hub/lib/sheet-script.mjs');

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

const LINK = 'https://docs.google.com/spreadsheets/d/abcdefghijklmnopqrstuvwx/edit#gid=0';
const KEY = 'abcdefghijklmnopqrstuvwx#0';
const T0 = Date.UTC(2026, 11, 1, 3, 0, 0);
const at = (ms: number) => new Date(ms).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
const sheetResponse = (status: number, data: string) => mock.method(http, 'get', async () => ({ status, data }));

test('GS-05: đồng bộ lỗi thì giờ trong câu là lần thành công cuối, quá hạn thì không nói như giá hiện tại', withErp(async (erp, db) => {
  mock.timers.enable({ apis: ['Date'], now: T0 });
  try {
    sheetResponse(200, 'Mã,Tên,Giá,Tồn\nA1,Áo thun,100000,3\n');
    await erp.importSheet(LINK, 'sanPham');
    mock.timers.setTime(T0 + 10 * 60e3);
    sheetResponse(403, '');
    await assert.rejects(erp.importSheet(LINK, 'sanPham'), /403/);
    const fresh = await answer(erp, 'áo thun');
    assert.ok(fresh.includes(`cập nhật lúc ${at(T0)}`), fresh);
    assert.match(fresh, /còn 3/);

    mock.timers.setTime(T0 + 31 * 60e3);
    const stale = await answer(new Erp(db, { log: () => {} }), 'áo thun');   // đối tượng mới: trạng thái đọc từ đĩa
    assert.ok(stale.includes(at(T0)) && !stale.includes(at(T0 + 31 * 60e3)), stale);
    assert.match(stale, /có thể đã cũ/);
    assert.doesNotMatch(stale, /hiện tại|còn 3|HẾT HÀNG/);

    const health = await erp.sheetHealth([{ link: LINK, loai: 'sanPham' }]);
    assert.match(health.sheets[0].loi, /403/);
    assert.deepEqual([health.sheets[0].lucCuoi, health.sheets[0].cu, health.sheetRieng.length], [T0, true, 0]);

    sheetResponse(200, 'Mã,Tên,Giá,Tồn\nA1,Áo thun,100000,3\n');
    await erp.importSheet(LINK, 'sanPham');
    const [again] = (await erp.sheetHealth([{ link: LINK, loai: 'sanPham' }])).sheets;
    assert.deepEqual([again.loi, again.cu], ['', false]);
  } finally { mock.timers.reset(); mock.restoreAll(); }
}));

test('GS-05: Sheet riêng (Apps Script đẩy lên) ngừng gửi thì cũng cảnh báo; gỡ Sheet thì thôi', withErp(async (erp) => {
  mock.timers.enable({ apis: ['Date'], now: T0 });
  try {
    await erp.importCsv('Mã,Tên,Giá\nA1,Áo thun,100000\n', 'sanPham', KEY);
    assert.equal((await erp.sheetHealth([])).sheetRieng[0].canhBao, false);
    mock.timers.setTime(T0 + 31 * 60e3);
    assert.deepEqual((await erp.sheetHealth([])).sheetRieng.map((s) => [s.key, s.canhBao]), [[KEY, true]]);
    await erp.forgetSheet(LINK);
    assert.equal((await erp.sheetHealth([])).sheetRieng.length, 0);
  } finally { mock.timers.reset(); }
}));

test('GS-05: hàng từ Sheet có sẵn trước khi nâng cấp chưa được coi là mới cho tới lần đồng bộ đầu', withErp(async (erp) => {
  await erp.writeMany([{ db: 'revidapi-erp', kho: 'sanPham', id: 's1', v: { id: 's1', ma: 'A1', ten: 'Áo thun', giaBan: 100000, ton: 3, nguonSheet: KEY } }], 'google-sheet');
  await query('DROP TABLE sheet_sync');
  await query(readFileSync(new URL('../backend/migrations/030-sheet-sync.sql', import.meta.url), 'utf8'));
  const text = await answer(erp, 'áo thun');
  assert.match(text, /chưa đồng bộ thành công lần nào/);
  assert.doesNotMatch(text, /hiện tại|còn 3/);
}));

test('GS-06: ô giá để trống thì xoá giá cũ, bot không báo giá, kết quả nhập đếm số ô trống', withErp(async (erp) => {
  await erp.importCsv('Mã,Tên,Giá,Tồn\nA1,Áo thun,250000,3\nA2,Quần jean,300000,1\nA3,Mũ len,50000,1\n', 'sanPham', KEY);
  const report = { giaTrong: 0 };
  await erp.importCsv('Mã,Tên,Giá,Tồn\nA1,Áo thun,,3\nA2,Quần jean,-,1\nA3,Mũ len,50000,1\n', 'sanPham', KEY, { report });
  assert.deepEqual((await products(erp)).map((s) => s.giaBan), [0, 0, 50000]);
  const text = await answer(erp, 'áo thun');
  assert.match(text, /chưa có giá/);
  assert.doesNotMatch(text, /250\.000|giá 0đ/);
  assert.equal(report.giaTrong, 2);
  assert.equal((await erp.sheetHealth([{ link: LINK }])).sheets[0].giaTrong, 2);
}));

const manyRows = (n: number) => 'Mã,Tên,Giá\n' + Array.from({ length: n }, (_, i) => `M${i},Hàng ${i},1000`).join('\n');

test('GS-10: ghi hỏng giữa danh sách trên 2.000 dòng thì không dòng nào được ghi', withErp(async (erp, db) => {
  const exec = db.exec;
  db.exec = async (sql, params) => {
    if (/INSERT INTO erp\(/.test(sql) && String(params?.[0]).includes('M2400')) throw new Error('đĩa đầy');
    return exec(sql, params);
  };
  await assert.rejects(erp.importCsv(manyRows(2500), 'sanPham', KEY), /đĩa đầy/);
  assert.equal((await products(erp)).length, 0);
}));

test('GS-10: hai lượt nhập cùng lúc chạy lần lượt, không đẻ hàng trùng', withErp(async (erp) => {
  await Promise.all([erp.importCsv(manyRows(3), 'sanPham', KEY), erp.importCsv(manyRows(3), 'sanPham', KEY)]);
  assert.equal((await products(erp)).length, 3);
  await assert.rejects(erp.importCsv('', 'sanPham'), /trống/);
  await erp.importCsv(manyRows(4), 'sanPham', KEY);   // lượt lỗi không làm kẹt hàng đợi
  assert.equal((await products(erp)).length, 4);
}));

test('GS-09: hàm install của mã Apps Script chỉ xoá trigger của mình', () => {
  let triggers = ['hamCuaChuShop', 'pushToRevid'];
  const builder = (name: string) => ({
    forSpreadsheet: () => builder(name), timeBased: () => builder(name), onChange: () => builder(name), onEdit: () => builder(name), everyMinutes: () => builder(name),
    create: () => { triggers.push(name); },
  });
  const sheet = { getSheetId: () => 0, getDataRange: () => ({ getDisplayValues: () => [['Mã']] }) };
  const context = vm.createContext({
    console: { log: () => {} },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getId: () => 'ss', getSheets: () => [sheet] }) },
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200, getContentText: () => 'ok' }) },
    ScriptApp: {
      getProjectTriggers: () => triggers.map((name) => ({ name, getHandlerFunction: () => name })),
      deleteTrigger: (t: { name: string }) => { triggers.splice(triggers.indexOf(t.name), 1); },
      newTrigger: builder,
    },
  });
  vm.runInContext(buildSheetScript('https://example.test/webhook/google-sheet', 'bi-mat-gia', 'sanPham') + '\ninstall(); install();', context);
  assert.deepEqual(triggers, ['hamCuaChuShop', 'pushToRevid', 'pushToRevid', 'pushToRevid']);
});

const MESSY = 'Mã,Tên,Đơn giá,Ghi chú\n,,5000,dòng tổng\nA1,Áo,100000,x\nA2,Quần,Liên hệ,\nA3,Mũ,,\nA4,Vớ,2000,\nA5,Khăn,3000,\nA6,Giày,4000,\n';

test('UX-02: xem trước trả cột nhận ra, 5 dòng mẫu, ô lỗi, dòng bỏ qua và không ghi gì', withErp(async (erp) => {
  try {
    sheetResponse(200, MESSY);
    const report: Record<string, any> = {};
    assert.equal(await erp.importSheet(LINK, 'sanPham', { preview: true, report }), 6);
    assert.deepEqual(report.cot, { 'Mã': 'Mã', 'Tên': 'Tên', 'Giá bán': 'Đơn giá' });
    assert.deepEqual(report.tieuDe, ['Mã', 'Tên', 'Đơn giá', 'Ghi chú']);
    assert.equal(report.mau.length, 5);
    assert.deepEqual(report.mau[2], ['A2', 'Quần', 'Liên hệ', '']);
    assert.deepEqual([report.boQua, report.giaTrong, report.oLoi.length], [1, 1, 1]);
    assert.match(report.oLoi[0], /Liên hệ/);
    assert.equal((await products(erp)).length, 0);
    assert.equal((await erp.sheetHealth([{ link: LINK }])).sheets[0].lucCuoi, 0);

    await erp.importSheet(LINK, 'sanPham');
    const [saved] = (await erp.sheetHealth([{ link: LINK }])).sheets as Record<string, any>[];
    assert.deepEqual([saved.boQua, saved.giaTrong, saved.oLoi.length], [1, 1, 1]);
    assert.ok(saved.lucCuoi);
    assert.ok(!('mau' in saved), 'dòng mẫu không được lưu lại');
  } finally { mock.restoreAll(); }
}));

test('UX-02: xem trước Sheet thiếu cột giá thì chặn và không để lại lỗi đồng bộ', withErp(async (erp, db) => {
  try {
    sheetResponse(200, 'Mã,Tên,Bảng giá mới\nA1,Áo,100000\n');
    await assert.rejects(erp.importSheet(LINK, 'sanPham', { preview: true }), /cột giá.*Bảng giá mới/s);
    sheetResponse(403, '');
    await assert.rejects(erp.importSheet(LINK, 'sanPham', { preview: true }), /403/);
    assert.equal((await db.all('SELECT * FROM sheet_sync')).length, 0);
  } finally { mock.restoreAll(); }
}));

// ---------- Sửa sau review vòng 1 ----------
const byCode = async (erp: InstanceType<typeof Erp>, ma: string) => (await products(erp)).find((s) => s.ma === ma)!;

test('GS-02/C1: dòng không có mã (tổng, ghi chú) không ghi đè món phía trên', withErp(async (erp) => {
  const head = 'Mã,Tên,Giá,Tồn,Ghi chú\nA1,Áo,100000,1,x\nA2,Quần,200000,7,\n';
  for (const tail of [',,,10,', ',,,,ghi chu', ',,500000,,', ',Tổng cộng,500000,,']) {
    await erp.importCsv(head + tail + '\n', 'sanPham', KEY);
    const row = await byCode(erp, 'A2');
    assert.deepEqual([row.ten, row.giaBan, row.ton], ['Quần', 200000, 7], tail);
  }
}));

test('GS-02/C1: cột nhóm gộp vẫn được điền xuống khi không có cột Tên', withErp(async (erp) => {
  await erp.importCsv('Mã,Nhóm hàng,Gói,Giá\nK1,Kling,Standard,100000\nK2,,Pro,200000\n', 'sanPham');
  assert.deepEqual((await products(erp)).map((s) => s.ten), ['Kling Standard', 'Kling Pro']);
}));

test('GS-05/I1: Sheet riêng chưa lần nào đồng bộ được vẫn cảnh báo; dòng chỉ mới gieo thì không', withErp(async (erp) => {
  await assert.rejects(erp.importCsv('Mã,Tên,Bảng giá mới\nA1,Áo,1\n', 'sanPham', KEY), /cột giá/);
  await query('INSERT INTO sheet_sync(key) VALUES($1)', ['seeded#0']);
  const { sheetRieng } = await erp.sheetHealth([]);
  assert.deepEqual(sheetRieng.map((s) => [s.key, s.canhBao]).sort(), [[KEY, true], ['seeded#0', false]]);
}));

test('GS-03/I2: cột tồn biến mất hoặc đổi tên thì tồn thành chưa biết, trừ hàng có phiếu kho', withErp(async (erp) => {
  await erp.importCsv('Mã,Tên,Giá,Tồn\nA1,Áo,100000,5\nA2,Quần,200000,7\n', 'sanPham', KEY);
  await erp.writeMany([{ db: 'revidapi-erp', kho: 'phieuKho', id: 'pk1', v: { id: 'pk1', spId: (await byCode(erp, 'A2')).id, sl: 7 } }], 'bang');
  await erp.importCsv('Mã,Tên,Giá,Tồn kho (cái)\nA1,Áo,100000,0\nA2,Quần,200000,0\n', 'sanPham', KEY);
  assert.deepEqual((await products(erp)).map((s) => s.ton), [null, 7]);
}));

test('GS-03/I2: Sheet chỉ có giá từ trước thì tồn gõ trong app được giữ', withErp(async (erp) => {
  await erp.importCsv('Mã,Tên,Giá\nA1,Áo,100000\n', 'sanPham', KEY);
  const row = await byCode(erp, 'A1');
  await erp.writeMany([{ db: 'revidapi-erp', kho: 'sanPham', id: row.id, v: { ...row, ton: 9 } }], 'bang');
  await erp.importCsv('Mã,Tên,Giá\nA1,Áo,100000\n', 'sanPham', KEY);
  assert.equal((await byCode(erp, 'A1')).ton, 9);
}));

test('GS-06/I4: đơn chờ cho hàng chưa có giá được đánh dấu', withErp(async (erp) => {
  await erp.writeMany([{ db: 'revidapi-erp', kho: 'sanPham', id: 'sp1', v: { id: 'sp1', ma: 'AO1', ten: 'Áo thun trắng', giaBan: 0, ton: 5 } }], 'bang');
  await erp.recordChatMessage('web', 'u1', { role: 'khach', text: 'chốt áo thun trắng' });
  const [order] = await erp.readAll('revidapi-erp', 'donHang');
  assert.match(order.ghiChu, /^CHƯA CÓ GIÁ.*\(kc-web_u1\)/);
  await erp.recordChatMessage('web', 'u1', { role: 'khach', text: 'chốt 3 cái áo thun trắng' });
  const [updated] = await erp.readAll('revidapi-erp', 'donHang');
  assert.equal(updated.dong[0].sl, 3);
  assert.equal(updated.ghiChu, order.ghiChu);
}));

test('GS-03: ngữ cảnh nhân viên AI kho nói số mã chưa rõ tồn thay vì cộng thành 0', withErp(async (erp) => {
  await erp.importCsv('Mã,Tên,Giá,Tồn\nA1,Áo,100000,4\nA2,Quần,200000,\n', 'sanPham');
  await erp.writeMany([{ db: 'revidapi-vanhanh', kho: 'congViec', id: 'v1', v: { id: 'v1', ten: 'Kiểm kho', tt: 'can-lam' } }], 'bang');
  const staff = new AiStaff({ erp, getConfig: () => ({}), logEvent: () => {}, reportError: () => {} });
  let context = '';
  staff.callAi = async (seen: string) => { context ||= seen; return { baoCao: 'xong' }; };
  await staff.runTask(AI_STAFF.find((a) => a.boPhan === 'kho')!, { id: 'v1', ten: 'Kiểm kho' });
  assert.match(context, /2 mã, 4 cái tồn \(1 mã chưa rõ tồn, không tính\)/);
}));

/** Gọi thẳng controller ERP (server thật chạy ở tiến trình con nên không giả được mạng). */
const erpApi = (erp: InstanceType<typeof Erp>) => {
  const config: { sheets: { link: string; loai: string }[] } = { sheets: [] };
  const controller = new ErpController({ erp, config: { get: () => config }, patchConfig: (patch: object) => Object.assign(config, patch), tunnel: {} });
  const call = async (path: string, body?: object) => {
    let out = { status: 0, body: {} as Record<string, any> };
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { url: '/chat-hub' + path, method: body ? 'POST' : 'GET', headers: {} });
    const res = { writeHead: (status: number) => { out.status = status; }, end: (text: string) => { out.body = JSON.parse(text); } };
    await controller.anyApiErpWildcard(req, res);
    return out;
  };
  return { config, call };
};

test('UX-02: controller: xem trước không lưu gì; thêm rồi gỡ thì cấu hình và trạng thái đồng bộ theo', withErp(async (erp, db) => {
  const { config, call } = erpApi(erp);
  const rows = async () => (await db.all('SELECT key FROM sheet_sync')).length;
  try {
    sheetResponse(200, 'Mã,Tên,Giá\nA1,Áo,100000\n');
    const preview = await call('/api/erp/sheet', { link: LINK, loai: 'sanPham', xem: true });
    assert.deepEqual([preview.status, preview.body.so, preview.body.mau.length], [200, 1, 1]);
    assert.deepEqual([config.sheets.length, (await products(erp)).length, await rows()], [0, 0, 0]);

    await call('/api/erp/sheet', { link: LINK, loai: 'sanPham' });
    await call('/api/erp/sheet', { link: LINK, loai: 'lienHe' });
    await call('/api/erp/sheet', { link: LINK, loai: 'lienHe', go: true });
    assert.deepEqual([config.sheets.length, await rows()], [1, 1]);   // còn một loại dùng link này
    await call('/api/erp/sheet', { link: LINK, loai: 'sanPham', go: true });
    assert.deepEqual([config.sheets.length, await rows()], [0, 0]);
    assert.equal((await products(erp)).length, 1);
  } finally { mock.restoreAll(); }
}));

test('GS-05/I3: controller: "Bỏ theo dõi" xoá trạng thái đồng bộ không thuộc Sheet đã lưu', withErp(async (erp) => {
  const { call } = erpApi(erp);
  await erp.importCsv('Mã,Tên,Giá\nA1,Áo,100000\n', 'sanPham', KEY);
  assert.equal((await call('/api/erp/dem')).body.sheetRieng[0].key, KEY);
  assert.equal((await call('/api/erp/sheet', { boTheoDoi: KEY })).status, 200);
  assert.deepEqual((await call('/api/erp/dem')).body.sheetRieng, []);
}));
