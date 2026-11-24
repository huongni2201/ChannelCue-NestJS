# Phân tích TikTok (giai đoạn 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** App tự mở trình duyệt đã đăng nhập TikTok, xuất 4 file CSV từ TikTok Studio Analytics, đọc vào Postgres rồi xoá file; dashboard có hub "Phân tích" với tab TikTok vẽ biểu đồ từ dữ liệu đó.

**Architecture:** Việc `tiktok.analytics.sync` trong hàng đợi (`src/queue/task-queue.ts`) gọi `openSession()` của [browser.ts](../../../src/social/browser.ts), bắt sự kiện `download` của Playwright, giải nén zip trong bộ nhớ, parse theo header, upsert vào bảng `an_*`. Route `GET/POST /api/analytics/tiktok*` phục vụ tab React; biểu đồ tự vẽ bằng SVG.

**Tech Stack:** TypeScript (NodeNext, build ra `dist/`), Node 26 (`node:zlib`, `node:test`), Postgres qua `src/core/db.ts`, Playwright-core, React 19 + Tailwind 4 trong `apps/dashboard/web`.

**Spec:** [2026-11-25-analysis-tab-design.md](../specs/2026-11-25-analysis-tab-design.md). Khác spec một điểm: khoá `account` trong bảng `an_*` là **id tài khoản của app** (`account.id`), không phải handle TikTok, vì không phải đoán handle.

## Global Constraints

- Không thêm dependency mới (không thư viện zip, không thư viện biểu đồ). Zip đọc bằng `node:zlib`.
- File tải về **luôn bị xoá** sau khi đọc, kể cả khi đọc lỗi. CSV không bao giờ ghi ra đĩa.
- Tên file zip nhận: `Overview*.zip`, `Content*.zip`, `Viewers*.zip`, `Followers*.zip`; CSV bên trong: `Overview.csv`, `Content.csv`, `Viewers.csv`, `FollowerHistory.csv`, `FollowerActivity.csv`, `FollowerGender.csv`, `FollowerTopTerritories.csv`. Tên file và tên cột **luôn tiếng Anh** (kể cả tài khoản để Tiếng Việt).
- Cột bắt buộc theo file (đúng chữ, có BOM đầu file, mọi giá trị trong ngoặc kép):
  - `Overview.csv`: `Date,Video Views,Profile Views,Likes,Comments,Shares`
  - `Content.csv`: `Time,Video title,Video link,Post time,Total likes,Total comments,Total shares,Total views`
  - `Viewers.csv`: `Date,Total Viewers,New Viewers,Returning Viewers`
  - `FollowerHistory.csv`: `Date,Followers,Difference in followers from previous day`
  - `FollowerActivity.csv`: `Date,Hour,Active followers`
  - `FollowerGender.csv`: `Gender,Distribution` · `FollowerTopTerritories.csv`: `Top territories,Distribution`
- Ô ngày không có năm: `November 25` (Anh) hoặc `25 tháng Mười Một` (Việt: `Một, Hai, Ba, Tư, Năm, Sáu, Bảy, Tám, Chín, Mười, Mười Một, Mười Hai`; so khớp tên dài trước). Năm suy theo ngày xuất. Ô không đọc được → ném lỗi, không lưu gì.
- Ô `undefined`, `--`, rỗng → NULL (bỏ qua, không lưu thành 0).
- Nút trên trang: `Download data` / `Tải dữ liệu về` → radio `value="CSV"` → `Download` / `Tải về`. Mất đăng nhập kiểm theo URL chứa `/login`.
- Giới hạn zip 5 MB. Nhịp đọc: chờ ngẫu nhiên 4–9 giây giữa các trang; mỗi tài khoản đồng bộ tối đa một lần mỗi 6 giờ khi tự chạy.
- Mã tiếng Việt cho thông báo lỗi và chú thích, theo phong cách repo. Test chạy bằng `npm run build && node --env-file-if-exists=.env --test test/analytics-*.test.mts`; test dùng DB cần `TEST_DATABASE_URL`, thiếu thì tự skip.

## Review Focus

