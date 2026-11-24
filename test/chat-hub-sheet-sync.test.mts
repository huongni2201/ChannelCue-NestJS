import assert from 'node:assert/strict';
import { test } from 'node:test';

const { parseVnTime, formatVnTime, applyRow, docToRows } = await import('../apps/chat-hub/dist/domain/sheet-sync.mjs');

const ch = [{ ma: 'bf:c1', ten: 'shop.tt', loai: 'tiktok' }, { ma: 'fb:1', ten: 'Shop', loai: 'facebook' }];
const base = 'https://media.x.vn/';
const T = Date.UTC(2026, 11, 5, 12, 0);
const row = (o = {}) => ({ kenh: 'shop.tt', luc: '05/12/2026 19:00', noiDung: 'Clip mới', mediaR2: base + 'a.mp4', trangThai: 'duyet', updatedAt: '2026-11-25T10:00:00.000Z', ...o });
const doc = (b: object, sua = 1) => ({ id: 'sheet-1', thuMuc: 'Lịch đăng bài', ten: 't', sua, noiDung: JSON.stringify(b) });
const made = () => applyRow(null, 'tiktok', row(), ch, base, () => 'sheet-1') as any;

test('parseVnTime: giờ VN → UTC, chuỗi sai → null', () => {
  assert.equal(parseVnTime('05/12/2026 19:00'), T);
  assert.equal(parseVnTime('5/12/2026 19:00'), T);
  for (const s of ['', '32/13/2026 25:00', '31/02/2026 10:00', '2026-12-05 19:00', '5/12/2026', '05/12/2026 24:00']) assert.equal(parseVnTime(s), null, s);
  assert.equal(formatVnTime(T), '05/12/2026 19:00');
});

test('applyRow: dòng mới tạo bài; cùng updatedAt lần 2 thì changed=false', () => {
  const a = made(), b = JSON.parse(a.doc.noiDung);
  assert.equal(a.doc.id, 'sheet-1'); assert.equal(a.doc.thuMuc, 'Lịch đăng bài');
  assert.deepEqual([b.kenh, b.luc, b.banRieng['bf:c1'], b.media, b.tt], [['bf:c1'], T, 'Clip mới', [base + 'a.mp4'], 'duyet']);
  assert.equal(a.doc.sua, Date.parse('2026-11-25T10:00:00.000Z'));
  assert.equal((applyRow(a.doc, 'tiktok', row({ id: 'sheet-1' }), ch, base, () => 'x') as any).changed, false);
});

test('applyRow: bản Sheet mới hơn thắng, bản backend mới hơn thắng', () => {
  const a = made();
  const newer = applyRow(a.doc, 'tiktok', row({ noiDung: 'Sheet sửa', updatedAt: '2026-11-25T10:05:00.000Z' }), ch, base, () => 'x') as any;
  assert.equal(newer.changed, true);
  assert.equal(JSON.parse(newer.doc.noiDung).noiDung, 'Sheet sửa');
  const older = applyRow(newer.doc, 'tiktok', row({ noiDung: 'cũ hơn', updatedAt: '2026-11-25T10:01:00.000Z' }), ch, base, () => 'x') as any;
  assert.equal(older.changed, false);
  assert.equal(JSON.parse(older.doc.noiDung).noiDung, 'Sheet sửa');
});

test('applyRow: kênh đã đăng chỉ nhận huy', () => {
  const posted = doc({ luc: T, noiDung: 'a', banRieng: { 'bf:c1': 'a' }, kenh: ['bf:c1'], media: [], tt: 'da-dang', ketQua: { 'bf:c1': { id: 'p1', link: 'L' } } });
  const edit = applyRow(posted, 'tiktok', row({ noiDung: 'đổi', trangThai: 'da-dang' }), ch, base, () => 'x') as any;
  assert.equal(edit.changed, false);
  assert.equal(JSON.parse(edit.doc.noiDung).noiDung, 'a');
  const cancel = applyRow(posted, 'tiktok', row({ trangThai: 'huy' }), ch, base, () => 'x') as any;
  assert.equal(cancel.changed, true);
  assert.equal(JSON.parse(cancel.doc.noiDung).tt, 'huy');
});

test('applyRow: tab facebook không đụng nội dung TikTok của cùng bài', () => {
  const both = doc({ luc: T, noiDung: 'gốc', banRieng: { 'bf:c1': 'tiktok text' }, kenh: ['bf:c1'], media: [], tt: 'nhap' });
  const r = applyRow(both, 'facebook', row({ kenh: 'Shop', noiDung: 'fb text', mediaR2: '' }), ch, base, () => 'x') as any;
  const b = JSON.parse(r.doc.noiDung);
  assert.deepEqual(b.kenh, ['bf:c1', 'fb:1']);
  assert.equal(b.banRieng['bf:c1'], 'tiktok text');
  assert.equal(b.banRieng['fb:1'], 'fb text');
  assert.equal(b.noiDung, 'gốc');
});

