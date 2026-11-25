# Đăng TikTok qua Buffer + Lịch đăng bài ↔ Google Sheet (n8n) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** TikTok đăng qua Buffer API thay cho Chrome tự động; "Lịch đăng bài" đồng bộ 2 chiều với Google Sheet (mỗi tab một nền tảng) qua n8n, media từ Drive chuyển lên Cloudflare R2.

**Architecture:** Backend chat-hub giữ dữ liệu gốc (`taiLieu`, thư mục "Lịch đăng bài") và lịch đăng; thêm kênh `bf` (Buffer) vào `post-channels`. Một module ánh xạ thuần (`sheet-sync.mts`) chuyển bài ↔ dòng Sheet; API `POST /api/sheet-sync/posts` nhận dòng từ n8n; một nhịp gửi thay đổi ra n8n bằng con trỏ `erp.changesSince`. n8n lo Google Sheets, Drive → R2.

**Tech Stack:** Node + TypeScript (`.mts`), NestJS controllers (`@RawHandler`), `node:test`, axios wrapper `lib/http.mjs`, Buffer GraphQL API, n8n tự host, Cloudflare R2.

**Spec:** `docs/superpowers/specs/2026-11-25-tiktok-buffer-n8n-sheet-design.md`

## Global Constraints

- Buffer: `POST https://api.buffer.com`, header `Authorization: Bearer <dangBai.bufferKey>`, body GraphQL. Media là URL trong `assets`; Buffer tự tải file lúc đăng.
- URL media phải: `https://`, trỏ thẳng file, không redirect, không cần đăng nhập, không presigned, và bắt đầu bằng `dangBai.sheetSync.mediaBase`.
- Mã kênh Buffer: `"bf:<buffer channel id>"`. Cấu hình: `dangBai.bufferKey: string`, `dangBai.buffer: { id, ten, service }[]`.
- Cấu hình sync: `dangBai.sheetSync = { webhook: string, mediaBase: string, seq: number }`. Secret dùng lại `config.sheetSecret`, header `x-sheet-secret`, so `crypto.timingSafeEqual`.
- Nguồn ghi từ Sheet: `erp.writeMany(..., "sheet-sync")`. Nhịp gửi ra bỏ qua mọi bản ghi `nguon === "sheet-sync"`.
- Giờ trên Sheet: `dd/mm/yyyy hh:mm`, giờ Việt Nam (UTC+7), không DST.
- Tên tab Sheet = `loai` kênh: `tiktok`, `facebook`, `instagram`, `threads`, `telegram`, `wordpress`.
- Trạng thái dòng: `nhap | duyet | huy | cho | da-dang | loi`. Từ Sheet chỉ nhận `nhap | duyet | huy`.
- Không lộ `bufferKey`, khoá R2, khoá Google ra Sheet/log/response. `config.mts:48` đã che `dangBai` khi trả cấu hình — giữ nguyên.
- Thông báo lỗi cho người dùng bằng tiếng Việt như các kênh hiện có.
- Chạy test: `npm run build && node --test test/<file>.test.mts` (test import từ `apps/chat-hub/dist`).

## Review Focus

1. **Vòng lặp sync:** n8n ghi dòng (W2) → trigger W1 gửi lại cùng `updatedAt` → backend phải bỏ qua, không ghi, không gửi ra lần nữa. → test ở Task 3 (`applyRow` cùng `updatedAt` hai lần) và Task 5 (bỏ `nguon: "sheet-sync"`).
2. **Sửa dòng đã đăng:** đổi `noiDung`/`luc`/media ở tab mà kênh đã có `ketQua[ma].id` → không đổi bài, không đăng lại; chỉ `huy` được nhận. → test Task 3.
3. **Giờ Việt Nam:** `"05/12/2026 19:00"` phải thành `Date.UTC(2026, 11, 5, 12, 0)`; chuỗi sai (`"32/13/2026 25:00"`, `""`) bị từ chối, không thành NaN. → test Task 3.
4. **Link Drive dán thẳng vào `mediaR2`** hoặc link ngoài `mediaBase` → từ chối dòng với lỗi rõ. → test Task 3.
5. **n8n sập / webhook trả 500:** con trỏ `seq` không tiến, nhịp sau gửi lại đủ. → test Task 5.

