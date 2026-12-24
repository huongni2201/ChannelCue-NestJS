# Google Sheet → Lịch đăng Facebook — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Người khác soạn bài trong Google Sheet kèm link Drive, chủ duyệt, app tự lấy ảnh/video (tới 1GB), đăng Facebook đúng giờ và ghi kết quả về Sheet.

**Architecture:** Một Apps Script riêng của chủ chạy 5 phút một lần: gửi dòng về app, đọc Drive theo khúc 20MB và gửi về. Chat Hub giữ cửa công khai và khoá; Social giữ nghiệp vụ (lưu khúc, nối dòng với bài) và gắn hàm vào cửa đó qua `public-api.mts`. Bài đi qua `createPost`/`updatePost` và publisher có sẵn.

**Tech Stack:** Node 26, TypeScript strict, NestJS controller `@RawHandler`, `node:test`, playwright-core, React, Google Apps Script (V8) với Drive API v3. Không thêm dependency.

**Spec:** `docs/superpowers/specs/2026-12-24-post-sheet-design.md`

## Global Constraints

- Tệp: PNG, JPG, WEBP, MP4, MOV; tối đa `1024 ** 3` byte mỗi tệp, 10 tệp mỗi dòng. Khúc 20MB (`20 * 1024 * 1024`).
- Tối đa 500 dòng mỗi lần gọi, 50 nơi đăng mỗi dòng, 60.000 ký tự nội dung.
- Giờ trên Sheet: `dd/mm/yyyy hh:mm`, UTC+7. Quá giờ dưới 24 giờ thì đăng ngay, hơn thì lỗi.
- `Trạng thái`: `nhap`, `duyet`, `huy`. Bài chỉ được hẹn khi `duyet`.
- Khoá riêng `postSheetSecret`, gửi ở header `x-post-sheet-secret`, so bằng `crypto.timingSafeEqual` **trước khi đọc body**. Không dùng lại `sheetSecret`, không trả ra `publicConfig`, không ghi log.
- Script là dự án riêng (standalone). Không tạo script gắn trong Sheet.
- Lỗi cho người dùng bằng tiếng Việt, bắt đầu bằng `Lỗi: ` ở cột `Kết quả`.
- Test không mở Facebook, không gọi Google. Chạy: `npm run build` rồi `node --test test/<tệp>.test.mts`.
- Làm trong worktree riêng, nhánh `feat/post-sheet` (có phiên khác dùng chung checkout). Chỉ `git add` đúng tệp của task.
- Lúc viết kế hoạch, phiên khác đang sửa dở `social/browser.ts` và `chat-hub/bootstrap.mts`. Trước Task 1 và Task 6, xem phần đó đã vào `main` chưa; đã vào thì ghép `main` vào nhánh trước.

## Review Focus

1. **Nhân đôi dòng** (chủ chép cả dòng, trùng ID): dòng sau phải nhận ID mới và về `nhap`, không giành bài của dòng đầu → Task 5.
2. **Người khác chèn hoặc sắp xếp dòng trong lúc video đang gửi:** kết quả phải ghi theo ID, không theo số dòng cũ → Task 5.
3. **App nhận dòng nhưng câu trả lời bị mất, script gửi lại:** vẫn chỉ một bài → Task 3.
4. **Bài đã bị xoá hoặc đưa về nháp trong app:** lượt sau không được tự tạo lại hay tự hẹn lại → Task 3.
5. **Ổ đĩa gần đầy:** từ chối ngay từ khúc đầu với lỗi rõ, không để hỏng SQLite → Task 2.

## File Structure

| Tệp | Trách nhiệm |
|---|---|
| `backend/modules/social/social/sheet-media.ts` (mới) | Ghép khúc thành tệp trong `MEDIA_DIR` |
| `backend/modules/social/social/sheet-posts.ts` (mới) | Dòng Sheet ↔ bài đăng, danh sách nơi đăng |
| `backend/modules/chat-hub/http/controllers/webhooks.controller.mts` | Hai route công khai, kiểm khoá, giới hạn body |
| `backend/modules/chat-hub/http/controllers/post-sheet.controller.mts` (mới) | Route lấy mã script, chỉ mở trên máy này |
| `backend/modules/chat-hub/lib/post-sheet-script.mts` (mới) | Sinh mã Apps Script |
| `frontend/src/features/planner/sheet-panel.tsx` (mới) | Lấy mã và hướng dẫn cài |
| `social/posts.ts`, `social/browser.ts`, `http/static.ts` (trong `backend/modules/social/`) | Bài trỏ tới tệp trên đĩa thay vì base64 |
| `chat-hub/public-api.mts`, `config.mts`, `chat-hub.module.mts`, `http/nest/support.mts` | Nối cửa với nghiệp vụ |

---

### Task 0: Bản thử gửi video nặng (CỔNG DỪNG, cần chủ làm cùng)

Mã thử để trong scratchpad, không commit.

**Files:** `spike-receiver.mjs`, `spike-script.gs` trong scratchpad.

