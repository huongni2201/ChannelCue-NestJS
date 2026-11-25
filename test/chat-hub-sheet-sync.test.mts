import assert from 'node:assert/strict';
import { test } from 'node:test';

const { parseVnTime, formatVnTime, applyRow, docToRows } = await import('../dist/backend/modules/chat-hub/domain/sheet-sync.mjs');

const ch = [{ ma: 'bf:c1', ten: 'shop.tt', loai: 'tiktok' }, { ma: 'fb:1', ten: 'Shop', loai: 'facebook' }];
const base = 'https://media.x.vn/';
const T = Date.UTC(2026, 11, 5, 12, 0);
const row = (o = {}) => ({ kenh: 'shop.tt', luc: '05/12/2026 19:00', noiDung: 'Clip mới', mediaR2: base + 'a.mp4', trangThai: 'duyet', updatedAt: '2026-11-25T10:00:00.000Z', ...o });
const doc = (b: object, sua = 1) => ({ id: 'sheet-1', thuMuc: 'Lịch đăng bài', ten: 't', sua, noiDung: JSON.stringify(b) });
const made = () => applyRow(null, 'tiktok', row(), ch, base, () => 'sheet-1') as any;

test('parseVnTime: giờ VN → UTC, chuỗi sai → null', () => {
  assert.equal(parseVnTime('05/12/2026 19:00'), T);
  assert.equal(parseVnTime('5/12/2026 19:00'), T);
  assert.equal(parseVnTime('05/12/2026 19:00:00'), T);   // Google Sheets hay trả kèm giây
  for (const s of ['', '32/13/2026 25:00', '31/02/2026 10:00', '2026-12-05 19:00', '5/12/2026', '05/12/2026 24:00']) assert.equal(parseVnTime(s), null, s);
  assert.equal(formatVnTime(T), '05/12/2026 19:00');
});