---

### Task 0: Bản thử Buffer + R2 + n8n (thủ công, không code sản phẩm)

**Files:**
- Create: `docs/superpowers/specs/2026-11-25-buffer-api-notes.md`

**Interfaces:**
- Produces: văn bản GraphQL chính xác (query danh sách channel, mutation tạo post có video, query trạng thái post) mà Task 1–2 chép vào code; thời gian trễ trigger n8n.

- [ ] **Step 1:** Tạo bucket R2 `channelcue-media`, gắn tên miền con `media.<tên miền>`, tắt Bot Fight Mode / WAF challenge cho tên miền đó. Up một mp4 9:16 ≤ 60s. Mở URL trong cửa sổ ẩn danh → tải được, không redirect (`curl -sI <url>` trả `200`, `content-type: video/mp4`).
- [ ] **Step 2:** Lấy khoá API Buffer, nối 1 tài khoản TikTok trong Buffer. Theo https://developers.buffer.com/reference.md gọi query danh sách channel → ghi lại query + id channel TikTok.
- [ ] **Step 3:** Gọi mutation tạo post TikTok, `assets` = video URL R2, đăng ngay. Ghi lại: mutation, response, thời gian tới khi video lên TikTok, query lấy trạng thái + link post.
- [ ] **Step 4:** Lặp Step 3 với URL `r2.dev` (không phải tên miền riêng) và với link Google Drive → ghi lỗi trả về.
- [ ] **Step 5:** Trong n8n tạo Google Sheets Trigger `rowUpdated` trên một sheet thử, sửa một ô → ghi thời gian tới khi trigger chạy.
- [ ] **Step 6:** Ghi tất cả vào `buffer-api-notes.md`. **Nếu Step 3 thất bại vì xác minh tên miền → DỪNG plan, báo chủ.**
- [ ] **Step 7: Commit**

```bash
git add docs/superpowers/specs/2026-11-25-buffer-api-notes.md
git commit -m "docs: ghi chú bản thử Buffer API + R2 cho TikTok"
```

---

### Task 1: Kênh Buffer trong post-channels

**Files:**
- Modify: `apps/chat-hub/domain/post-channels.mts` (types dòng 15–21, `posting()` dòng 35–38, `kinds` dòng 175–189)
- Modify: `apps/chat-hub/lib/browser.mts:117` (dùng `media[0]` khi có)
- Test: `test/chat-hub-post-channels.test.mts`

**Interfaces:**
- Produces:
  - `PostBody = { noiDung: string; anh?: string; media?: string[] }`; helper `mediaOf(b: PostBody): string[]` = `b.media?.length ? b.media : b.anh ? [b.anh] : []` (export).
  - `PublishResult` thêm `cho?: boolean` (đã gửi, chờ nền tảng xử lý).
  - `Posting` thêm `buffer: any[]`.
  - `find(id)` trả thêm `status?(postId: string): Promise<PublishResult>` (chỉ kênh `bf` có).
  - Nối kênh: `POST /api/post-channels { loai: "buffer", key }`.

- [ ] **Step 1: Viết test thất bại**