1. Tiêu đề video trong CSV có dấu phẩy, ngoặc kép (`""`), xuống dòng, emoji → `parseCsv` phải ra đúng 1 ô (Task 2).
2. Xuất ngày 2/1 mà có dòng "30 tháng Mười Hai" → phải là năm trước, không phải năm sau (Task 2).
3. Nhập cùng một bộ file hai lần, hoặc hai bộ chồng ngày nhau → ghi đè, không nhân đôi dòng (Task 3).
4. Chưa đăng nhập TikTok (bị chuyển `/login`) → lỗi rõ ràng, không retry vô ích, không để lại file (Task 4).
5. Bấm "Lấy số liệu" hai lần liên tiếp → chỉ một việc trong hàng đợi (Task 5).

---

## File Structure

| File | Trách nhiệm |
|---|---|
| `migrations/002-analytics.sql` | Bốn bảng `an_daily`, `an_post_snapshot`, `an_breakdown`, `an_import` |
| `src/analytics/zip.ts` | `readZip` — đọc zip trong bộ nhớ |
| `src/analytics/tiktok-parse.ts` | `parseCsv`, `parseDateCell`, `parseTikTokFiles` — thuần hàm, không IO |
| `src/analytics/store.ts` | Ghi `ParsedBundle` vào DB, đọc `Summary` cho tab |
| `src/analytics/tiktok-sync.ts` | `withDownload`, `syncTikTok` — điều khiển trình duyệt |
| `src/analytics/index.ts` | `requestSync`, `dueAccounts`, handler hàng đợi, ticker tự chạy |
| `src/http/routes/analytics.ts` | 3 route HTTP |
| `src/social/browser.ts` | `openSession` nhận thêm `locale` |
| `apps/dashboard/web/src/tabs/analytics/` | `metrics.ts` (hàm thuần), `charts.tsx` (SVG), `tiktok.tsx` (tab), `types.ts` |

---

### Task 1: Migration

**Files:**
- Create: `migrations/002-analytics.sql`
- Test: `test/analytics-store.test.mts` (tạo file ở task này, thêm test ở Task 3)

**Interfaces:**
- Produces: bảng `an_daily(platform text, account text, day date, metric text, value bigint, PK(platform,account,day,metric))`; `an_post_snapshot(platform, account, post_id text, taken_on date, title text, url text, posted_on date, views, likes, comments, shares bigint, PK(platform,account,post_id,taken_on))`; `an_breakdown(platform, account, taken_on date, kind text, key text, value numeric, PK(platform,account,taken_on,kind,key))`; `an_import(id serial PK, platform, account text, file_name text, rows int, ok boolean, error text, imported_at timestamptz default now())`.

- [ ] **Step 1: Failing test** `bốn bảng analytics tồn tại và khoá chính chống trùng`: dùng `withTestDb`; `INSERT` cùng khoá vào `an_daily` hai lần → lần hai ném lỗi mã `23505`; kiểm 4 bảng có trong `information_schema.tables`.
- [ ] **Step 2:** Chạy `node --env-file-if-exists=.env --test test/analytics-store.test.mts` → FAIL (bảng chưa có).
- [ ] **Step 3:** Viết `002-analytics.sql` theo Interfaces, mọi `CREATE TABLE IF NOT EXISTS`, thêm index `an_post_snapshot(platform, account, taken_on)` và `an_import(platform, account, imported_at DESC)`. `runMigrations` đọc theo số đầu tên file nên không cần đăng ký.
- [ ] **Step 4:** Chạy lại → PASS. (Bước này cần `npm run build` trước, vì test import `dist/`.)
- [ ] **Step 5: Commit** — `git add migrations/002-analytics.sql test/analytics-store.test.mts && git commit -m "feat(analytics): bảng an_* cho số liệu nền tảng"`

---

### Task 2: Đọc zip + parse CSV TikTok

**Files:**
- Create: `src/analytics/zip.ts`, `src/analytics/tiktok-parse.ts`, `test/helpers/zip.mts`, `test/fixtures/tiktok/en/*.csv`, `test/fixtures/tiktok/vi/*.csv`
- Test: `test/analytics-zip.test.mts`, `test/analytics-parse.test.mts`