test('applyRow: dòng mới tạo bài; cùng updatedAt lần 2 thì changed=false', () => {
  const a = made(), b = JSON.parse(a.doc.noiDung);
  assert.equal(a.doc.id, 'sheet-1'); assert.equal(a.doc.thuMuc, 'Lịch đăng bài');
  assert.deepEqual([b.kenh, b.luc, b.banRieng['bf:c1'], b.mediaRieng['bf:c1'], b.tt], [['bf:c1'], T, 'Clip mới', [base + 'a.mp4'], 'duyet']);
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

test('applyRow: media theo từng nền tảng — xoá media ở tab Facebook không làm mất video TikTok', () => {
  const both = doc({ luc: T, noiDung: 'gốc', banRieng: { 'bf:c1': 'tt' }, kenh: ['bf:c1'], media: [base + 'a.mp4'], mediaRieng: { 'bf:c1': [base + 'a.mp4'] }, tt: 'nhap' });
  const r = applyRow(both, 'facebook', row({ kenh: 'Shop', noiDung: 'fb', mediaR2: '', updatedAt: '2026-11-25T11:00:00.000Z' }), ch, base, () => 'x') as any;
  const b = JSON.parse(r.doc.noiDung);
  assert.deepEqual(b.mediaRieng, { 'bf:c1': [base + 'a.mp4'], 'fb:1': [] });
  const rows = docToRows(r.doc, ch);
  assert.equal(rows.find((x: any) => x.platform === 'tiktok').row.mediaR2, base + 'a.mp4');
  assert.equal(rows.find((x: any) => x.platform === 'facebook').row.mediaR2, '');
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
const { createPostChannels } = await import('../dist/backend/modules/chat-hub/domain/post-channels.mjs');
const { SheetSyncController } = await import('../dist/backend/modules/chat-hub/http/controllers/sheet-sync.controller.mjs');

function api() {
  const cfg: Record<string, any> = { sheetSecret: 'S3CRET', facebook: { pages: [] }, dangBai: { buffer: [{ id: 'c1', ten: 'shop.tt', service: 'tiktok' }], sheetSync: { mediaBase: base } } };
  const docs = new Map<string, any>(), writes: { source: string; id: string }[] = [];
  const erp = {
    readOne: async (_d: string, _k: string, id: string) => docs.get(id) ?? null,
    isDeleted: async (_d: string, _k: string, id: string) => docs.has(id) && docs.get(id) === null,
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

// ---- Đẩy thay đổi ra n8n ----
const { startSheetPush } = await import('../dist/backend/modules/chat-hub/domain/sheet-push.mjs');
const { http } = await import('../dist/backend/modules/chat-hub/lib/http.mjs');

function push(initial: Record<string, any> = { webhook: 'http://n8n/webhook/x' }, pageSize = 1000, extra: Record<string, any> = {}) {
  const cfg: Record<string, any> = { sheetSecret: 'S3CRET', dangBai: { buffer: [{ id: 'c1', ten: 'shop.tt', service: 'tiktok' }], sheetSync: initial, ...extra } };
  const changes: any[] = [];
  const erp = {
    changesSince: async (since: number) => {
      const rest = changes.filter((c) => c.seq > since), doi = rest.slice(0, pageSize);
      return { seq: doi.length ? doi.at(-1).seq : changes.at(-1)?.seq ?? 0, het: rest.length <= pageSize, doi };
    },
  };
  const postChannels = createPostChannels({ getConfig: () => cfg, patchConfig: () => {}, browserPool: {} });
  const sheetPush = startSheetPush({ erp, getConfig: () => cfg, patchConfig: (p: object) => Object.assign(cfg, p), reportError: () => {}, postChannels, startTimers: false });
  const add = (id: string, nguon = 'dang-bai', thuMuc = 'Lịch đăng bài') => changes.push({ db: 'revidapi-vanhanh', kho: 'taiLieu', id, nguon, seq: changes.length + 1, v: doc({ luc: T, noiDung: id, kenh: ['bf:c1'], media: [], tt: 'duyet' }, 5) && { ...doc({ luc: T, noiDung: id, kenh: ['bf:c1'], media: [], tt: 'duyet' }, 5), id, thuMuc } });
  return { cfg, sheetPush, add, changes };
}
async function withHttp<T>(reply: () => { status: number } | Error, fn: (sent: any[]) => Promise<T>) {
  const original = http.post, sent: any[] = [];
  http.post = async (url: string, body: any, opts: any) => { const r = reply(); if (r instanceof Error) throw r; sent.push({ url, body, secret: opts.headers['x-sheet-secret'] }); return r; };
  try { return await fn(sent); } finally { http.post = original; }
}

test('sheet-push: chưa cấu hình webhook thì không gửi, không đổi seq', async () => {
  const { sheetPush, add, cfg } = push({});
  add('a');
  await withHttp(() => ({ status: 200 }), async (sent) => { assert.equal(await sheetPush.tick(), 0); assert.equal(sent.length, 0); });
  assert.equal(cfg.dangBai.sheetSync.seq, undefined);
});

test('sheet-push: bỏ thư mục khác; gửi cả bài vừa ghi từ Sheet (để các tab khác của bài cũng cập nhật); kèm secret; nhớ seq', async () => {
  const { sheetPush, add, cfg } = push();
  add('ai-1', 'lich-tu-dong'); add('echo', 'sheet-sync'); add('khac', 'bang', 'Thị trường');
  await withHttp(() => ({ status: 200 }), async (sent) => {
    assert.equal(await sheetPush.tick(), 2);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, 'http://n8n/webhook/x');
    assert.equal(sent[0].secret, 'S3CRET');
    assert.deepEqual(sent[0].body.rows.map((r: any) => [r.platform, r.row.id]), [['tiktok', 'ai-1'], ['tiktok', 'echo']]);
    assert.equal(await sheetPush.tick(), 0);   // không có thay đổi mới
    assert.equal(sent.length, 1);
  });
  assert.equal(cfg.dangBai.sheetSync.seq, 3);
});

test('sheet-push: kênh trình duyệt (youtube/fbcn) không có tab trên Sheet → bỏ dòng đó, không làm hỏng cả lô', async () => {
  const { sheetPush, changes, cfg } = push(undefined, 1000, { trinhDuyet: [{ id: 'y1', ten: 'YT', loai: 'youtube' }] });
  changes.push({ db: 'revidapi-vanhanh', kho: 'taiLieu', id: 'm1', nguon: 'dang-bai', seq: 1, v: { ...doc({ luc: T, noiDung: 'x', kenh: ['td:y1', 'bf:c1'], media: [], tt: 'duyet' }, 5), id: 'm1' } });
  await withHttp(() => ({ status: 200 }), async (sent) => {
    assert.equal(await sheetPush.tick(), 1);
    assert.deepEqual(sent[0].body.rows.map((r: any) => r.platform), ['tiktok']);
  });
  assert.equal(cfg.dangBai.sheetSync.seq, 1);
});

test('sheet-push: n8n lỗi 500 hoặc sập → seq không tiến, lần sau gửi lại đủ', async () => {
  const { sheetPush, add, cfg } = push();
  add('a'); add('b');
  await withHttp(() => ({ status: 500 }), async () => { await assert.rejects(sheetPush.tick(), /HTTP 500/); });
  await withHttp(() => new Error('ECONNREFUSED'), async () => { await assert.rejects(sheetPush.tick(), /ECONNREFUSED/); });
  assert.equal(cfg.dangBai.sheetSync.seq, undefined);
  await withHttp(() => ({ status: 200 }), async (sent) => {
    assert.equal(await sheetPush.tick(), 2);
    assert.deepEqual(sent[0].body.rows.map((r: any) => r.row.id), ['a', 'b']);
  });
  assert.equal(cfg.dangBai.sheetSync.seq, 2);
});

test('sheet-push: lô > 200 dòng chia nhiều lần gửi; het:false đọc tiếp trong cùng nhịp', async () => {
  const big = push(undefined, 150);
  for (let i = 0; i < 450; i++) big.add('p' + i);
  await withHttp(() => ({ status: 200 }), async (sent) => {
    assert.equal(await big.sheetPush.tick(), 450);
    assert.equal(Math.max(...sent.map((s) => s.body.rows.length)) <= 200, true);
    assert.equal(sent.reduce((n, s) => n + s.body.rows.length, 0), 450);
  });
  assert.equal(big.cfg.dangBai.sheetSync.seq, 450);
});

test('sheet-sync API: id do n8n gán cho dòng mới → gửi hai lần (kể cả song song) vẫn chỉ một bài', async () => {
  const { call, docs, writes } = api();
  const mine = 'sheet-lz4k2p9a1b';
  const [a, b] = await Promise.all([
    call({ platform: 'tiktok', row: row({ id: mine }) }),
    call({ platform: 'tiktok', row: row({ id: mine, updatedAt: '2026-11-25T10:00:30.000Z' }) }),
  ]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.deepEqual([a.body.row.id, b.body.row.id], [mine, mine]);
  assert.deepEqual([...docs.keys()], [mine]);
  assert.equal(writes.every((w) => w.id === mine), true);
  // lần sau (đã có bài) thì cập nhật chính bài đó, không sinh bài mới
  const edit = await call({ platform: 'tiktok', row: row({ id: mine, noiDung: 'Sửa', updatedAt: '2026-11-25T10:05:00.000Z' }) });
  assert.equal(edit.body.changed, true);
  assert.equal(docs.size, 1);
});

test('sheet-sync API: id lạ không đúng dạng sheet-… hoặc trùng bài thư mục khác trả 400', async () => {
  const { call, docs, writes } = api();
  assert.deepEqual(await call({ platform: 'tiktok', row: row({ id: 'ai-bai-x1' }) }), { status: 400, body: { loi: 'Không thấy bài: ai-bai-x1' } });
  docs.set('sheet-khac000001', { id: 'sheet-khac000001', thuMuc: 'Thị trường', ten: 't', sua: 1, noiDung: '{}' });
  assert.equal((await call({ platform: 'tiktok', row: row({ id: 'sheet-khac000001' }) })).status, 400);
  assert.equal(writes.length, 0);
});

test('sheet-sync API: tab lạ, bài không tồn tại và lỗi dòng trả 400', async () => {
  const { call, writes } = api();
  assert.deepEqual(await call({ platform: 'myspace', row: row() }), { status: 400, body: { loi: 'Tab không hỗ trợ: myspace' } });
  assert.deepEqual(await call({ platform: 'tiktok', row: row({ id: 'nope' }) }), { status: 400, body: { loi: 'Không thấy bài: nope' } });
  assert.deepEqual(await call({ platform: 'tiktok', row: row({ kenh: 'lạ' }) }), { status: 400, body: { loi: 'Kênh không tồn tại: lạ' } });
  assert.equal(writes.length, 0);
});

test('sheet-sync API: dòng của bài đã xoá ở backend không tạo lại bài', async () => {
  const { call, docs, writes } = api();
  docs.set('sheet-daxoa00001', null);
  assert.deepEqual(await call({ platform: 'tiktok', row: row({ id: 'sheet-daxoa00001' }) }), { status: 400, body: { loi: 'Bài đã xoá ở backend: sheet-daxoa00001' } });
  assert.equal(writes.length, 0);
});

test('n8n: ba bản hàm hash (W2 và hai node của W1) giống hệt nhau, nếu lệch sẽ thành vòng lặp Sheet ↔ backend', async () => {
  const { readFileSync } = await import('node:fs');
  const codes = ['backend-to-sheet', 'sheet-to-backend'].flatMap((f) => JSON.parse(readFileSync(`backend/ops/n8n/${f}.json`, 'utf8')).nodes)
    .map((n: any) => n.parameters.jsCode).filter((c?: string) => c?.includes('const hash'));
  const hashes = codes.map((c: string) => c.slice(c.indexOf('const hash'), c.indexOf('};', c.indexOf('const hash')) + 2));
  assert.equal(hashes.length, 3);
  assert.equal(new Set(hashes).size, 1);
  const hash = new Function(hashes[0] + '; return hash;')();
  assert.equal(hash(row({ luc: '05/12/2026 19:00' })), hash(row({ luc: '5/12/2026 19:00:00' })));   // định dạng giờ khác vẫn cùng hash
  assert.notEqual(hash(row()), hash(row({ noiDung: 'khác' })));
});

// Chạy một node Code của W1 với $input/$ giả. refs: tên node → items (thiếu = node chưa chạy).
async function runW1(name: string, input: any[], refs: Record<string, any[]>) {
  const { readFileSync } = await import('node:fs');
  const code = JSON.parse(readFileSync('backend/ops/n8n/sheet-to-backend.json', 'utf8')).nodes.find((n: any) => n.name === name).parameters.jsCode;
  const $ = (n: string) => ({ isExecuted: n in refs, all: () => { if (!(n in refs)) throw new Error('unexecuted ' + n); return refs[n]; } });
  return new Function('$input', '$', code)({ all: () => input }, $);
}

test('n8n W1: dòng không có file mới (Tính khoá R2 không chạy) vẫn gom và gửi được', async () => {
  const split = [{ json: { platform: 'tiktok', fileId: '', row: { row_number: 2, ...row({ id: 'sheet-abcdefgh' }) } } }];
  const out = await runW1('Gom theo dòng', split, { 'Tách file Drive': split });
  assert.equal(out.length, 1);
  assert.equal(out[0].json.body.row.mediaR2, base + 'a.mp4');
});

test('n8n W1: backend không trả lời → báo lỗi, không ghi hash (để quét lại gửi lại), giữ updatedAt cũ', async () => {
  const r0 = { row_number: 2, ...row({ id: 'sheet-abcdefgh', updatedAt: 'cu' }) };
  const sent = [{ json: { row_number: 2, body: { platform: 'tiktok', row: { ...r0, updatedAt: 'moi' } } } }];
  const refs = { 'Gom theo dòng': sent, 'Tách file Drive': [{ json: { row: r0 } }] };
  const [down] = await runW1('Tính hash', [{ json: { error: 'ECONNREFUSED' } }], refs);
  assert.equal(down.json.syncHash, '');
  assert.equal(down.json.updatedAt, 'cu');
  assert.match(down.json.ketQua, /không gọi được backend/);
  const [bad] = await runW1('Tính hash', [{ json: { loi: 'Thiếu kênh' } }], refs);   // backend từ chối: ghi hash để khỏi gửi lại mãi
  assert.notEqual(bad.json.syncHash, '');
  assert.equal(bad.json.ketQua, 'LỖI: Thiếu kênh');
});

test('erp: bài "Lịch đăng bài" không vào kho tri thức của bot (bản đã lỡ nạp thì gỡ)', async () => {
  const { Erp } = await import('../dist/backend/modules/chat-hub/domain/erp.mjs');
  const calls: string[] = [];
  const erp = new Erp(null, { knowledgeBase: { save: async (n: string) => { calls.push('save ' + n); }, remove: async (n: string) => { calls.push('remove ' + n); } } });
  await erp.syncDocument({ v: doc({}) });
  await erp.syncDocument({ v: { id: 'tl1', thuMuc: 'Thị trường', ten: 'x', noiDung: 'y' } });
  assert.deepEqual(calls, ['remove noi-bo-sheet-1.md', 'save noi-bo-tl1.md']);
});