```ts
test('post-channels: nối Buffer lưu khoá + các channel, publish gửi video R2 và trả { id, cho }', async () => {
  const { call, cfg, postChannels } = setup();
  const calls: any[] = [];
  const original = http.post;
  http.post = async (url: string, body: any, opts: any) => {
    calls.push({ url, body, auth: opts?.headers?.Authorization });
    if (/channels/i.test(body.query)) return { status: 200, data: { data: { channels: [{ id: 'c1', name: 'shop.tt', service: 'tiktok' }] } } };
    return { status: 200, data: { data: { createPost: { post: { id: 'p9' } } } } };
  };
  try {
    assert.equal((await call({ loai: 'buffer', key: 'BK' })).status, 200);
    assert.equal(cfg.dangBai.bufferKey, 'BK');
    assert.deepEqual(cfg.dangBai.buffer, [{ id: 'c1', ten: 'shop.tt', service: 'tiktok' }]);
    assert.deepEqual(postChannels.list().find((k: any) => k.ma === 'bf:c1'), { ma: 'bf:c1', ten: 'shop.tt', loai: 'tiktok', prompt: '' });
    const r = await postChannels.find('bf:c1').publish({ noiDung: 'hi', media: ['https://media.x.vn/a.mp4'] });
    assert.deepEqual(r, { id: 'p9', cho: true });
    assert.equal(calls.at(-1).url, 'https://api.buffer.com');
    assert.equal(calls.at(-1).auth, 'Bearer BK');
    assert.match(JSON.stringify(calls.at(-1).body.variables), /c1.*https:\/\/media\.x\.vn\/a\.mp4|https:\/\/media\.x\.vn\/a\.mp4.*c1/);
  } finally { http.post = original; }
});

test('post-channels: Buffer thiếu khoá / khoá sai / TikTok không có video trả lỗi tiếng Việt', async () => {
  const { call, postChannels } = setup({ dangBai: { bufferKey: 'BK', buffer: [{ id: 'c1', ten: 'tt', service: 'tiktok' }] } });
  assert.equal((await call({ loai: 'buffer' })).body.loi, 'Cần khoá API Buffer.');
  assert.deepEqual(await postChannels.find('bf:c1').publish({ noiDung: 'x' }), { loi: 'TikTok bắt buộc có video — dán link video cho bài này' });
  const original = http.post;
  http.post = async () => ({ status: 200, data: { errors: [{ message: 'Unauthorized' }] } });
  try { assert.equal((await call({ loai: 'buffer', key: 'bad' })).body.loi, 'Buffer từ chối khoá: Unauthorized'); }
  finally { http.post = original; }
});
```

- [ ] **Step 2:** Run `npm --prefix apps/chat-hub run build && node --test test/chat-hub-post-channels.test.mts` → FAIL ("Loại kênh không hỗ trợ.").
- [ ] **Step 3: Implement** trong `post-channels.mts`:
  - `bufferGql(key: string, query: string, variables: object): Promise<any>` — `http.post("https://api.buffer.com", { query, variables }, { timeout: 60e3, headers: { Authorization: "Bearer " + key } })`; trả `data` hoặc ném `Error(errors[0].message)`.
  - `connectBuffer(m, p: Posting)`: `key = clip(m.key, 200)` (dùng `keepIfMasked(key, getConfig().dangBai?.bufferKey)`); thiếu → `"Cần khoá API Buffer."`; lỗi → `"Buffer từ chối khoá: " + message`; lưu `p.bufferKey`, `p.buffer = channels.map(({id,name,service}) => ({ id, ten: name, service }))`; `patchConfig({ dangBai: p })`.
  - `postBuffer(t, b)`: `service === "tiktok"` và không có media video (`/\.(mp4|mov|webm|m4v)(\?|$)/i`) → `{ loi: "TikTok bắt buộc có video — dán link video cho bài này" }`; gọi mutation từ Task 0 notes với `channelId: t.id`, text `b.noiDung.slice(0, 2200)`, assets từ `mediaOf(b)`; trả `{ id, cho: true }` / `{ loi }`.
  - `statusBuffer(t, postId)`: query trạng thái từ Task 0 notes → `{ id, link }` khi đã đăng, `{ id, cho: true }` khi chưa, `{ loi }` khi lỗi.
  - Thêm vào `kinds`: `listedKind("buffer", { prefix: "bf", connectAs: ["buffer"], connect: connectBuffer, info: (t) => ({ ten: t.ten, loai: t.service }), name: (t) => t.ten, publish: postBuffer })`, và mở rộng `listedKind` nhận `status?` để `find` trả `status`.
  - `posting()` thêm `buffer: [...(p?.buffer || [])]`; giữ `bufferKey` khi spread (`...p`).
  - `browser.mts:117`: `const src = mediaOf(b)[0]; file = src ? await downloadMedia(src) : null;`
- [ ] **Step 4:** Run lại → PASS cả file.
- [ ] **Step 5: Commit** `git commit -m "feat(chat-hub): kênh đăng Buffer (bf:) cho TikTok"`

---

### Task 2: Scheduler — gửi media, cập nhật bài Buffer đang chờ, bỏ nối TikTok bằng trình duyệt