- [ ] **Step 1: Viết máy nhận.** `node:http` ở `127.0.0.1:8799`, `POST /?offset=<n>`: ghi body vào tệp tại đúng offset, trả `{ offset: <kế tiếp> }`, in số byte và giây mỗi khúc. `GET /md5` trả MD5 của tệp.
- [ ] **Step 2: Mở đường công khai tạm:** `cloudflared tunnel --url http://127.0.0.1:8799`.
- [ ] **Step 3: Chủ tạo dự án ở script.google.com,** bật Dịch vụ → Drive API, dán và chạy `spike`:

```javascript
const TARGET = "https://<tunnel>", FILE = "<id video 200MB trở lên>", CHUNK = 20 * 1024 * 1024;
function spike() {
  const meta = Drive.Files.get(FILE, { fields: "size,md5Checksum,mimeType", supportsAllDrives: true });
  const size = Number(meta.size), started = Date.now();
  for (let offset = 0; offset < size;) {
    const end = Math.min(offset + CHUNK, size) - 1;
    const part = UrlFetchApp.fetch(`https://www.googleapis.com/drive/v3/files/${FILE}?alt=media&supportsAllDrives=true`, {
      headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken(), Range: `bytes=${offset}-${end}` }, muteHttpExceptions: true });
    if (part.getResponseCode() !== 206) throw new Error(part.getResponseCode() + " " + part.getContentText().slice(0, 300));
    const sent = UrlFetchApp.fetch(`${TARGET}/?offset=${offset}`, { method: "post", contentType: "application/octet-stream", payload: part.getContent() });
    offset = JSON.parse(sent.getContentText()).offset;
    console.log(offset, "/", size, (Date.now() - started) / 1000 + "s");
  }
  console.log("md5 Drive:", meta.md5Checksum);
}
```

- [ ] **Step 4: So kết quả.** Đạt khi MD5 khớp và mỗi phút gửi được ít nhất 40MB. Ghi tốc độ đo được vào cuối spec.
- [ ] **Step 5: Quyết định.** Không đạt thì **DỪNG**, báo chủ, chuyển sang cách Google Drive trên máy tính. Đạt thì tắt tunnel, xoá mã thử, làm tiếp.

---

### Task 1: Bài đăng trỏ tới tệp trên đĩa

**Files:**
- Modify: `backend/modules/social/social/posts.ts` (kiểu `Post.media`, `clean`)
- Modify: `backend/modules/social/social/browser.ts` (`MediaFile`, `writeMediaFiles`)
- Modify: `backend/modules/social/social/publisher.ts:49` (kiểu `media`)
- Modify: `backend/modules/social/http/static.ts` (thêm `mov`)
- Modify: `frontend/src/features/planner/post-model.ts`, `composer/fields.tsx`, `composer/preview.tsx`
- Test: `test/post-media-file.test.mts`

**Interfaces:**
- Produces: phần tử media `{ name: string; type: string; dataUrl: string; url?: string }`, `url` dạng `/media/<tên>`.
- Produces: `export async function mediaPaths(media: MediaFile[]): Promise<string[]>` trong `browser.ts` (đổi tên từ `writeMediaFiles`, sửa ba chỗ gọi).
- Produces (frontend): `mediaSrc(m: Media): string` trong `post-model.ts`, trả `m.url || m.dataUrl`.

- [ ] **Step 1: Viết test.** Đặt `REVID_DATA_DIR` trước khi import như `test/publisher-guards.test.mts`; seed một account Facebook.

```typescript
test('bài giữ url tệp trên đĩa, bỏ url lạ', withTestDb(async () => {
  const good = createPost({ content: 'x', targets, media: [{ name: 'a.mp4', type: 'video/mp4', url: '/media/sheet-1.mp4' }] });
  assert.equal(good.media[0].url, '/media/sheet-1.mp4');
  assert.equal(good.media[0].dataUrl, '');
  const bad = createPost({ content: 'x', targets, media: [{ name: 'a', type: 'image/png', dataUrl: 'data:image/png;base64,AA==', url: '/media/../secret' }] });
  assert.equal('url' in bad.media[0], false);
}));
test('mediaPaths dùng thẳng tệp trên đĩa, không chép', async () => {
  writeFileSync(path.join(MEDIA_DIR, 'sheet-1.mp4'), 'v');
  assert.deepEqual(await mediaPaths([{ type: 'video/mp4', url: '/media/sheet-1.mp4' }]), [path.join(MEDIA_DIR, 'sheet-1.mp4')]);
});
test('mediaPaths báo rõ khi tệp đã bị xoá', async () => {
  await assert.rejects(mediaPaths([{ type: 'video/mp4', url: '/media/mat.mp4' }]), /tệp ảnh\/video đã bị xoá khỏi máy/);
});
test('mediaPaths vẫn nhận base64 cũ', async () => {
  const [file] = await mediaPaths([{ name: 'a.png', type: 'image/png', dataUrl: 'data:image/png;base64,QQ==' }]);
  assert.equal(readFileSync(file, 'utf8'), 'A');
});
```

- [ ] **Step 2: Chạy, thấy lỗi.** `npm run build` báo `mediaPaths` chưa có hoặc test FAIL.
- [ ] **Step 3: Sửa backend.** `clean` chỉ giữ `url` khớp `/^\/media\/[\w-][\w.-]*$/`. `mediaPaths` ghép `MEDIA_DIR` với `path.basename(url)`. `static.ts` nhận thêm `mov` với kiểu `video/quicktime`.
- [ ] **Step 4: Sửa frontend.** Thêm `url?: string` vào `Media`; `fields.tsx` và `preview.tsx` dùng `mediaSrc(m)` thay `m.dataUrl`. `postRequest` đã chép nguyên `media`, không cần sửa.
- [ ] **Step 5: Kiểm.** `npm run typecheck && npm run build && npm run build:frontend && node --test test/post-media-file.test.mts test/publisher-queue.test.mts test/publisher-guards.test.mts test/evergreen.test.mts test/frontend-data.test.mts` → PASS.
- [ ] **Step 6: Commit** `feat: let planner posts reference media files on disk`.

---

### Task 2: Ghép khúc thành tệp

**Files:**
- Create: `backend/modules/social/social/sheet-media.ts`
- Test: `test/sheet-media.test.mts`

**Interfaces:**
- Produces:

```typescript
export interface SheetFile { id: string; rev: string; size: number; type: string; name?: string }
export interface SheetProgress { done: boolean; offset: number }
export function checkSheetFile(input: unknown): SheetFile;              // ném lỗi tiếng Việt
export function sheetMediaName(f: SheetFile): string;                   // sheet-<20 ký tự hex>.<ext>
export function sheetMediaProgress(f: SheetFile): SheetProgress;
export function appendSheetChunk(f: SheetFile, offset: number, chunk: Buffer, freeBytes?: () => number): SheetProgress;
```

- [ ] **Step 1: Viết test.**

```typescript
const f = { id: 'drive_1', rev: '2026-12-24T00:00:00Z', size: 6, type: 'video/mp4' };
const file = () => path.join(MEDIA_DIR, sheetMediaName(f));
test('ghép đủ khúc mới có tệp', () => {
  assert.deepEqual(appendSheetChunk(f, 0, Buffer.from('abc')), { done: false, offset: 3 });
  assert.equal(existsSync(file()), false);
  assert.deepEqual(appendSheetChunk(f, 3, Buffer.from('def')), { done: true, offset: 6 });
  assert.equal(readFileSync(file(), 'utf8'), 'abcdef');
});
test('gửi lại khúc cũ hoặc sai offset không làm hỏng tệp', () => {
  const g = { ...f, id: 'drive_2' };
  appendSheetChunk(g, 0, Buffer.from('abc'));
  assert.deepEqual(appendSheetChunk(g, 0, Buffer.from('abc')), { done: false, offset: 3 });
  assert.deepEqual(appendSheetChunk(g, 5, Buffer.from('z')), { done: false, offset: 3 });
});
test('khúc vượt kích thước đã khai bị từ chối', () => {
  assert.throws(() => appendSheetChunk({ ...f, id: 'drive_3' }, 0, Buffer.alloc(7)), /lớn hơn kích thước/);
});
test('đổi rev hoặc size là tệp khác', () => {
  assert.notEqual(sheetMediaName(f), sheetMediaName({ ...f, rev: 'khac' }));
});
test('từ chối HEIC, tệp quá 1GB, id lạ', () => {
  assert.throws(() => checkSheetFile({ ...f, type: 'image/heif' }), /đổi sang JPG/);
  assert.throws(() => checkSheetFile({ ...f, size: 1024 ** 3 + 1 }), /1GB/);
  assert.throws(() => checkSheetFile({ ...f, id: '../x' }), /link Drive/);
});
test('ổ đĩa gần đầy thì dừng từ khúc đầu', () => {
  assert.throws(() => appendSheetChunk({ ...f, id: 'drive_4' }, 0, Buffer.from('a'), () => 1024 ** 3), /hết chỗ trống/);
});
```

- [ ] **Step 2: Chạy, thấy FAIL** vì chưa có module.
- [ ] **Step 3: Viết module.** Tên là SHA-1 của `id:rev:size`, 20 ký tự hex. Khúc dở nằm ở `<tên>.part`, đủ thì `renameSync`. Từ lúc đọc kích thước đến lúc ghi phải đồng bộ, không `await`, để hai request không chen nhau. Kiểm chỗ trống khi offset thật bằng 0: cần `size + 1024 ** 3`, mặc định đọc bằng `fs.statfsSync(MEDIA_DIR)`. `id` khớp `/^[\w-]{5,}$/`; `rev` dài tối đa 100.
- [ ] **Step 4: Chạy test** → PASS.
- [ ] **Step 5: Commit** `feat: assemble Drive uploads from chunks`.

---

### Task 3: Dòng Sheet thành bài đăng

**Files:**
- Create: `backend/modules/social/social/sheet-posts.ts`
- Test: `test/sheet-posts.test.mts`

**Interfaces:**
- Consumes: `createPost`, `updatePost`, `deletePost` (`posts.ts`); Task 1 `media.url`; Task 2 `checkSheetFile`, `sheetMediaName`, `sheetMediaProgress`.
- Produces:

```typescript
export interface SheetRow { id: string; status: string; rev: string; at?: string; content?: string; targets?: string[]; files?: SheetFile[] }
export interface RowReply { id: string; result: string; full?: true; need?: { fileId: string; offset: number }[] }
export function parseSheetTime(text: string): string | null;            // ISO; nhận "dd/mm/yyyy hh:mm" UTC+7 hoặc ISO
export function sheetTargets(): { label: string; target: { accountId: string; type: string; targetId: string; targetName: string } }[];
export async function syncSheetRows(rows: unknown, now?: number): Promise<{ targets: string[]; rows: RowReply[] }>;
```

- Lưu ở `getDb().postSheet: Record<rowId, { postId: string; applied: string }>`, `applied = "<status>:<rev>"`. Bài có `source: "sheet"`.

**Quy tắc cho từng dòng,** theo thứ tự (lỗi của một dòng không chặn dòng khác):

| Tình huống | Làm | `result` |
|---|---|---|
| Đã nối, bài không còn | không gì | `Lỗi: Bài đã bị xoá trong app. Muốn đăng lại thì thêm dòng mới.` |
| Đã nối, bài đang đăng, hoặc đã có đích `ok`/`pending`, hoặc `published`/`partial`/`failed` | không gì | theo bảng dưới |
| Đã nối, `applied` không đổi | không gì | theo bảng dưới |
| `duyet`, chưa có `files` (dòng gọn) | không gì | rỗng, `full: true` |
| `duyet`, thiếu tệp | trả `need` | `Đang tải <n>%` (tổng byte đã nhận / tổng byte) |
| `duyet`, đủ tệp | tạo hoặc sửa bài thành `scheduled`, ghi `applied` | `Đã hẹn dd/mm hh:mm` |
| Khác `duyet`, đã nối | sửa bài về `draft`, ghi `applied` | `huy` → `Đã huỷ`; còn lại → `Chưa duyệt` |
| Khác `duyet`, chưa nối | không gì | `huy` → `Đã huỷ`; còn lại rỗng |

| Trạng thái bài | `result` |
|---|---|
| `draft`, `review` | `huy` → `Đã huỷ`; `nhap` → `Chưa duyệt`; `duyet` → `Đang giữ trong app` |
| `scheduled` | `post.note` nếu có, không thì `Đã hẹn dd/mm hh:mm` |
| `publishing` | `Đang đăng` |
| `published` | `Đã đăng` + link nếu có; có đích `pending` thì thêm ` (chờ nhóm duyệt)` |
| `partial` | `Đăng một phần <được>/<tổng>: <lỗi đầu tiên>` |
| `failed` | `Lỗi: <lỗi đầu tiên>. Muốn đăng lại thì thêm dòng mới.` |

`format`: không tệp → `status`; có video → `video`; chỉ ảnh → `photo`.

Nhãn nơi đăng lấy từ `account.pagesCache?.pages` và `account.groupsCache?.groups` (không gọi mạng): `Trang cá nhân · Tên`, `Trang · Tên`, `Nhóm · Tên`. Trùng nhãn thì thêm ` (<account.label>)`, vẫn trùng thì thêm ` #<targetId>`.