**Interfaces:**
- Produces:
  - `readZip(buf: Buffer, opts?: { maxBytes?: number }): { name: string; data: Buffer }[]` — hỗ trợ method 0 (stored) và 8 (deflate); ném `Error("Zip lớn quá 5 MB")` khi `buf.length > maxBytes` (mặc định 5 MB); ném lỗi tiếng Việt khi không phải zip hoặc method lạ.
  - `parseCsv(text: string): string[][]` — bỏ BOM, hỗ trợ ngoặc kép, `""`, xuống dòng trong ô.
  - `parseDateCell(cell: string, exportedOn: Date): string` — trả `YYYY-MM-DD`; ném `Error("Không đọc được ngày: <cell>")`.
  - `type ParsedBundle = { daily: { day: string; metric: string; value: number }[]; posts: { id: string; title: string; url: string; postedOn: string; views: number; likes: number; comments: number; shares: number; takenOn: string }[]; breakdown: { takenOn: string; kind: 'gender' | 'territory' | 'active_hour'; key: string; value: number }[]; warnings: string[] }`
  - `parseTikTokFiles(files: { name: string; data: Buffer }[], exportedOn: Date): ParsedBundle` — nhận theo **tên CSV**; file lạ bỏ qua và thêm vào `warnings`; header khác danh sách trong Global Constraints → ném `Error("Cột lạ trong <file>: <header thực>")`.
  - `test/helpers/zip.mts`: `zipOf(files: Record<string, string | Buffer>, method?: 0 | 8): Buffer` — dựng zip thật bằng `zlib.deflateRawSync` và `zlib.crc32`.

- [ ] **Step 1: Tạo fixture.** Copy CSV thật từ `C:/Users/PC/AppData/Local/Temp/claude/73dd96d312932e69/7f5db73c-83af-4599-99c6-408e97dfadd7/scratchpad/tiktok/*/` (bản Anh) và `.../tiktok-vi/*/` (bản Việt) vào `test/fixtures/tiktok/en/` và `vi/`. Thay cột `Video title` trong `Content.csv` bằng `Video 1…n` (giữ nguyên link, số, ngày). Thêm 1 dòng ở cuối `Content.csv` bản `en` có tiêu đề `Có "dấu ngoặc", phẩy\nvà xuống dòng` đúng chuẩn CSV, để test Review Focus 1. Nếu thư mục scratchpad đã mất, xuất lại bằng cách làm tay trong TikTok Studio rồi sửa như trên.
- [ ] **Step 2: Failing tests** `analytics-zip.test.mts`: `readZip` đọc đúng nội dung zip method 0 và method 8 (dùng `zipOf`); từ chối buffer không phải zip; từ chối zip > `maxBytes`.
- [ ] **Step 3: Failing tests** `analytics-parse.test.mts`:
  - `parseCsv` ra 1 ô cho tiêu đề có `""`, phẩy và `\n` (Review Focus 1); bỏ BOM.
  - `parseDateCell("November 25", new Date("2026-11-25"))` = `"2026-11-25"`; `"25 tháng Mười Một"` = `"2026-11-25"`; `"26 tháng Chín"` = `"2026-09-26"`; **`"30 tháng Mười Hai"` với `exportedOn = 2027-01-02` = `"2026-12-30"`** (Review Focus 2); `"tháng Mười Một"` thiếu ngày → ném lỗi; `"25 tháng Mười"` ≠ `"25 tháng Mười Một"` (so khớp dài trước).
  - `parseTikTokFiles` trên fixture `en` và `vi` cho **kết quả `deepEqual` nhau** (khác chỉ ở ô ngày nguồn). Kiểm vài giá trị cố định từ fixture: ngày `2026-11-07` có `views = 200`; `followers` ngày `2026-09-26` bị bỏ vì `undefined`; có 7 bài; `territory` có `VN = 0.182`.
  - Header sai → lỗi chứa `Cột lạ trong Overview.csv`. CSV chỉ có header (không video) → `posts = []`, không ném lỗi.