**Files:**
- Modify: `apps/chat-hub/domain/post-scheduler.mts:38-52`
- Modify: `apps/chat-hub/domain/post-channels.mts:187` (`connectAs` của `trinhDuyet` = `Object.keys(BROWSER_KINDS).filter((k) => k !== "tiktok")`)
- Create: `test/chat-hub-post-scheduler.test.mts`
- Modify: `test/chat-hub-post-channels.test.mts:66-71` (đổi `loai: 'tiktok'` → `'fbcn'`; thêm assert `loai: 'tiktok'` → 400 "Loại kênh không hỗ trợ.")

**Interfaces:**
- Consumes: `find(ma).publish(body)` trả `{ id, cho }`; `find(ma).status(id)`.
- Produces: `ketQua[ma] = { id, cho: true }` khi chờ; `{ id, link }` khi xong. `tt` bài: `"cho"` nếu còn kênh chờ và không lỗi; `"da-dang"`/`"loi"` như cũ. Export `schedulePosts` nhận thêm tuỳ chọn `startTimers = true` để test gọi `tick` trực tiếp (`schedulePosts(...).tick`).

- [ ] **Step 1: Viết test thất bại** — fake `erp` (`readAll` trả mảng `taiLieu`, `writeMany` ghi vào mảng), fake `postChannels.find`:

```ts
test('scheduler: bài Buffer chờ → tt "cho", nhịp sau status có link → "da-dang"', async () => { /* publish trả {id:'p1',cho:true}; tick → ketQua['bf:c1'] = {id:'p1',cho:true}, tt 'cho'; status trả {id:'p1',link:'https://tiktok.com/@a/video/1'}; tick → tt 'da-dang', ketQua link đúng */ });
test('scheduler: bài có media gửi media cho publish, không đăng lại kênh đã có id', async () => { /* b.media=['https://media.x.vn/a.mp4'] → publish nhận media đó; ketQua đã có id → publish không được gọi */ });
test('scheduler: status trả loi → tt "loi", loi ghi tên kênh', async () => {});
```

- [ ] **Step 2:** Build + run → FAIL.
- [ ] **Step 3: Implement** trong `tick()`: ngoài bài `duyet` tới giờ, lấy thêm bài có `Object.values(ketQua).some(v => v.cho)`; với mỗi `ketQua[ma].cho` gọi `find(ma)?.status?.(id)` và thay kết quả. Truyền `media` vào `publish` (giữ `{ ...b, noiDung }`, `b.media` đã có trong JSON). Tính `tt`: có lỗi → `loi`; còn `cho` → `cho`; còn lại `da-dang`. Bỏ `isTicking` reentry như cũ.
- [ ] **Step 4:** Run → PASS; chạy lại `test/chat-hub-post-channels.test.mts` → PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(chat-hub): scheduler theo dõi bài Buffer đang chờ, TikTok chỉ nối qua Buffer"`

---

### Task 3: Ánh xạ bài ↔ dòng Sheet (module thuần)

**Files:**
- Create: `apps/chat-hub/domain/sheet-sync.mts`
- Create: `test/chat-hub-sheet-sync.test.mts`

**Interfaces:**
- Produces:
  ```ts
  export type SheetRow = { id?: string; kenh: string; luc: string; noiDung: string; mediaR2: string; trangThai: string; ketQua?: string; updatedAt: string };
  export type Doc = { id: string; thuMuc: string; ten: string; sua: number; noiDung: string };   // bản ghi taiLieu
  export type Channel = { ma: string; ten: string; loai: string };
  export function parseVnTime(s: string): number | null;          // "dd/mm/yyyy hh:mm" UTC+7 → ms
  export function formatVnTime(ms: number): string;
  export function docToRows(doc: Doc, channels: Channel[]): { platform: string; row: SheetRow }[];
  export function applyRow(doc: Doc | null, platform: string, row: SheetRow, channels: Channel[], mediaBase: string, newId: () => string):
    { doc: Doc; changed: boolean } | { loi: string };
  export const FOLDER = "Lịch đăng bài";
  ```
  `post-scheduler.mts` import `FOLDER` từ đây (bỏ hằng trùng).

- [ ] **Step 1: Viết test thất bại**