- [ ] **Step 1: Viết test.** Seed account `a1` với một Trang `Tour Việt` (id `10`) và một nhóm `Phượt` (id `20`). Hàm dựng `row(patch)` mặc định: `{ id: 'r1', status: 'duyet', rev: 'v1', at: '28/12/2026 19:00', content: 'Chào', targets: ['Trang · Tour Việt'], files: [] }`; `now = Date.UTC(2026, 11, 24)`.

```typescript
test('giờ Việt Nam', () => {
  assert.equal(parseSheetTime('28/12/2026 19:00'), '2026-12-28T12:00:00.000Z');
  for (const bad of ['', '32/13/2026 10:00', '28/12/2026 25:00', 'mai']) assert.equal(parseSheetTime(bad), null);
});
test('dòng duyệt gửi hai lần chỉ có một bài', async () => {
  const first = await syncSheetRows([row()], now), second = await syncSheetRows([row()], now);
  assert.equal(posts().length, 1);
  assert.equal(posts()[0].status, 'scheduled');
  assert.equal(first.rows[0].result, 'Đã hẹn 28/12 19:00');
  assert.deepEqual(second.rows, first.rows);
});
test('nhap không tạo bài', async () => { await syncSheetRows([row({ status: 'nhap' })], now); assert.equal(posts().length, 0); });
test('dòng gọn chưa nối thì đòi gửi đủ', async () => {
  const { rows } = await syncSheetRows([{ id: 'r1', status: 'duyet', rev: 'v1' }], now);
  assert.equal(rows[0].full, true);
});
test('thiếu video thì chưa tạo bài, đủ video thì tạo', async () => {
  const files = [{ id: 'drive_1', rev: '1', size: 10, type: 'video/mp4', name: 'a.mp4' }];
  appendSheetChunk(files[0], 0, Buffer.alloc(4));
  const wait = await syncSheetRows([row({ files })], now);
  assert.deepEqual(wait.rows[0], { id: 'r1', result: 'Đang tải 40%', need: [{ fileId: 'drive_1', offset: 4 }] });
  assert.equal(posts().length, 0);
  appendSheetChunk(files[0], 4, Buffer.alloc(6));
  await syncSheetRows([row({ files })], now);
  assert.equal(posts()[0].format, 'video');
  assert.equal(posts()[0].media[0].url, '/media/' + sheetMediaName(files[0]));
});
test('huỷ trước giờ đăng thì bài về nháp; duyệt lại bản mới thì hẹn lại đúng bài đó', async () => {
  await syncSheetRows([row()], now);
  assert.equal((await syncSheetRows([row({ status: 'huy' })], now)).rows[0].result, 'Đã huỷ');
  assert.equal(posts()[0].status, 'draft');
  await syncSheetRows([row({ rev: 'v2', content: 'Mới' })], now);
  assert.equal(posts().length, 1);
  assert.equal(posts()[0].content, 'Mới');
  assert.equal(posts()[0].status, 'scheduled');
});
test('chủ đưa bài về nháp trong app: lượt sau không tự hẹn lại', async () => {
  await syncSheetRows([row()], now); updatePost(posts()[0].id, { status: 'draft' });
  assert.equal((await syncSheetRows([row()], now)).rows[0].result, 'Đang giữ trong app');
  assert.equal(posts()[0].status, 'draft');
});
test('bài bị xoá trong app: không tạo lại, kể cả khi dòng đổi', async () => {
  await syncSheetRows([row()], now); deletePost(posts()[0].id);
  assert.match((await syncSheetRows([row({ rev: 'v2' })], now)).rows[0].result, /^Lỗi: Bài đã bị xoá trong app/);
  assert.equal(posts().length, 0);
});
test('bài đã đăng: sửa dòng không đổi bài', async () => {
  await syncSheetRows([row()], now);
  Object.assign(posts()[0], { status: 'published', results: { 'a1:page:10': { status: 'ok', url: 'https://fb/1' } } });
  assert.equal((await syncSheetRows([row({ rev: 'v2', content: 'Khác' })], now)).rows[0].result, 'Đã đăng https://fb/1');
  assert.equal(posts()[0].content, 'Chào');
});
test('một dòng lỗi không chặn dòng khác', async () => {
  const { rows } = await syncSheetRows([row({ targets: ['Trang · Lạ'] }), row({ id: 'r2' })], now);
  assert.equal(rows[0].result, 'Lỗi: Không thấy nơi đăng "Trang · Lạ". Chép đúng tên ở tab Nơi đăng.');
  assert.equal(rows[1].result, 'Đã hẹn 28/12 19:00');
});
test('quá giờ 2 tiếng vẫn hẹn, quá 2 ngày thì lỗi', async () => {
  const ok = await syncSheetRows([row({ at: '24/12/2026 05:00' })], now);
  assert.match(ok.rows[0].result, /^Đã hẹn/);
  const old = await syncSheetRows([row({ id: 'r2', at: '22/12/2026 05:00' })], now);
  assert.match(old.rows[0].result, /^Lỗi: Giờ đăng đã qua hơn 1 ngày/);
});
test('nơi đăng trùng tên thì phân biệt được', () => {
  // seed thêm account a2, label "Nick 2", cũng có Trang "Tour Việt" id 11
  assert.equal(new Set(sheetTargets().map((t) => t.label)).size, sheetTargets().length);
});
```