- [ ] **Step 4:** Build + chạy → FAIL.
- [ ] **Step 5:** Implement `zip.ts` — đọc central directory (EOCD tìm từ cuối), dùng `zlib.inflateRawSync` cho method 8. Implement `tiktok-parse.ts` — bảng tháng Anh và Việt, năm = năm của `exportedOn`, trừ 1 nếu (tháng, ngày) của dòng đứng sau (tháng, ngày) của `exportedOn`. Mapping metric theo spec: Overview → `views, profile_views, likes, comments, shares`; Viewers → `viewers, new_viewers, returning_viewers`; FollowerHistory → `followers, followers_delta`; `id` bài = số sau `/video/` trong `Video link`; `FollowerActivity` → `breakdown` kind `active_hour`, key `YYYY-MM-DD:HH`; `takenOn` của bài = `parseDateCell(Time)`, của breakdown giới tính/quốc gia = ngày của `exportedOn`.
- [ ] **Step 6:** Chạy → PASS.
- [ ] **Step 7: Commit** — `feat(analytics): đọc zip và CSV TikTok, nhận cả ngày tiếng Anh và tiếng Việt`

---

### Task 3: Lưu và đọc từ DB

**Files:**
- Create: `src/analytics/store.ts`
- Test: `test/analytics-store.test.mts`

**Interfaces:**
- Consumes: `ParsedBundle` (Task 2), `query`/`tx` từ `src/core/db.ts`.
- Produces:
  - `saveBundle(platform: string, account: string, bundle: ParsedBundle, info: { fileName: string }): Promise<{ rows: number }>` — một transaction, `INSERT … ON CONFLICT DO UPDATE`; ghi một dòng `an_import` ok=true.
  - `recordFailure(platform: string, account: string, error: string): Promise<void>` — dòng `an_import` ok=false.
  - `type Summary = { updatedAt: string | null; lastImport: { at: string; ok: boolean; error?: string } | null; days: Record<string, string | number>[]; posts: { id: string; title: string; url: string; postedOn: string; views: number; likes: number; comments: number; shares: number }[]; activity: { day: string; hour: number; value: number }[]; gender: { key: string; value: number }[]; territory: { key: string; value: number }[] }` — `days` mỗi phần tử có `day` và các metric (thiếu = không có khoá).
  - `getSummary(platform: string, account: string, days: number): Promise<Summary>` — `days = 0` là tất cả; `posts` lấy snapshot **mới nhất** của mỗi bài, sắp theo `views` giảm; `gender/territory` lấy ngày `taken_on` mới nhất.

- [ ] **Step 1: Failing tests** (thêm vào `analytics-store.test.mts`, dùng `parseTikTokFiles` trên fixture `en` làm đầu vào):
  - `saveBundle` rồi `getSummary(…, 0)` trả đúng 60 ngày overview, 7 bài, `updatedAt` không null.
  - **Lưu hai lần cùng bundle → số dòng `an_daily` không đổi** (Review Focus 3); lưu bundle thứ hai có `views` ngày `2026-11-07` khác → giá trị mới thắng.
  - `getSummary(…, 28)` chỉ trả 28 ngày gần nhất tính từ ngày dữ liệu mới nhất, không tính từ hôm nay.
  - `recordFailure` rồi `getSummary` → `lastImport.ok === false` và có `error`.
- [ ] **Step 2:** Chạy → FAIL.
- [ ] **Step 3:** Implement `store.ts`. Dùng `INSERT … SELECT * FROM unnest($1::date[], $2::text[], $3::bigint[])` hoặc vòng lặp trong `tx` — chọn cách đơn giản hơn; số dòng tối đa ~ vài trăm mỗi lần.
- [ ] **Step 4:** Chạy → PASS.
- [ ] **Step 5: Commit** — `feat(analytics): lưu và đọc số liệu, nhập lại không nhân đôi`

---

### Task 4: Điều khiển trình duyệt tải và xoá file