```ts
const ch = [{ ma: 'bf:c1', ten: 'shop.tt', loai: 'tiktok' }, { ma: 'fb:1', ten: 'Shop', loai: 'facebook' }];
const base = 'https://media.x.vn/';
const row = (o = {}) => ({ kenh: 'shop.tt', luc: '05/12/2026 19:00', noiDung: 'Clip mới', mediaR2: base + 'a.mp4', trangThai: 'duyet', updatedAt: '2026-11-25T10:00:00.000Z', ...o });

test('parseVnTime: giờ VN → UTC, chuỗi sai → null', () => {
  assert.equal(parseVnTime('05/12/2026 19:00'), Date.UTC(2026, 11, 5, 12, 0));
  for (const s of ['', '32/13/2026 25:00', '2026-12-05 19:00', '5/12/2026']) assert.equal(parseVnTime(s), null);
  assert.equal(formatVnTime(Date.UTC(2026, 11, 5, 12, 0)), '05/12/2026 19:00');
});

test('applyRow: dòng mới tạo bài; cùng updatedAt lần 2 thì changed=false', () => {
  const a = applyRow(null, 'tiktok', row(), ch, base, () => 'sheet-1') as any;
  const b = JSON.parse(a.doc.noiDung);
  assert.equal(a.doc.id, 'sheet-1'); assert.equal(a.doc.thuMuc, 'Lịch đăng bài');
  assert.deepEqual([b.kenh, b.luc, b.banRieng['bf:c1'], b.media, b.tt], [['bf:c1'], Date.UTC(2026, 11, 5, 12, 0), 'Clip mới', [base + 'a.mp4'], 'duyet']);
  assert.equal(a.doc.sua, Date.parse('2026-11-25T10:00:00.000Z'));
  assert.equal((applyRow(a.doc, 'tiktok', row({ id: 'sheet-1' }), ch, base, () => 'x') as any).changed, false);
});

test('applyRow: bản backend mới hơn thắng', () => { /* doc.sua > Date.parse(row.updatedAt) → changed false, doc giữ nguyên */ });
test('applyRow: kênh đã đăng chỉ nhận huy', () => { /* ketQua['bf:c1'].id có → đổi noiDung: changed false; trangThai 'huy' → tt 'huy' */ });
test('applyRow: tab facebook không đụng nội dung TikTok của cùng bài', () => { /* bài có kenh ['bf:c1','fb:1']; apply tab facebook → banRieng['bf:c1'] giữ nguyên, kenh vẫn có 'bf:c1' */ });
test('applyRow: lỗi rõ ràng', () => {
  assert.deepEqual(applyRow(null, 'tiktok', row({ kenh: 'lạ' }), ch, base, () => 'x'), { loi: 'Kênh không tồn tại: lạ' });
  assert.deepEqual(applyRow(null, 'tiktok', row({ luc: '32/13/2026' }), ch, base, () => 'x'), { loi: 'Sai giờ (dd/mm/yyyy hh:mm): 32/13/2026' });
  assert.deepEqual(applyRow(null, 'tiktok', row({ mediaR2: 'https://drive.google.com/file/d/1/view' }), ch, base, () => 'x'), { loi: 'Link media phải nằm trên ' + base });
  assert.deepEqual(applyRow(null, 'tiktok', row({ trangThai: 'da-dang' }), ch, base, () => 'x'), { loi: 'Trạng thái chỉ được: nhap, duyet, huy' });
});

test('docToRows: một bài 2 nền tảng → 2 dòng, trạng thái theo ketQua từng nền tảng', () => { /* kenh ['bf:c1','fb:1'], ketQua {'fb:1':{id:'9'}, 'bf:c1':{id:'p',cho:true}} → facebook trangThai 'da-dang', tiktok 'cho'; luc formatVnTime; updatedAt = new Date(sua).toISOString() */ });
```