- [ ] **Step 2: Chạy, thấy FAIL.**
- [ ] **Step 3: Viết module.** Kiểm mảng ≤ 500 dòng và từng trường bằng `unknown`. Tạo bài và ghi `postSheet` trong cùng một đoạn không có `await`. Gọi `await flushDb()` trước khi trả về, để bản trả lời chỉ đi khi đã lưu.
- [ ] **Step 4: Chạy test** → PASS. Chạy thêm `test/evergreen.test.mts`, `test/publisher-queue.test.mts`.
- [ ] **Step 5: Commit** `feat: turn approved sheet rows into planner posts`.

---

### Task 4: Cửa công khai

**Files:**
- Modify: `backend/modules/chat-hub/http/controllers/webhooks.controller.mts`, `public-api.mts`, `config.mts`, `http/nest/support.mts:17` (`OPEN_PATH`)
- Modify: `backend/modules/social/queue/boot.ts` (gắn hàm trong `boot`, gỡ trong `shutdown`)
- Test: `test/post-sheet-http.test.mts`, `test/chat-hub-config.test.mts`

**Interfaces:**
- Consumes: `syncSheetRows` (Task 3); `checkSheetFile`, `appendSheetChunk` (Task 2).
- Produces trong `public-api.mts`:

```typescript
export interface PostSheet {
  sync(rows: unknown): Promise<unknown>;
  chunk(file: unknown, offset: number, data: Buffer): unknown;
}
export function bindPostSheet(handlers: PostSheet): () => void;   // trả hàm gỡ, theo mẫu bindKnowledge
export function postSheet(): PostSheet | undefined;
```