**Files:**
- Create: `src/analytics/tiktok-sync.ts`
- Modify: `src/social/browser.ts` (hàm `openSession`, dòng 49–112: thêm `locale?: string` vào tuỳ chọn thứ hai, mặc định `"vi-VN"`, dùng ở cả hai nơi đang ghi `locale: "vi-VN"`)
- Test: `test/analytics-sync.test.mts`

**Interfaces:**
- Consumes: `openSession`, `jitter` từ `src/social/browser.ts`; `readZip`, `parseTikTokFiles` (Task 2); `saveBundle` (Task 3).
- Produces:
  - `withDownload<T>(download: { path(): Promise<string | null>; delete(): Promise<void> }, read: (buf: Buffer) => T): Promise<T>` — đọc `download.path()`, gọi `read`, và trong `finally` luôn `download.delete()` rồi `fs.rm(path, { force: true })`.
  - `class NotLoggedInError extends Error` với `retryable = false`, message `"Chưa đăng nhập TikTok — đăng nhập lại ở mục Tài khoản"`.
  - `syncTikTok(account: { id: string; platform: string; [k: string]: unknown }, opts?: { headless?: boolean; exportedOn?: Date }): Promise<{ rows: number; files: number }>` — mở `openSession(account, { headless, locale: "en-US" })`, đi 4 trang (`/tiktokstudio/analytics`, `/content`, `/viewers`, `/followers`, kèm `?dateRange={"type":"fixed","pastDay":60}` đã URL-encode), mỗi trang: kiểm `page.url()` chứa `/login` → `NotLoggedInError`; bấm nút mở hộp thoại, chọn radio `input[type=radio][value="CSV"]`, bấm nút tải (tên nút khớp regex song ngữ ở Global Constraints, tìm **bên trong hộp thoại**, không phải nút mở hộp thoại) bọc trong `page.waitForEvent("download")`; `withDownload` → `readZip` → gom `files`; giữa các trang `jitter(4000, 9000)`; cuối cùng `parseTikTokFiles` rồi `saveBundle("tiktok", account.id, …)`. `session.close()` trong `finally`. Lỗi selector → `session.shot("tiktok-analytics-loi")` rồi ném tiếp.

- [ ] **Step 1: Failing tests** `analytics-sync.test.mts`:
  - `withDownload` với download giả: `read` thành công → `delete` được gọi 1 lần và file thật (tạo bằng `fs.writeFile` vào thư mục tạm) không còn tồn tại.
  - **`read` ném lỗi → `delete` vẫn được gọi, file không còn, lỗi gốc được ném lại.**
  - `path()` trả `null` → ném lỗi tiếng Việt `"Trình duyệt không lưu file tải về"` và vẫn gọi `delete`.
  - `new NotLoggedInError().retryable === false`.
- [ ] **Step 2:** Build + chạy → FAIL.
- [ ] **Step 3:** Implement `withDownload`, `NotLoggedInError`, thêm tham số `locale` vào `openSession`, rồi `syncTikTok`. Selector nằm trong **một** hằng `SELECTORS` ở đầu file để dễ sửa khi TikTok đổi giao diện.
- [ ] **Step 4:** `npm run typecheck && npm run build && node --env-file-if-exists=.env --test test/analytics-sync.test.mts` → PASS.
- [ ] **Step 5: Chạy thử thật một lần** (không tự động hoá): tạo script tạm ngoài repo gọi `syncTikTok` với một tài khoản TikTok đã đăng nhập trong app, `headless: false`. Kỳ vọng: 4 trang xong, `getSummary` có số, thư mục `Downloads` và thư mục tạm của Playwright không có file mới. Nếu chưa có tài khoản TikTok trong app, bỏ bước này và ghi rõ trong báo cáo cuối là **chưa chạy thật**.
- [ ] **Step 6: Commit** — `feat(analytics): tự xuất CSV TikTok Studio bằng trình duyệt, đọc xong xoá file`

---

### Task 5: Hàng đợi, lịch tự chạy, route HTTP