- [ ] **Step 2:** Build + run → FAIL (module chưa có).
- [ ] **Step 3: Implement** theo spec mục 2. Quy tắc: `trangThai` dòng = có `loi` ở kênh nền tảng → `loi`; mọi kênh nền tảng có `id` và không `cho` → `da-dang`; có `cho` → `cho`; còn lại `tt` bài. `ketQua` cột = link/lỗi đầu tiên của kênh nền tảng. `media` dùng chung cả bài (quyết định: media theo bài, không theo nền tảng). `ten` doc = dòng đầu `noiDung` cắt 60 ký tự. Giới hạn: `noiDung` ≤ 5000 ký tự, `mediaR2` ≤ 10 link, tách bằng dấu phẩy/xuống dòng.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(chat-hub): ánh xạ Lịch đăng bài ↔ dòng Google Sheet"`

---

### Task 4: API nhận dòng từ n8n

**Files:**
- Create: `apps/chat-hub/http/controllers/sheet-sync.controller.mts`
- Modify: `apps/chat-hub/http/nest/app.module.mts:28-30` (thêm `SheetSyncController` trước `FallbackController`)
- Modify: `apps/chat-hub/http/controllers/post-channels.controller.mts` (nhận `{ sheetSync: { webhook, mediaBase } }` → `patchConfig({ dangBai: { ...posting, sheetSync: { ...cũ, webhook, mediaBase } } })`; `webhook`, `mediaBase` phải `https://`)
- Test: `test/chat-hub-sheet-sync.test.mts`

**Interfaces:**
- Consumes: `applyRow`, `docToRows`, `FOLDER` (Task 3); `postChannels.list()`; `erp.readOne/writeMany`.
- Produces: `POST /api/sheet-sync/posts`, `@Access("open")`, header `x-sheet-secret`.
  Body `{ platform: string, row: SheetRow }` → `200 { row: SheetRow, changed: boolean }` (row = `docToRows` của bài sau khi áp, đúng nền tảng — n8n ghi đè dòng bằng nó) | `400 { loi }` | `403 { loi: "sai mã" }`.

- [ ] **Step 1: Viết test thất bại** (dựng controller như `setup()` ở `chat-hub-post-channels.test.mts`, fake `erp` trong bộ nhớ):
  - secret sai / thiếu → 403, `erp.writeMany` không được gọi.
  - dòng mới → 200, `row.id` có, `writeMany` gọi với nguồn `"sheet-sync"`.
  - gửi lại đúng dòng đó (có `id`, cùng `updatedAt`) → 200 `changed: false`, `writeMany` không gọi lần 2.
  - `platform` không thuộc danh sách tab → 400 `"Tab không hỗ trợ: <x>"`.
  - `applyRow` trả `loi` → 400 cùng thông báo.
- [ ] **Step 2:** Build + run → FAIL.
- [ ] **Step 3: Implement** theo mẫu `postWebhookGoogleSheet` (`webhooks.controller.mts:44-57`): đọc body tối đa `2e5`, so secret bằng `timingSafeEqual` (độ dài khác → 403), `doc = row.id ? erp.readOne("revidapi-vanhanh","taiLieu",row.id) : null`, `row.id` có mà không thấy → 400 `"Không thấy bài: <id>"`.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(chat-hub): API /api/sheet-sync/posts cho n8n"`

---

### Task 5: Gửi thay đổi ra n8n

**Files:**
- Create: `apps/chat-hub/domain/sheet-push.mts`
- Modify: `apps/chat-hub/bootstrap.mts:112` (khởi động `startSheetPush({ erp, getConfig, patchConfig, reportError, postChannels })`)
- Test: `test/chat-hub-sheet-sync.test.mts`

**Interfaces:**
- Consumes: `erp.changesSince(seq)` → `{ seq, het, doi: [{ db, kho, id, v, nguon }] }`; `docToRows`, `FOLDER`.
- Produces: `export function startSheetPush(deps): { tick(): Promise<number> }` — `tick` trả số dòng đã gửi; hẹn `setInterval(tick, 30e3)` (không chạy chồng).
  Payload: `POST dangBai.sheetSync.webhook`, header `x-sheet-secret`, body `{ rows: { platform, row }[], xoa: string[] }` (`xoa` = id bài bị xoá, `v === null`).