- Produces HTTP:
  - `POST /webhook/post-sheet` body `{ rows }` ≤ 10MB → `{ targets, rows }`
  - `POST /webhook/post-sheet/media?id&rev&size&type&offset` body thô ≤ 21MB → `{ done, offset }`
  - Sai khoá 403 `{ loi: "sai mã" }`; Social chưa sẵn sàng 503; đầu vào sai 400 `{ loi }`.

- [ ] **Step 1: Viết test** bằng `startMainServer(schema, { postSheetSecret: 'khoa-thu' })`, gửi kèm `x-forwarded-for: 1.2.3.4` để giả đường hầm.

```typescript
assert.equal((await send('/webhook/post-sheet', '{"rows":[]}', 'sai')).status, 403);
assert.equal((await send('/webhook/post-sheet/media?id=drive_1', 'x', 'sai')).status, 403);
const ok = await send('/webhook/post-sheet', '{"rows":[]}', 'khoa-thu');
assert.equal(ok.status, 200);
assert.deepEqual(await ok.json(), { targets: [], rows: [] });
const media = '/webhook/post-sheet/media?id=drive_1&rev=1&size=6&type=video%2Fmp4&offset=';
assert.deepEqual(await (await send(media + 0, 'abc', 'khoa-thu')).json(), { done: false, offset: 3 });
assert.deepEqual(await (await send(media + 3, 'def', 'khoa-thu')).json(), { done: true, offset: 6 });
assert.equal((await send('/webhook/post-sheet', 'hỏng', 'khoa-thu')).status, 400);
```

  Trong `chat-hub-config.test.mts`: `postSheetSecret` tự sinh, khác `sheetSecret`, giữ nguyên khi mở lại, và `publicConfig(...).postSheetSecret === undefined`.

