// Chạy mã Apps Script sinh ra trong node:vm với dịch vụ Google giả.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import vm from 'node:vm';

const { buildPostSheetScript } = await import('../dist/backend/modules/chat-hub/lib/post-sheet-script.mjs');

const MB = 1024 * 1024;
const EDITED = 'Đã sửa sau khi duyệt, cần duyệt lại';
const COL = { id: 0, at: 1, content: 2, files: 3, places: 4, status: 5, result: 6, approval: 7 };
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

function fakeSheet(name: string) {
  const sheet: any = {
    name, grid: [] as string[][], protections: [] as any[], hidden: [] as number[],
    images: new Set<string>(), // ô có ảnh chèn thẳng: hiện trống nhưng getValues() có đối tượng
    getName: () => sheet.name,
    setName: (next: string) => { sheet.name = next; return sheet; },
    getLastRow: () => { for (let r = sheet.grid.length; r > 0; r--) if ((sheet.grid[r - 1] || []).some((c: string) => c)) return r; return 0; },
    getMaxRows: () => 1000,
    setFrozenRows: () => sheet,
    hideColumns: (c: number) => { sheet.hidden.push(c); },
    getProtections: () => [...sheet.protections],
    protect: () => protection(sheet, 'sheet'),
    getRange: (a: number | string, col = 1, rows = 1, cols = 1) => {
      const row = typeof a === 'string' ? 2 : a;
      const at = (r: number) => (sheet.grid[r - 1] ||= []);
      const range: any = {
        a1: typeof a === 'string' ? a : '',
        getSheet: () => sheet, getRow: () => row, getColumn: () => col, getNumRows: () => rows, getNumColumns: () => cols,
        getDisplayValues: () => Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => at(row + i)[col - 1 + j] ?? '')),
        getValues: () => range.getDisplayValues().map((line: any[], i: number) => line.map((v, j) => (sheet.images.has(`${row + i}:${col + j}`) ? {} : v))),
        getFormulas: () => range.getDisplayValues().map((line: any[]) => line.map(() => '')),
        setValue: (v: string) => { at(row)[col - 1] = v; return range; },
        setValues: (values: string[][]) => { values.forEach((line, i) => line.forEach((v, j) => { at(row + i)[col - 1 + j] = v; })); return range; },
        clearContent: () => { for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) if (sheet.grid[row + i - 1]) sheet.grid[row + i - 1][col - 1 + j] = ''; return range; },
        setFontWeight: () => range, setNumberFormat: () => range, setWrap: () => range, setDataValidation: () => range,
        protect: () => protection(sheet, typeof a === 'string' ? a : `${row}:${col}:${rows}:${cols}`),
      };
      return range;
    },
  };
  return sheet;
}

function protection(sheet: any, where: string) {
  const p: any = {
    where, unprotected: [] as string[],
    setUnprotectedRanges: (ranges: any[]) => { p.unprotected = ranges.map((r) => r.a1); return p; },
    addEditor: () => p, getEditors: () => [], removeEditors: () => p,
    canDomainEdit: () => false, setDomainEdit: () => p,
    remove: () => { sheet.protections.splice(sheet.protections.indexOf(p), 1); },
  };
  sheet.protections.push(p);
  return p;
}

interface DriveFile { name: string; mimeType: string; size: number; modifiedTime: string }