- [ ] **Step 1: Viết test thất bại**:
  - chưa cấu hình `webhook` → `tick()` trả 0, không gọi `http.post`, `seq` không đổi.
  - thay đổi `nguon: "sheet-sync"` bị bỏ; thay đổi `nguon: "dang-bai"` của bài `thuMuc === FOLDER` → gửi; tài liệu thư mục khác → bỏ; `seq` lưu bằng `patchConfig`.
  - `http.post` trả 500 (hoặc ném) → `seq` giữ nguyên; `tick()` lần sau gửi lại đủ dòng.
  - lô > 200 dòng chia nhiều lần gửi; `het: false` → đọc tiếp trong cùng nhịp.
- [ ] **Step 2:** Build + run → FAIL.
- [ ] **Step 3: Implement** — đọc `changesSince(seq)`, lọc `db === "revidapi-vanhanh" && kho === "taiLieu" && nguon !== "sheet-sync" && (v === null || v.thuMuc === FOLDER)`; gửi theo lô 200; chỉ khi mọi lô `status < 300` mới `patchConfig({ dangBai: { ...getConfig().dangBai, sheetSync: { ...sheetSync, seq } } })`. Lỗi → `reportError("sheet-sync", message)`.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(chat-hub): đẩy thay đổi Lịch đăng bài ra n8n theo con trỏ seq"`

---

### Task 6: Workflow n8n + hướng dẫn dựng

**Files:**
- Create: `ops/n8n/sheet-to-backend.json` (W1), `ops/n8n/backend-to-sheet.json` (W2), `ops/n8n/README.md`

**Interfaces:**
- Consumes: `POST /api/sheet-sync/posts` (Task 4), payload webhook (Task 5).

- [ ] **Step 1:** Dựng W1 trong n8n: Google Sheets Trigger (`rowAdded` + `rowUpdated`, mỗi tab một trigger, 1 phút) → bỏ dòng có cờ `_n8n` vừa ghi (cột ẩn `syncAt` = `updatedAt` W2 ghi; `updatedAt === syncAt` → dừng) → mỗi link Drive chưa có trong `mediaR2`: Google Drive Download (fileId từ link) → S3 node (endpoint `https://<account>.r2.cloudflarestorage.com`, bucket `channelcue-media`, key `drive/<fileId>.<ext>`) → URL `mediaBase + "drive/<fileId>.<ext>"` → đặt `updatedAt = $now.toISO()` → HTTP Request `POST <backend>/api/sheet-sync/posts` header `x-sheet-secret` → Update Row (ghi `id`, `mediaR2`, các cột từ `row` trả về, `syncAt = row.updatedAt`); lỗi 400 → ghi `ketQua = loi` vào dòng.
- [ ] **Step 2:** Dựng W2: Webhook node (POST, kiểm header `x-sheet-secret`) → Split `rows` → Google Sheets "Append or Update Row" theo cột `id` trên tab `platform`, ghi `syncAt = row.updatedAt`; `xoa` → đặt `trangThai = huy` (không xoá dòng).
- [ ] **Step 3:** Export 2 workflow ra JSON (bỏ credentials), viết `README.md`: tạo bucket + tên miền R2, tắt Bot Fight Mode, cột Sheet (spec mục 2 + `syncAt`), tên tab, cấu hình `POST /api/post-channels { loai: "buffer", key }` và `{ sheetSync: { webhook, mediaBase } }`, nơi lấy `sheetSecret`.
- [ ] **Step 4: Kiểm tra end-to-end thủ công:** thêm dòng tab `tiktok` (link Drive video, `duyet`, giờ +5 phút) → dòng có `id`, `mediaR2` trong ≤ 2 phút → tới giờ `trangThai` thành `cho` rồi `da-dang`, `ketQua` = link TikTok. Sửa giờ bài trong backend → Sheet đổi trong ≤ 1 phút và W1 không gửi ngược (log backend không có ghi `sheet-sync` mới).
- [ ] **Step 5: Commit** `git commit -m "chore(ops): workflow n8n đồng bộ Google Sheet ↔ Lịch đăng bài"`

---

## Ngoài plan (đã ghi trong spec)
Chuyển kênh khác sang Buffer, nhạc TikTok, thống kê, xoá file R2 cũ, giao diện nối Buffer trên dashboard (hiện chưa có UI nào gọi `/api/post-channels` trong repo — nối qua API hoặc UI quản lý hiện có).