- [ ] **Step 2: Chạy, thấy FAIL.**
- [ ] **Step 3: Viết hai route và nối dây.** `OPEN_PATH` thêm nhánh `post-sheet(\/media)?`. `config.mts` sinh khoá như `sheetSecret`, không đọc từ `.env`. `boot.ts` gắn `{ sync: syncSheetRows, chunk: (f, o, d) => appendSheetChunk(checkSheetFile(f), o, d) }`.
- [ ] **Step 4: Chạy** `node --test test/post-sheet-http.test.mts test/chat-hub-config.test.mts test/chat-hub-server-characterization.test.mts` → PASS. Route cũ `/api/sheet-sync/posts` vẫn phải 404.
- [ ] **Step 5: Commit** `feat: add public endpoint for the posting sheet`.

---

### Task 5: Mã Apps Script

**Files:**
- Create: `backend/modules/chat-hub/lib/post-sheet-script.mts`, `backend/modules/chat-hub/http/controllers/post-sheet.controller.mts`
- Modify: `backend/modules/chat-hub/chat-hub.module.mts` (đăng ký trước `FallbackController`)
- Test: `test/post-sheet-script.test.mts`, `test/post-sheet-http.test.mts`

**Interfaces:**
- Consumes: hợp đồng HTTP của Task 4.
- Produces: `buildPostSheetScript(origin: string, secret: string): string`. Script có hai hàm công khai `install()` và `run()`.
- Produces HTTP: `GET /chat-hub/api/post-sheet/script` → `{ script, temporary }`, dùng `@ChatHubController()` và `@Access("public")` nên đường hầm nhận 404.
- `temporary` là `true` khi `BACKEND_URL` không có. Chưa có `tunnel.origin` thì route trả 400 như `sheet-script` cũ.

**`install()`** chạy lại nhiều lần vẫn an toàn:
- Tạo Sheet `Lịch đăng bài ChannelCue` và thư mục Drive `Ảnh, video bài đăng`, lưu ID vào `ScriptProperties`; có rồi thì dùng lại.
- Đặt múi giờ `Asia/Ho_Chi_Minh`, locale `vi_VN`; tiêu đề đúng thứ tự trong spec; cột giờ dạng `dd/MM/yyyy HH:mm`; danh sách chọn cho `Trạng thái` và `Nơi đăng` (nơi đăng cho phép gõ tay để ghi nhiều dòng); ẩn cột `Mã duyệt`.
- Khoá ID, Trạng thái, Kết quả, Mã duyệt và cả tab `Nơi đăng` theo mẫu `protect()` → `addEditor(me)` → `removeEditors(getEditors())` → tắt `domainEdit`. Xoá khoá cũ trước khi đặt lại.
- Xoá trigger cũ của dự án, đặt `run` mỗi 5 phút, in link Sheet và link thư mục.