**Files:**
- Create: `src/analytics/index.ts`, `src/http/routes/analytics.ts`
- Modify: `src/http/routes/index.ts` (thêm `import "./analytics.js";`), `src/queue/boot.ts` (thêm `import "../analytics/index.js";` cùng chỗ các import khác)
- Test: `test/analytics-queue.test.mts`

**Interfaces:**
- Consumes: `enqueue`, `registerHandler`, `listTasks` từ `src/queue/task-queue.ts`; `registerTicker(name, everyMs, fn)` từ `src/queue/tasks.ts`; `listAccounts`, `getAccount` từ `src/accounts/accounts.ts`; `syncTikTok`, `getSummary`, `recordFailure`.
- Produces:
  - `requestSync(accountId: string, createdBy?: "human" | "schedule"): Promise<Task>` — `enqueue({ kind: "tiktok.analytics.sync", what: "Lấy số liệu TikTok", accountId, platform: "tiktok", dedupeKey: "tiktok.analytics:" + accountId, maxAttempts: 2, createdBy })`; ném `Error("Không phải tài khoản TikTok")` nếu `account.platform !== "tiktok"`.
  - `dueAccounts(accounts: { id: string }[], lastOkAt: Record<string, string | undefined>, now: Date, minAgeMs?: number): string[]` — id tài khoản chưa có lần ok nào hoặc lần ok cũ hơn `minAgeMs` (mặc định 20 giờ).
  - Handler `"tiktok.analytics.sync"`: gọi `syncTikTok`, thành công trả `{ ok: true, result: { rows, files } }`; lỗi thì `recordFailure` rồi ném lại (giữ `retryable` của lỗi).
  - Ticker `"analytics.tiktok.daily"` mỗi 6 giờ: `dueAccounts` trên mọi tài khoản TikTok → `requestSync(id, "schedule")`.
  - Route: `GET /api/analytics/tiktok?account=<id>&days=<n>` → `getSummary("tiktok", id, n)` (`days` mặc định 60, `0` = tất cả; thiếu `account` → 400 `{ error: "Thiếu account" }`); `POST /api/analytics/tiktok/sync` body `{ account }` → `requestSync`, trả `{ taskId, status }`; `GET /api/analytics/tiktok/status?account=<id>` → `{ task: <việc mới nhất kind này của account> | null }`. Dùng `route`/`readJson` như [lab.ts](../../../src/http/routes/lab.ts); lỗi ném `Error` để router đã có sẵn trả 4xx/5xx.

- [ ] **Step 1: Failing tests** `analytics-queue.test.mts`:
  - `dueAccounts` thuần (không cần DB): tài khoản chưa từng ok → có; ok 1 giờ trước → không; ok 25 giờ trước → có.
  - Cần DB (`withTestDb`, tạo tài khoản qua `createAccount` hoặc mock `getAccount`; nếu `getDb()` không dùng được trong test thì tách `requestSync` nhận hàm tra tài khoản làm tham số thứ ba): **`requestSync` gọi hai lần liên tiếp → cùng `id` việc** (Review Focus 5); tài khoản không phải tiktok → ném lỗi; handler gặp `NotLoggedInError` → việc chuyển `failed/dead` ngay lần đầu, không retry (dùng `registerHandler` của test để thay `syncTikTok` nếu cần), và `an_import` có dòng `ok=false`.
- [ ] **Step 2:** Build + chạy → FAIL.
- [ ] **Step 3:** Implement. Đăng ký handler và ticker ở cấp module trong `index.ts` giống `src/social/publisher.ts:144`.
- [ ] **Step 4:** `npm run typecheck && npm run build && node --env-file-if-exists=.env --test test/analytics-queue.test.mts test/dashboard-routes.test.mts` → PASS (test route trùng nằm sẵn trong `route()`).
- [ ] **Step 5: Commit** — `feat(analytics): việc đồng bộ TikTok, lịch mỗi ngày và route /api/analytics/tiktok`

---

### Task 6: Hàm thuần cho biểu đồ và số liệu