/** `app` trả lời thay máy chủ: nhận danh sách dòng, giữ offset từng tệp như máy chủ thật. */
function setup({ files = {} as Record<string, DriveFile>, appStatus = 200, chunkSeconds = 1, locked = false } = {}) {
  const world: any = {
    clock: 0, offsets: {} as Record<string, number>, calls: [] as any[], props: {} as Record<string, string>,
    books: {} as Record<string, any>, folders: {} as Record<string, any>, triggers: [] as any[],
    logs: [] as string[], files, appStatus, chunkSeconds, locked, onChunk: undefined as undefined | (() => void),
  };
  let uuid = 0;
  const respond = (code: number, body: unknown, bytes?: number) => ({
    getResponseCode: () => code,
    getContentText: () => JSON.stringify(body),
    getContent: () => ({ length: bytes }),
  });
  const fetch = (url: string, options: any = {}) => {
    world.calls.push({ url, options });
    if (url.startsWith('https://www.googleapis.com/')) {
      const [, start, end] = /bytes=(\d+)-(\d+)/.exec(options.headers.Range)!;
      return respond(206, {}, Number(end) - Number(start) + 1);
    }
    if (world.appStatus !== 200) return respond(world.appStatus, { error: 'x' });
    const target = new URL(url);
    if (target.pathname.endsWith('/media')) {
      const id = target.searchParams.get('id')!, size = Number(target.searchParams.get('size'));
      const offset = Number(target.searchParams.get('offset'));
      if (offset === (world.offsets[id] || 0)) world.offsets[id] = offset + options.payload.length;
      world.clock += world.chunkSeconds * 1000;
      world.onChunk?.();
      return respond(200, { done: world.offsets[id] === size, offset: world.offsets[id] });
    }
    const rows = JSON.parse(options.payload).rows.map((row: any) => {
      if (row.status !== 'approved') return world.keep ? { id: row.id, result: 'Đang đăng', keep: true } : { id: row.id, result: row.status === 'cancelled' ? 'Đã huỷ' : 'Chưa duyệt' };
      if (row.files === undefined) return { id: row.id, result: '', full: true };
      const need = row.files.filter((f: any) => (world.offsets[f.id] || 0) < f.size).map((f: any) => ({ fileId: f.id, offset: world.offsets[f.id] || 0 }));
      return need.length ? { id: row.id, result: 'Đang tải', need } : { id: row.id, result: 'Đã hẹn 28/12 19:00' };
    });
    return respond(200, { targets: ['Trang · Tour Việt'], rows });
  };

  const book = (id: string) => {
    const sheets = [fakeSheet('Trang tính1')];
    const ss = {
      sheets,
      getId: () => id, getUrl: () => 'https://sheet/' + id,
      getSheets: () => sheets,
      getSheetByName: (name: string) => sheets.find((s) => s.name === name) ?? null,
      insertSheet: (name: string) => { const s = fakeSheet(name); sheets.push(s); return s; },
      setSpreadsheetTimeZone: () => {}, setSpreadsheetLocale: () => {},
    };
    return ss;
  };
  const validation: any = { requireValueInList: () => validation, requireValueInRange: () => validation, setAllowInvalid: () => validation, build: () => ({}) };

  const context: any = {
    console: { log: (s: string) => world.logs.push(s) },
    Date: { now: () => world.clock },
    encodeURIComponent,
    UrlFetchApp: { fetch },
    Drive: { Files: { get: (id: string) => { if (!world.files[id]) throw new Error('File not found'); return { id, ...world.files[id], size: String(world.files[id].size) }; } } },
    LockService: { getScriptLock: () => ({ tryLock: () => !world.locked, releaseLock: () => {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => world.props[k] ?? null, setProperty: (k: string, v: string) => { world.props[k] = v; } }) },
    Utilities: {
      getUuid: () => `uuid-${++uuid}`,
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (_a: string, text: string) => [...crypto.createHash('sha256').update(text, 'utf8').digest()],
      base64Encode: (bytes: number[]) => Buffer.from(bytes).toString('base64'),
    },
    SpreadsheetApp: {
      create: () => { const id = 'book-' + (Object.keys(world.books).length + 1); return (world.books[id] = book(id)); },
      openById: (id: string) => { if (!world.books[id]) throw new Error('no book'); return world.books[id]; },
      newDataValidation: () => validation,
      ProtectionType: { RANGE: 'RANGE', SHEET: 'SHEET' },
    },
    DriveApp: {
      createFolder: () => { const id = 'folder-' + (Object.keys(world.folders).length + 1); return (world.folders[id] = { getId: () => id, getUrl: () => 'https://folder/' + id, isTrashed: () => false }); },
      getFolderById: (id: string) => { if (!world.folders[id]) throw new Error('no folder'); return world.folders[id]; },
      getFileById: (id: string) => { if (!world.books[id]) throw new Error('no file'); return { isTrashed: () => false }; },
    },
    Session: { getEffectiveUser: () => 'text' },
    ScriptApp: {
      getOAuthToken: () => 'token',
      getProjectTriggers: () => [...world.triggers],
      deleteTrigger: (t: any) => { world.triggers.splice(world.triggers.indexOf(t), 1); },
      newTrigger: (fn: string) => {
        const trigger: any = { fn };
        const chain: any = {
          timeBased: () => chain, everyMinutes: (n: number) => { trigger.every = n; return chain; },
          forSpreadsheet: () => chain, onEdit: () => { trigger.onEdit = true; return chain; },
          create: () => { world.triggers.push(trigger); return trigger; },
        };
        return chain;
      },
    },
  };
  vm.createContext(context);
  vm.runInContext(buildPostSheetScript('https://app.test', 'key'), context);
  context.install();
  const sheet = world.books['book-1'].getSheetByName('Bài đăng');
  world.calls.length = 0;

  const add = (patch: Partial<Record<keyof typeof COL, string>> = {}, picked = true) => {
    const row = ['', '28/12/2026 19:00', 'Chào', '', 'Trang · Tour Việt', 'nhap', '', ''];
    for (const [key, value] of Object.entries(patch)) row[COL[key as keyof typeof COL]] = value!;
    sheet.grid.push(row);
    if (row[COL.status] === 'duyet' && !row[COL.approval] && picked) context.stamp({ range: sheet.getRange(sheet.grid.length, COL.status + 1) });
    return row;
  };
  const appCalls = () => world.calls.filter((c: any) => c.url.startsWith('https://app.test/'));
  const sent = () => appCalls().filter((c: any) => !c.url.includes('/media')).flatMap((c: any) => JSON.parse(c.options.payload).rows);
  const chunks = () => world.calls.filter((c: any) => c.url.startsWith('https://www.googleapis.com/'));
  return { world, context, sheet, add, sent, appCalls, chunks };
}

const link = (id: string) => `https://drive.google.com/file/d/${id}/view?usp=drive_link`;
const VIDEO = 'video_0123456789abcdefghij';
const video = (size: number): Record<string, DriveFile> => ({ [VIDEO]: { name: 'a.mp4', mimeType: 'video/mp4', size, modifiedTime: '2026-12-24T00:00:00Z' } });

test('mã sinh ra chạy được và không vỡ vì khoá có ký tự lạ', () => {
  assert.doesNotThrow(() => new vm.Script(buildPostSheetScript('https://app.test', 'a"b\n`${x}</script>\\')));
});

test('mọi lần gọi app đều kèm khoá ở header', () => {
  const t = setup();
  t.context.run();
  assert.ok(t.appCalls().length);
  for (const c of t.appCalls()) assert.equal(c.options.headers['x-post-sheet-secret'], 'key');
});

test('dòng mới được gán ID, dòng nhap chưa từng gửi thì không gửi', () => {
  const t = setup();
  const row = t.add(), empty = t.add({ content: '' });
  t.context.run();
  assert.equal(row[COL.id], 'uuid-1');
  assert.equal(empty[COL.id], '');
  assert.deepEqual(t.sent(), []);
  assert.equal(t.world.books['book-1'].getSheetByName('Nơi đăng').grid[1][0], 'Trang · Tour Việt');
});

test('dòng duyệt không tệp: gửi gọn rồi gửi đủ, ghi Đã hẹn', () => {
  const t = setup();
  const row = t.add({ status: 'duyet' });
  t.context.run();
  assert.equal(t.sent().length, 2);
  assert.equal('content' in t.sent()[0], false);
  assert.deepEqual(plain(t.sent()[1].targets), ['Trang · Tour Việt']);
  assert.equal(row[COL.result], 'Đã hẹn 28/12 19:00');
  assert.match(row[COL.approval], /^v/);
});

test('dòng chép trùng ID: dòng sau có ID mới, nhap, Kết quả trống', () => {
  const t = setup();
  t.add({ id: 'same', status: 'duyet' });
  const copy = t.add({ id: 'same', status: 'duyet', result: 'Đã hẹn 28/12 19:00', approval: 'vcu' });
  t.context.run();
  assert.equal(copy[COL.id], 'uuid-1');
  assert.deepEqual([copy[COL.status], copy[COL.result], copy[COL.approval]], ['nhap', '', '']);
  assert.deepEqual([...new Set(t.sent().map((r: any) => r.id))], ['same']);
});

test('sửa nội dung sau khi duyệt: về nhap, không gửi nội dung mới dưới trạng thái duyet', () => {
  const t = setup();
  const row = t.add({ status: 'duyet' });
  t.context.run();
  row[COL.content] = 'Người khác sửa';
  t.world.calls.length = 0;
  t.context.run();
  assert.deepEqual([row[COL.status], row[COL.result], row[COL.approval]], ['nhap', EDITED, '']);
  assert.deepEqual(t.sent().map((r: any) => [r.status, 'content' in r]), [['draft', false]]);
});

test('chủ chọn duyet là ghi mã duyệt ngay, sửa sau đó bị bắt dù chưa tới lượt chạy', () => {
  const t = setup();
  const row = t.add({ id: 'r1', status: 'duyet' });
  t.context.stamp({ range: t.sheet.getRange(2, COL.status + 1) });
  assert.match(row[COL.approval], /^v/);
  row[COL.content] = 'Sửa ngay sau khi duyệt';
  t.context.run();
  assert.equal(row[COL.status], 'nhap');
});

test('video 45MB gửi 3 khúc, Range nối tiếp', () => {
  const t = setup({ files: video(45 * MB) });
  const row = t.add({ status: 'duyet', files: link(VIDEO) });
  t.context.run();
  assert.deepEqual(t.chunks().map((c: any) => c.options.headers.Range), ['bytes=0-20971519', 'bytes=20971520-41943039', 'bytes=41943040-47185919']);
  assert.equal(row[COL.result], 'Đã hẹn 28/12 19:00');
});

test('app đã có 20MB thì khúc kế bắt đầu đúng ở đó', () => {
  const t = setup({ files: video(45 * MB) });
  t.world.offsets[VIDEO] = 20 * MB;
  t.add({ status: 'duyet', files: link(VIDEO) });
  t.context.run();
  assert.equal(t.chunks()[0].options.headers.Range, 'bytes=20971520-41943039');
  assert.equal(t.chunks().length, 2);
});

test('dòng bị đẩy xuống trong lúc gửi: Kết quả vẫn vào đúng ID', () => {
  const t = setup({ files: video(45 * MB) });
  const row = t.add({ status: 'duyet', files: link(VIDEO) });
  t.world.onChunk = () => { if (t.sheet.grid[1] === row) t.sheet.grid.splice(1, 0, ['other', '', 'Dòng chen', '', '', 'nhap', '', '']); };
  t.context.run();
  assert.equal(row[COL.result], 'Đã hẹn 28/12 19:00');
  assert.equal(t.sheet.grid[1][COL.result], '');
});

test('hết 4,5 phút thì dừng gửi, vẫn đồng bộ và ghi Đang tải', () => {
  const t = setup({ files: video(400 * MB), chunkSeconds: 60 });
  const row = t.add({ status: 'duyet', files: link(VIDEO) });
  t.context.run();
  assert.equal(t.chunks().length, 5);
  assert.equal(row[COL.result], 'Đang tải');
});

test('link thư mục báo lỗi ở dòng đó, dòng khác vẫn gửi', () => {
  const t = setup();
  const bad = t.add({ status: 'duyet', files: 'https://drive.google.com/drive/folders/abcdefghij0123456789xyz' });
  const gone = t.add({ status: 'duyet', files: link('mat_0123456789abcdefghij') });
  const good = t.add({ status: 'duyet' });
  t.context.run();
  assert.match(bad[COL.result], /^Lỗi: .*thư mục/);
  assert.match(gone[COL.result], /^Lỗi: Không đọc được tệp/);
  assert.equal(good[COL.result], 'Đã hẹn 28/12 19:00');
});

test('app trả 502: dòng duyet ghi App chưa trả lời, dòng Đã đăng giữ nguyên', () => {
  const t = setup({ appStatus: 502 });
  const waiting = t.add({ status: 'duyet' }), done = t.add({ status: 'duyet', result: 'Đã đăng https://fb/1' });
  t.context.run();
  assert.equal(waiting[COL.result], 'App chưa trả lời, sẽ thử lại');
  assert.equal(done[COL.result], 'Đã đăng https://fb/1');
});

test('đã đăng xong thì thôi gửi; đăng dở bị hoãn thì vẫn gửi để huỷ được', () => {
  const t = setup();
  t.add({ id: 'completed', status: 'duyet', result: 'Đã đăng (chờ nhóm duyệt)' });
  t.add({ id: 'do', status: 'huy', result: 'Đã đăng 1/2 nơi, tạm hoãn 1 nơi do chạm hạn mức an toàn.' });
  t.add({ id: 'huy-roi', status: 'huy', result: 'Đã huỷ' });
  t.context.run();
  assert.deepEqual(t.sent().map((r: any) => r.id), ['do']);
});

test('không lấy được khoá thì không gọi mạng', () => {
  const t = setup();
  t.add({ status: 'duyet' });
  t.world.locked = true;
  t.context.run();
  assert.equal(t.world.calls.length, 0);
});

test('cột bị đổi thì dừng, không ghi bậy', () => {
  const t = setup();
  t.add({ status: 'duyet' });
  t.sheet.grid[0].splice(1, 0, 'Cột mới');
  assert.throws(() => t.context.run(), /Cột trong Sheet đã bị đổi/);
  assert.equal(t.world.calls.length, 0);
});

test('install chạy hai lần: một Sheet, một thư mục, mỗi trigger một cái, khoá không nhân đôi', () => {
  const t = setup();
  const first = t.sheet.protections.length;
  t.context.install();
  assert.equal(Object.keys(t.world.books).length, 1);
  assert.equal(Object.keys(t.world.folders).length, 1);
  assert.deepEqual(plain(t.world.triggers), [{ fn: 'run', every: 5 }, { fn: 'stamp', onEdit: true }]);
  assert.equal(t.sheet.protections.length, first);
  assert.equal(first, 1, 'khoá cả trang, chừa B đến E');
  assert.equal(t.world.books['book-1'].getSheetByName('Nơi đăng').protections.length, 1);
  assert.deepEqual(t.sheet.hidden.slice(0, 1), [8]);
});

test('khoá cả trang Bài đăng, chỉ chừa cột B đến E: dòng mới thêm người khác không tự duyệt được', () => {
  const t = setup();
  assert.deepEqual(t.sheet.protections.map((p: any) => [p.where, plain(p.unprotected)]), [['sheet', ['B2:E']]]);
});

test('duyet mà không có xác nhận từ lúc chủ chọn thì không gửi', () => {
  const t = setup();
  const row = t.add({ status: 'duyet' }, false);
  t.context.run();
  assert.equal(row[COL.approval], '');
  assert.deepEqual(t.sent(), []);
  assert.match(row[COL.result], /chọn nhap rồi chọn lại duyet/);
  t.context.stamp({ range: t.sheet.getRange(2, COL.status + 1) });
  t.context.run();
  assert.equal(row[COL.result], 'Đã hẹn 28/12 19:00');
});

test('ảnh chèn thẳng vào ô thì báo lỗi, không hẹn bài thiếu ảnh', () => {
  const t = setup();
  t.sheet.images.add(`2:${COL.files + 1}`);
  const row = t.add({ status: 'duyet' });
  t.context.run();
  assert.match(row[COL.result], /^Lỗi: .*ảnh chèn/);
  assert.equal(t.sent().filter((r: any) => 'content' in r).length, 0);
});

test('chèn ảnh vào ô sau khi duyệt cũng là sửa nội dung', () => {
  const t = setup();
  const row = t.add({ status: 'duyet' });
  t.context.run();
  t.sheet.images.add(`2:${COL.files + 1}`);
  t.context.run();
  assert.equal(row[COL.result], EDITED);
});

test('xoá dòng đã hẹn thì app được báo huỷ, báo đúng một lần', () => {
  const t = setup();
  t.add({ id: 'xoa-toi', status: 'duyet' });
  t.context.run();
  t.sheet.grid.splice(1, 1);
  t.world.appStatus = 502;
  t.context.run();
  t.world.appStatus = 200;
  t.world.calls.length = 0;
  t.context.run();
  assert.deepEqual(t.sent().map((r: any) => [r.id, r.status]), [['xoa-toi', 'cancelled']]);
  t.world.calls.length = 0;
  t.context.run();
  assert.deepEqual(t.sent(), []);
});

test('bản chép đặt phía trên rồi sửa: dòng gốc giữ ID và kết quả', () => {
  const t = setup();
  const original = t.add({ id: 'original', status: 'duyet' });
  t.context.run();
  original[COL.result] = 'Đã đăng https://fb/1';
  const copy = [...original];
  copy[COL.content] = 'Bài mới';
  t.sheet.grid.splice(1, 0, copy);
  t.context.run();
  assert.deepEqual([original[COL.id], original[COL.status], original[COL.result]], ['original', 'duyet', 'Đã đăng https://fb/1']);
  assert.notEqual(copy[COL.id], 'original');
  assert.deepEqual([copy[COL.status], copy[COL.result], copy[COL.approval]], ['nhap', '', '']);
});

test('xoá dòng đang tải video: không hẹn lịch nữa và lượt sau vẫn báo huỷ', () => {
  const t = setup({ files: video(45 * MB) });
  t.add({ id: 'r1', status: 'duyet', files: link(VIDEO) });
  t.world.onChunk = () => { t.sheet.grid.splice(1, 1); t.world.onChunk = undefined; };
  t.context.run();
  assert.equal(t.sent().filter((r: any) => r.files !== undefined).length, 1, 'không gửi bản cũ lần nữa sau khi dòng đã xoá');
  t.world.calls.length = 0;
  t.context.run();
  assert.deepEqual(t.sent().map((r: any) => [r.id, r.status]), [['r1', 'cancelled']]);
  t.world.calls.length = 0;
  t.context.run();
  assert.deepEqual(t.sent(), [], 'app đã xác nhận huỷ thì bỏ ID');
});

const CHANGED = 'Tệp Drive đã đổi hoặc chưa khoá được phiên bản lúc duyệt, cần duyệt lại';
const replaced = (t: ReturnType<typeof setup>) => { t.world.files[VIDEO] = { ...t.world.files[VIDEO], modifiedTime: '2026-12-25T00:00:00Z' }; };

test('tệp Drive bị thay sau khi duyệt, giữ nguyên link: không tải, bắt duyệt lại; duyệt lại thì gửi mã mới', () => {
  const t = setup({ files: video(45 * MB) });
  const row = t.add({ status: 'duyet', files: link(VIDEO) });
  const first = row[COL.approval];
  replaced(t);
  t.context.run();
  assert.equal(t.chunks().length, 0);
  assert.equal(t.sent().filter((r: any) => 'content' in r).length, 0);
  assert.deepEqual([row[COL.status], row[COL.result], row[COL.approval]], ['nhap', CHANGED, '']);
  t.context.run();
  assert.equal(row[COL.result], CHANGED);
  row[COL.status] = 'duyet';
  t.context.stamp({ range: t.sheet.getRange(2, COL.status + 1) });
  assert.notEqual(row[COL.approval], first);
  t.world.calls.length = 0;
  t.context.run();
  assert.equal(t.sent()[0].rev, row[COL.approval]);
  assert.ok(row[COL.approval].length <= 100);
  assert.equal(row[COL.result], 'Đã hẹn 28/12 19:00');
});

test('tệp Drive bị thay giữa lúc tải: không gửi khúc của bản mới', () => {
  const t = setup({ files: video(45 * MB) });
  const row = t.add({ status: 'duyet', files: link(VIDEO) });
  t.world.onChunk = () => { replaced(t); t.world.onChunk = undefined; };
  t.context.run();
  assert.equal(t.appCalls().filter((c: any) => c.url.includes('/media')).length, 1);
  assert.match(row[COL.result], /^Lỗi: .*đã đổi trên Drive/);
});

test('huỷ bài đang đăng rồi xoá dòng: giữ ID tới khi app xác nhận huỷ', () => {
  const t = setup();
  const row = t.add({ id: 'r1', status: 'duyet' });
  t.context.run();
  row[COL.status] = 'huy';
  t.world.keep = true;
  t.context.run();
  t.sheet.grid.splice(1, 1);
  for (let turn = 0; turn < 2; turn++) {
    t.world.calls.length = 0;
    t.context.run();
    assert.deepEqual(t.sent().map((r: any) => [r.id, r.status]), [['r1', 'cancelled']]);
  }
  t.world.keep = false;
  t.context.run();
  t.world.calls.length = 0;
  t.context.run();
  assert.deepEqual(t.sent(), []);
});