**`run()`:**
- `LockService.getScriptLock().tryLock(0)`; không lấy được thì thoát.
- Dòng có nội dung hoặc tệp mà thiếu ID → gán UUID. ID trùng → dòng sau nhận UUID mới, `nhap`, xoá `Kết quả` và `Mã duyệt`.
- `rev` = SHA-256 của giờ, nội dung, link, nơi đăng. Dòng `duyet`: `Mã duyệt` trống → ghi `rev`; khác `rev` → `nhap`, xoá `Mã duyệt`, `Kết quả` = `Đã sửa sau khi duyệt, cần duyệt lại`. Dòng không `duyet` → xoá `Mã duyệt`.
- Đọc bằng `getDisplayValues()`, nên giờ gửi đi đúng chữ `dd/MM/yyyy HH:mm` đang hiện.
- Gửi dòng `duyet`, `huy`, và `nhap` đã có `Kết quả`; bỏ dòng có `Kết quả` bắt đầu bằng `Đã đăng`. Lần đầu gửi gọn; dòng nào app trả `full` thì đọc tệp bằng `Drive.Files.get` (`fields: "id,name,mimeType,size,modifiedTime"`, `supportsAllDrives: true`) và gửi đủ; `rev` của tệp là `modifiedTime`.
- Link thư mục hoặc tệp không đọc được → `Lỗi: …` ở đúng dòng đó, các dòng khác vẫn chạy.
- Gửi khúc theo `need`, luôn dùng `offset` app trả về; dừng nhận khúc mới sau 4,5 phút. Cuối lượt đồng bộ lần nữa.
- Ghi `Kết quả` bằng cách đọc lại cột ID ngay trước khi ghi. `Kết quả` rỗng thì không ghi. Dòng `nhap` đang có câu "Đã sửa sau khi duyệt…" thì giữ nguyên.
- App không trả lời hoặc trả mã khác 200 → dòng `duyet` chưa đăng ghi `App chưa trả lời, sẽ thử lại`.
- Cập nhật tab `Nơi đăng` khi danh sách đổi.

- [ ] **Step 1: Viết test.** Chạy chuỗi sinh ra trong `node:vm` với đối tượng Google giả: Sheet là mảng hai chiều, `UrlFetchApp.fetch` ghi lại lời gọi và trả theo kịch bản.