**Files:**
- Create: `apps/dashboard/web/src/tabs/analytics/metrics.ts` (không import gì ngoài chính nó, để test import trực tiếp được), `apps/dashboard/web/src/tabs/analytics/types.ts`
- Test: `test/analytics-metrics.test.mts` (import `../apps/dashboard/web/src/tabs/analytics/metrics.ts`; nếu Node không tự bỏ kiểu được thì đặt `metrics.ts` ở dạng chỉ-chú-thích-kiểu-đơn-giản — xem cách `test/group-filter.test.mts` import `lib/group-filter` để theo đúng)

**Interfaces:**
- Produces:
  - `type Summary` (sao y shape ở Task 3, đặt trong `types.ts`).
  - `sum(days: Summary["days"], metric: string): number` — bỏ qua ô thiếu.
  - `periodChange(days: Summary["days"], metric: string, size: number): { current: number; previous: number; pct: number | null }` — `size` ngày cuối so với `size` ngày liền trước; `pct = null` khi `previous = 0`.
  - `engagementRate(p: { views: number; likes: number; comments: number; shares: number }): number` — (likes+comments+shares)/views, `0` khi `views = 0`.
  - `niceMax(v: number): number` — làm tròn lên số đẹp (1, 2, 5 × 10ⁿ) cho trục; `niceMax(0) = 1`.
  - `heatmapGrid(activity: Summary["activity"]): { days: string[]; cells: number[][]; max: number }` — hàng = ngày (cũ → mới), cột = 24 giờ.

- [ ] **Step 1: Failing tests:** `periodChange` với dữ liệu 4 ngày (`size = 2`) cho đúng current/previous/pct; `pct === null` khi kỳ trước bằng 0; `engagementRate` với `views = 0` trả 0, không `NaN`; `niceMax(0)=1, niceMax(137)=200, niceMax(5)=5`; `heatmapGrid` điền 0 cho giờ thiếu và `cells[i].length === 24`.
- [ ] **Step 2:** Chạy → FAIL. **Step 3:** Implement. **Step 4:** Chạy → PASS.
- [ ] **Step 5: Commit** — `feat(analytics): hàm tính KPI và lưới nhiệt cho tab Phân tích`

---

### Task 7: Hub "Phân tích" và tab TikTok

**Files:**
- Create: `apps/dashboard/web/src/tabs/analytics/charts.tsx`, `apps/dashboard/web/src/tabs/analytics/tiktok.tsx`
- Modify: `apps/dashboard/web/src/nav.ts` (thêm hub `{ id: "analytics", icon: "▤", name: "Phân tích", tabs: [t("an-tiktok", "TikTok")] }` sau hub `find`; thêm `"an-tiktok": "Phân tích TikTok"` vào `TITLES`), `apps/dashboard/web/src/tabs/registry.tsx` (`"an-tiktok": { component: TikTokAnalyticsTab }`), `apps/dashboard/web/src/components/icons.tsx` nếu icon của hub cần tên trong `IconName` (xem cách các hub khác dùng ký tự ở `nav.ts` trước)
- Test: `test/dashboard-nav.test.mts` (đã có, kiểm mọi khoá menu đều có trong registry)