test('applyRow: lỗi rõ ràng, link Drive bị từ chối', () => {
  const no = (o: object, d: any = null) => applyRow(d, 'tiktok', row(o), ch, base, () => 'x');
  assert.deepEqual(no({ kenh: 'lạ' }), { loi: 'Kênh không tồn tại: lạ' });
  assert.deepEqual(no({ luc: '32/13/2026' }), { loi: 'Sai giờ (dd/mm/yyyy hh:mm): 32/13/2026' });
  assert.deepEqual(no({ mediaR2: 'https://drive.google.com/file/d/1/view' }), { loi: 'Link media phải nằm trên ' + base });
  assert.deepEqual(no({ trangThai: 'da-dang' }), { loi: 'Trạng thái chỉ được: nhap, duyet, huy' });
  assert.deepEqual(no({ trangThai: 'xyz' }, made().doc), { loi: 'Trạng thái chỉ được: nhap, duyet, huy' });
});

test('docToRows: một bài 2 nền tảng → 2 dòng, trạng thái theo ketQua từng nền tảng', () => {
  const d = doc({ luc: T, noiDung: 'gốc', banRieng: { 'bf:c1': 'tt' }, kenh: ['bf:c1', 'fb:1'], media: [base + 'a.mp4'], tt: 'duyet', ketQua: { 'fb:1': { id: '9', link: 'https://fb/9' }, 'bf:c1': { id: 'p', cho: true } } }, Date.parse('2026-11-25T10:00:00.000Z'));
  const rows = docToRows(d, ch);
  assert.deepEqual(rows.map((r: any) => [r.platform, r.row.trangThai]), [['tiktok', 'cho'], ['facebook', 'da-dang']]);
  const tt = rows[0].row;
  assert.deepEqual([tt.id, tt.kenh, tt.luc, tt.noiDung, tt.mediaR2, tt.updatedAt], ['sheet-1', 'shop.tt', '05/12/2026 19:00', 'tt', base + 'a.mp4', '2026-11-25T10:00:00.000Z']);
  assert.equal(rows[1].row.noiDung, 'gốc');
  assert.equal(rows[1].row.ketQua, 'https://fb/9');
});

// ---- API /api/sheet-sync/posts ----
const { Readable } = await import('node:stream');
const { createPostChannels } = await import('../apps/chat-hub/dist/domain/post-channels.mjs');
const { SheetSyncController } = await import('../apps/chat-hub/dist/http/controllers/sheet-sync.controller.mjs');

function api() {
  const cfg: Record<string, any> = { sheetSecret: 'S3CRET', facebook: { pages: [] }, dangBai: { buffer: [{ id: 'c1', ten: 'shop.tt', service: 'tiktok' }], sheetSync: { mediaBase: base } } };
  const docs = new Map<string, any>(), writes: { source: string; id: string }[] = [];
  const erp = {
    readOne: async (_d: string, _k: string, id: string) => docs.get(id) ?? null,
    writeMany: async (changes: any[], source: string) => { for (const c of changes) { docs.set(c.id, c.v); writes.push({ source, id: c.id }); } },
  };
  const postChannels = createPostChannels({ getConfig: () => cfg, patchConfig: () => {}, browserPool: null });
  const controller = new SheetSyncController({ config: { get: () => cfg }, erp, postChannels, reportError: () => {} } as never);
  const call = async (body: object, secret = 'S3CRET') => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: 'POST', url: '/api/sheet-sync/posts', headers: { 'x-sheet-secret': secret }, socket: { remoteAddress: '127.0.0.1' } });
    const out: { status: number; body: any } = { status: 0, body: null };
    await controller.postSheetSyncPosts(req as never, { writeHead(s: number) { out.status = s; }, end(b = '') { out.body = JSON.parse(String(b)); } } as never);
    return out;
  };
  return { call, writes, docs };
}

test('sheet-sync API: sai mã → 403 và không ghi gì', async () => {
  const { call, writes } = api();
  for (const secret of ['sai', '']) assert.deepEqual(await call({ platform: 'tiktok', row: row() }, secret), { status: 403, body: { loi: 'sai mã' } });
  assert.equal(writes.length, 0);
});

test('sheet-sync API: dòng mới tạo bài nguồn sheet-sync, gửi lại cùng dòng không ghi lần 2 (không vòng lặp)', async () => {
  const { call, writes } = api();
  const first = await call({ platform: 'tiktok', row: row() });
  assert.equal(first.status, 200);
  assert.equal(first.body.changed, true);
  assert.deepEqual(writes.map((w) => w.source), ['sheet-sync']);
  const again = await call({ platform: 'tiktok', row: { ...first.body.row } });
  assert.equal(again.status, 200);
  assert.equal(again.body.changed, false);
  assert.equal(writes.length, 1);
  assert.equal(again.body.row.id, first.body.row.id);
});

test('sheet-sync API: tab lạ, bài không tồn tại và lỗi dòng trả 400', async () => {
  const { call, writes } = api();
  assert.deepEqual(await call({ platform: 'myspace', row: row() }), { status: 400, body: { loi: 'Tab không hỗ trợ: myspace' } });
  assert.deepEqual(await call({ platform: 'tiktok', row: row({ id: 'nope' }) }), { status: 400, body: { loi: 'Không thấy bài: nope' } });
  assert.deepEqual(await call({ platform: 'tiktok', row: row({ kenh: 'lạ' }) }), { status: 400, body: { loi: 'Kênh không tồn tại: lạ' } });
  assert.equal(writes.length, 0);
});