```typescript
test('mã sinh ra chạy được và không vỡ vì khoá có ký tự lạ');            // vm.Script không ném với secret `a"b\n</script>`
test('dòng mới được gán ID, dòng nhap chưa từng gửi thì không gửi');
test('dòng chép trùng ID: dòng sau có ID mới, nhap, Kết quả trống');
test('sửa nội dung sau khi duyệt: về nhap, không gửi nội dung mới dưới trạng thái duyet');
test('video 45MB gửi 3 khúc, Range nối tiếp: 0-20971519, 20971520-41943039, 41943040-47185919');
test('app trả offset 20971520 thì khúc kế bắt đầu đúng ở đó');
test('dòng bị đẩy xuống trong lúc gửi: Kết quả vẫn vào đúng ID');
test('hết 4,5 phút thì dừng gửi, vẫn đồng bộ và ghi Đang tải');
test('link thư mục báo lỗi ở dòng đó, dòng khác vẫn gửi');
test('app trả 502: dòng duyet ghi App chưa trả lời, dòng Đã đăng giữ nguyên');
test('không lấy được khoá thì không gọi mạng');
test('install chạy hai lần: một Sheet, một thư mục, một trigger');
```

  Thêm vào `post-sheet-http.test.mts`, vì mã chứa khoá và không được ra Internet:

```typescript
assert.equal((await fetch(base + '/chat-hub/api/post-sheet/script', { headers: { 'x-forwarded-for': '1.2.3.4' } })).status, 404);
```

  Mỗi test khẳng định trên mảng hai chiều và danh sách lời gọi, đúng giá trị nêu trong tên.

- [ ] **Step 2: Chạy, thấy FAIL.**
- [ ] **Step 3: Viết script và route.** Chèn `origin`, `secret` bằng `JSON.stringify`. Phần đọc khúc Drive dùng lại đoạn đã chạy đúng ở Task 0. Lấy ID từ link bằng `/\/d\/([\w-]{20,})/` hoặc `[?&]id=`; link chứa `/folders/` là lỗi.
- [ ] **Step 4: Chạy** `node --test test/post-sheet-script.test.mts test/post-sheet-http.test.mts` → PASS.
- [ ] **Step 5: Commit** `feat: generate the Apps Script for the posting sheet`.

---

### Task 6: Chờ Facebook nhận xong video nặng

**Files:**
- Modify: `backend/modules/social/social/browser.ts` (`createPost`, `submitComposer`)
- Test: `test/browser-upload-wait.test.mts`

**Interfaces:**
- Consumes: `mediaPaths` (Task 1).
- Produces:

```typescript
export function uploadWaitMs(bytes: number): number;   // 1 giây mỗi 200KB (204800 byte), không dưới 90 giây, không quá 30 phút
export async function waitUntilEnabled(button: { getAttribute(name: string): Promise<string | null> }, ms: number, pause?: (ms: number) => Promise<void>): Promise<void>;
```

- [ ] **Step 1: Viết test.**

```typescript
assert.equal(uploadWaitMs(0), 90_000);
assert.equal(uploadWaitMs(100 * 1024 * 1024), 512_000);
assert.equal(uploadWaitMs(1024 ** 3), 30 * 60_000);
// nút mờ 3 lần rồi sáng: chờ đúng 3 nhịp; nút mờ mãi: ném lỗi
await assert.rejects(waitUntilEnabled(alwaysDisabled, 5_000, async () => {}), /Facebook chưa nhận xong ảnh\/video/);
```

- [ ] **Step 2: Chạy, thấy FAIL.**
- [ ] **Step 3: Sửa.** Có media thì chờ nút Đăng sáng trước khi bấm (kể cả `dryRun`). `submitComposer` nhận thời gian chờ thay cho 90 giây cứng; bài không media giữ 90 giây. Đếm thời gian theo số nhịp 2 giây để test không cần đồng hồ thật.
- [ ] **Step 4: Chạy test** cùng `test/publisher-queue.test.mts` → PASS.
- [ ] **Step 5: Commit** `fix: wait for large uploads before posting to Facebook`.

---

### Task 7: Màn hình cài đặt và tài liệu

**Files:**
- Create: `frontend/src/features/planner/sheet-panel.tsx`
- Modify: `frontend/src/features/planner/calendar.tsx:201` (nút `Google Sheet` cạnh `Kho Evergreen`), `frontend/src/features/chat-hub/api.ts`
- Modify: `docs/architecture.md`, `backend/modules/social/AGENTS.md`, `backend/modules/chat-hub/GUIDE.md`, `backend/modules/chat-hub/GLOSSARY.md`
- Build: `frontend/build/index.html`

**Interfaces:**
- Consumes: `GET /chat-hub/api/post-sheet/script`.
- Produces: `api.postSheet.script(): Promise<{ script: string; temporary: boolean }>`, component `SheetPanel({ onClose })`.

- [ ] **Step 1: Làm bảng** theo mẫu `EvergreenPanel`: nút **Sao chép mã** và các bước sau.
  1. Mở script.google.com, tạo dự án mới, dán mã.
  2. Bên trái, chọn Dịch vụ → thêm **Drive API**.
  3. Chọn hàm `install`, bấm Chạy, cho phép quyền.
  4. Mở hai link hiện ở nhật ký; chia sẻ Sheet và thư mục cho người soạn bài.
  5. **Không chia sẻ dự án script** (mã có khoá của app).
- [ ] **Step 2: Cảnh báo khi `temporary`:** `Địa chỉ app là tạm, đổi sau mỗi lần khởi động. Đặt BACKEND_URL trước khi dùng Sheet.` Lỗi tải mã thì hiện lỗi và nút Thử lại.
- [ ] **Step 3: Cập nhật tài liệu:** đường đi, khoá riêng, lý do script không gắn trong Sheet, tệp `sheet-*` trong `media/`, ý nghĩa cột.
- [ ] **Step 4: Kiểm giao diện** bằng dữ liệu tạm ở 375px và desktop: mở bảng, sao chép, trạng thái lỗi.
- [ ] **Step 5: Chạy `npm test`** trong worktree → toàn bộ PASS. Xem lại diff của `frontend/build/index.html`.
- [ ] **Step 6: Commit** `feat: add Google Sheet setup to the planner`.

---

### Task 8: Chạy thật từ đầu đến cuối (cần chủ)

- [ ] **Step 1: Xin phép chủ** trước khi đăng: Trang hoặc nhóm nào, nội dung gì. Chưa có phép thì chỉ làm Step 2 và 3.
- [ ] **Step 2: Không đăng.** Chủ cài script, thêm một dòng có ảnh và một dòng có video 200MB trở lên, hẹn ngày mai. Đạt khi hai dòng hiện `Đã hẹn` và bài mở được trong Lịch đăng.
- [ ] **Step 3: Kiểm quyền.** Dùng tài khoản Google thứ hai có quyền sửa: không sửa được `Trạng thái`, không thấy script. Người đó sửa nội dung dòng đã duyệt → dòng về `nhap`, bài trong app về nháp. Sau đó đặt `huy` cả hai dòng.
- [ ] **Step 4: Đăng thật** (khi đã được phép) một bài video nặng. Đạt khi bài lên đúng một lần và Sheet hiện `Đã đăng`.
- [ ] **Step 5: Ghi lại** thời gian từng bước vào spec, báo chủ phần nào chưa kiểm.
- [ ] **Step 6:** Dùng superpowers:finishing-a-development-branch để ghép nhánh. Không tự push.