**Interfaces:**
- Consumes: `Summary`, `sum`, `periodChange`, `engagementRate`, `niceMax`, `heatmapGrid` (Task 6); `api` từ `@/lib/api`; `useApp` (lọc `state.accounts` theo `platform === "tiktok"`); route Task 5.
- Produces (`charts.tsx`, mọi thành phần chỉ nhận dữ liệu qua props, không gọi API): `LineChart({ points: { x: string; y: number }[] })`, `StackedBars({ rows: { x: string; a: number; b: number }[]; labels: [string, string] })`, `Heatmap({ grid: ReturnType<typeof heatmapGrid> })`, `HBars({ rows: { label: string; value: number }[]; format?: (n: number) => string })`. Mỗi `<svg>` có `role="img"` và `aria-label` mô tả. Màu lấy từ biến CSS đã có trong `index.css` (đọc file này để chọn tên biến), không hard-code hex.
- Tab `TikTokAnalyticsTab()`: bộ lọc (chọn tài khoản TikTok · 7/28/60/tất cả ngày · nút **Lấy số liệu ngay** gọi `POST /api/analytics/tiktok/sync` rồi poll `GET …/status` mỗi 3 giây tới khi việc xong), dòng "Cập nhật lúc …" hoặc lỗi của lần chạy cuối; 5 ô KPI (View, Tim, Bình luận, Chia sẻ, Follower) có `periodChange`; `LineChart` view theo ngày; `StackedBars` người xem mới/quay lại; bảng top bài sắp xếp được (tiêu đề, ngày đăng, view, tim, bình luận, share, tỉ lệ tương tác; link mở tab mới); `Heatmap` giờ follower online; `HBars` quốc gia và giới tính. Chưa có tài khoản TikTok → thẻ hướng dẫn "Thêm tài khoản TikTok ở mục Tài khoản"; chưa có dữ liệu → thẻ "Bấm Lấy số liệu ngay". Dùng `Card`, `Button`, `Alert`, `toast` có sẵn theo mẫu [campaigns/index.tsx](../../../apps/dashboard/web/src/tabs/campaigns/index.tsx).

- [ ] **Step 1: Failing test:** chạy `node --test test/dashboard-nav.test.mts` sau khi thêm riêng `t("an-tiktok", …)` vào `nav.ts` → FAIL (thiếu trong registry). Giữ nguyên làm bằng chứng đỏ.
- [ ] **Step 2:** Viết `charts.tsx`, `tiktok.tsx`, đăng ký registry. `LineChart` dùng `niceMax` cho trục y, không vẽ lưới dọc; `StackedBars` chừa 2px giữa các cột; mọi nhãn số qua `toLocaleString("vi-VN")`.
- [ ] **Step 3:** `npm --prefix apps/dashboard/web run typecheck && npm --prefix apps/dashboard/web run build` → không lỗi, `apps/dashboard/index.html` được ghi lại (tệp này đã commit theo thiết kế của repo).
- [ ] **Step 4:** `node --env-file-if-exists=.env --test test/dashboard-nav.test.mts test/dashboard-routes.test.mts` → PASS.
- [ ] **Step 5: Xem bằng mắt.** Khởi động app (`npm run up:build`), mở hub Phân tích → TikTok: (a) khi chưa có tài khoản TikTok hiện thẻ hướng dẫn; (b) khi có tài khoản và dữ liệu, 5 KPI, 4 biểu đồ và bảng hiện đúng với số trong fixture (view ngày 7/11 = 200); (c) thu hẹp cửa sổ ≤ 420px không có thanh cuộn ngang; (d) chế độ tối đọc được. Báo rõ phần nào chưa kiểm được (ví dụ chưa có tài khoản TikTok thật trong app).
- [ ] **Step 6: Commit** — `feat(dashboard): hub Phân tích và tab TikTok`

---

## Self-review

- **Spec coverage:** bảng DB (T1) · zip + CSV + song ngữ ngày/nút (T2, T4) · lưu/đọc ghi đè (T3) · tự tải bằng Playwright, xoá file, `locale` (T4) · hàng đợi, nút "Lấy số liệu ngay", lịch mỗi ngày, giới hạn 6 giờ (T5) · KPI, line, cột chồng, top bài, heatmap, khán giả (T6, T7). **Không nằm trong plan này:** Facebook Graph (giai đoạn 2), affiliate (giai đoạn 3).
- **Kiểu nhất quán:** `ParsedBundle` (T2) → `saveBundle` (T3) → `syncTikTok` (T4); `Summary` (T3, sao y ở T6) → route (T5) → tab (T7); khoá job `tiktok.analytics.sync` và `dedupeKey` chỉ định nghĩa ở T5.
- **Rủi ro còn lại:** selector nút/radio của TikTok Studio được suy từ trang thật nhưng chỉ kiểm bằng tay (T4 bước 5); tên 9 tháng tiếng Việt chưa thấy thật (Một, Hai, Ba, Tư, Năm, Sáu, Bảy, Tám, Mười Hai) nên test chỉ pin 3 tháng đã thấy.
