# Phân tích Facebook Page (giai đoạn 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lấy số liệu Page Facebook qua Graph API (insights cấp Page + bài viết), lưu vào các bảng `an_*` sẵn có, và hiện ở tab "Facebook" trong hub Phân tích.

**Architecture:** Máy chủ chính đọc token Page từ file cấu hình của chat-hub (chỉ đọc), gọi Graph v27 bằng `http` của `src/core/http.ts`, đổi JSON của Graph thành `ParsedBundle` (cùng kiểu với TikTok) rồi gọi `saveBundle`. Việc đồng bộ đi qua cùng hàng đợi, cùng lịch ngày; route và `getSummary` dùng lại, chỉ khác `platform`.

**Tech Stack:** TypeScript (NodeNext → `dist/`), `node:test`, Postgres (`an_*` từ migration 002), React 19 trong `apps/dashboard/web`.

**Spec:** [2026-11-25-analysis-tab-design.md](../specs/2026-11-25-analysis-tab-design.md) mục 3. Plan giai đoạn 1 (đã xong): [2026-11-25-analysis-tab-phase1-tiktok.md](2026-11-25-analysis-tab-phase1-tiktok.md).

## Điều kiện cần biết trước khi làm

- **Chưa có Page nào được nối** trong chat-hub (`facebook.pages` đang rỗng), nên **không thể chạy thử thật**. Mọi test dùng JSON giả theo đúng hình dạng Graph; lần chạy thật đầu tiên phải làm tay (Task 5, bước cuối) và có thể phải chỉnh tên metric.
- Tài liệu Meta còn mâu thuẫn ở vài metric. Vì vậy parser **không được hỏng cả lần lấy** khi một metric bị Graph từ chối (lỗi `100`): bỏ metric đó, ghi cảnh báo, lưu phần còn lại.
- Token cần quyền `read_insights` + `pages_read_engagement`. Thiếu `read_insights` thì Graph trả dữ liệu **rỗng, không lỗi** → phải báo lỗi rõ ràng, không lưu số 0.

## Global Constraints

- Không thêm dependency. HTTP dùng `http` (axios) từ `src/core/http.ts`, `validateStatus` luôn `true` nên phải tự kiểm `status` và `data.error`.
- Hằng số: `GRAPH = "https://graph.facebook.com/v27.0/"`. `platform = "facebook"`, `account` = Page id (chuỗi số).
- Metric cấp Page, `period=day`, đúng chữ: `page_media_view`, `page_total_media_view_unique`, `page_post_engagements`, `page_follows`, `page_daily_follows_unique`, `page_daily_unfollows_unique`, `page_video_views`. Tên lưu trong `an_daily.metric` lần lượt: `views`, `reach`, `engagements`, `followers`, `follows_new`, `follows_lost`, `video_views`.
- Không dùng: `page_impressions*`, `page_fans*`, `page_fan_adds*`, `page_engaged_users`, `page_consumptions`.
- Cửa sổ `since`/`until` mỗi lần gọi tối đa 90 ngày; lần đầu lấy 90 ngày, các lần sau lấy 14 ngày gần nhất (ghi đè được vì upsert).
- Bài viết: `GET /{page-id}/posts?fields=id,message,created_time,permalink_url,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)&limit=50`; lượt xem từng bài từ `/{post-id}/insights?metric=post_media_view` (chỉ `lifetime`), tối đa 25 bài mới nhất, **một bài lỗi thì bỏ qua bài đó** (`views = 0`).
- Token **không bao giờ** được trả ra route, ghi log hay đưa vào `an_import.error`. Thông báo lỗi của Graph có thể chứa token → cắt bằng hàm `redact()` (Task 2).
- Thông báo lỗi bằng tiếng Việt; test chạy bằng `npm run build` (hoặc `npx tsc -p tsconfig.json`) rồi `node --env-file-if-exists=.env --test test/analytics-*.test.mts`.

## Review Focus

1. Graph trả `data: []` cho cả 7 metric (thiếu `read_insights` hoặc Page < 100 lượt thích) → lỗi rõ ràng, không lưu, không ghi "thành công" (Task 1, 3).
2. Một metric bị lỗi `100` còn 6 metric kia vẫn lưu, kèm cảnh báo (Task 1).
3. Token xuất hiện trong thông báo lỗi của Graph hoặc trong URL lỗi của axios → không lọt vào DB, log, hay response (Task 2, 3).
4. Phân trang `paging.next` của bài viết: lấy tối đa 100 bài rồi dừng, không lặp vô hạn nếu Graph trả cùng một `next` (Task 3).
5. Hai Page cùng lúc → mỗi Page một việc, một Page lỗi không làm hỏng Page kia (Task 4).

---

## File Structure

| File | Trách nhiệm |
|---|---|
| `src/analytics/facebook-parse.ts` | Thuần hàm: `parsePageInsights`, `parsePosts`, `redact` — Graph JSON → `ParsedBundle` |
| `src/analytics/facebook-pages.ts` | `listFacebookPages()` đọc `cau-hinh.json` của chat-hub (chỉ id, tên, token) |
| `src/analytics/facebook-sync.ts` | `syncFacebook(page)` gọi Graph, parse, `saveBundle` |
| `src/analytics/index.ts` | Mở rộng `requestSync`, `dueAccounts`, handler, ticker cho Facebook |
| `src/http/routes/analytics.ts` | Thêm route `/api/analytics/facebook*` |
| `apps/dashboard/web/src/tabs/analytics/facebook.tsx` | Tab Facebook (dùng lại `charts.tsx`, `metrics.ts`) |
| `nav.ts`, `registry.tsx` | Thêm tab `an-facebook` |

---

### Task 1: Parser Graph → ParsedBundle

**Files:**
- Create: `src/analytics/facebook-parse.ts`, `test/fixtures/facebook/insights.json`, `test/fixtures/facebook/posts.json`
- Test: `test/analytics-facebook-parse.test.mts`

**Interfaces:**
- Consumes: `ParsedBundle` từ `src/analytics/tiktok-parse.ts`.
- Produces:
  - `PAGE_METRICS: Record<string, string>` — tên Graph → tên lưu (bảng trong Global Constraints).
  - `parsePageInsights(response: { data?: { name: string; values: { value: number; end_time: string }[] }[] }, errors?: Record<string, string>): { daily: ParsedBundle["daily"]; warnings: string[] }` — `end_time` là cuối ngày theo giờ Page (`2026-11-24T08:00:00+0000`): **ngày của giá trị = ngày (UTC) của `end_time` trừ 1 ngày** (Graph tính ngày kết thúc ở 08:00 UTC = 00:00 giờ Thái Bình Dương). Metric lạ bị bỏ vào `warnings`. Metric có trong `errors` ghi cảnh báo `Metric <tên>: <thông báo>`.
  - `parsePosts(response: { data?: GraphPost[] }, takenOn: string, views: Record<string, number>): ParsedBundle["posts"]` — `likes` = `reactions.summary.total_count`, `comments` = `comments.summary.total_count`, `shares` = `shares.count ?? 0`, `views` lấy từ `views[post.id] ?? 0`, `postedOn` = ngày của `created_time`, `title` = `message ?? ""` (cắt 200 ký tự), `url` = `permalink_url`.
  - `assertHasData(daily: ParsedBundle["daily"]): void` — ném `Error("Facebook không trả số liệu nào. Token cần quyền read_insights và pages_read_engagement, và Page cần từ 100 lượt thích.")` với `retryable = false` khi `daily` rỗng.

- [ ] **Step 1: Fixture** — `insights.json` (3 ngày × 7 metric, kiểu `{ data: [{ name, period: "day", values: [{ value, end_time }] }] }`) và `posts.json` (3 bài, 1 bài không có `message`, 1 bài không có `shares`). Số liệu bịa, không cần thật.
- [ ] **Step 2: Failing tests:**
  - `parsePageInsights` đổi đủ 7 tên metric, ngày bằng `end_time - 1 ngày` (ví dụ `end_time = 2026-11-25T08:00:00+0000` → `2026-11-24`).
  - Metric lạ `page_fans` → bị bỏ, `warnings` chứa tên nó.
  - `errors = { page_video_views: "(#100) The value must be a valid insights metric" }` → 6 metric còn lại vẫn có, `warnings` chứa `page_video_views` (Review Focus 2).
  - `parsePosts`: bài không `message` → `title = ""`; không `shares` → `shares = 0`; không có trong `views` → `views = 0`.
  - `assertHasData([])` ném lỗi `retryable === false`; có dữ liệu thì không ném (Review Focus 1).
- [ ] **Step 3:** Build + chạy → FAIL (thiếu module).
- [ ] **Step 4:** Implement.
- [ ] **Step 5:** Chạy → PASS.
- [ ] **Step 6: Commit** — `feat(analytics): đọc insights và bài viết Facebook Graph thành ParsedBundle`

---

### Task 2: Token Page và che token

**Files:**
- Create: `src/analytics/facebook-pages.ts`
- Modify: `src/analytics/facebook-parse.ts` (thêm `redact`)
- Test: `test/analytics-facebook-pages.test.mts`

**Interfaces:**
- Produces:
  - `listFacebookPages(file?: string): { id: string; name: string; token: string }[]` — đọc `cau-hinh.json` (mặc định `process.env.KENH_DATA` hoặc `<ROOT>/apps/chat-hub/data`, tệp `cau-hinh.json`), lấy `facebook.pages[]` có `id` và `token` không rỗng, `name = ten || id`. File không tồn tại hoặc JSON hỏng → `[]`.
  - `publicPages(pages): { id: string; name: string }[]` — bỏ `token`.
  - `redact(text: string, secrets: string[]): string` — thay mỗi chuỗi trong `secrets` (độ dài ≥ 8) và mọi `access_token=<...>` trong URL bằng `[đã ẩn]`.

- [ ] **Step 1: Failing tests:** đọc file tạm có 2 Page (1 thiếu token) → trả 1 Page; file không tồn tại → `[]`; JSON hỏng → `[]`; `publicPages` không có khoá `token`; `redact("lỗi tại https://graph.facebook.com/v27.0/1?access_token=EAAB123456789&x=1", ["EAAB123456789"])` không còn chuỗi token (Review Focus 3).
- [ ] **Step 2–5:** FAIL → implement → PASS.
- [ ] **Step 6: Commit** — `feat(analytics): đọc token Page từ cấu hình chat-hub, che token trong lỗi`

---

### Task 3: Gọi Graph và lưu

**Files:**
- Create: `src/analytics/facebook-sync.ts`
- Test: `test/analytics-facebook-sync.test.mts`

**Interfaces:**
- Consumes: `http` từ `src/core/http.ts`; `parsePageInsights`, `parsePosts`, `assertHasData`, `redact` (Task 1–2); `saveBundle` (giai đoạn 1).
- Produces:
  - `type Fetcher = (url: string, params: Record<string, string | number>) => Promise<{ status: number; data: any }>` — mặc định là `http.get`; tham số tiêm vào để test không cần mạng.
  - `syncFacebook(page: { id: string; name: string; token: string }, opts?: { fetcher?: Fetcher; now?: Date; firstRun?: boolean }): Promise<{ rows: number; warnings: string[] }>` — gọi `GET {GRAPH}{page.id}/insights` **từng metric một** (để lỗi một metric không kéo theo các metric khác) với `period=day`, `since`/`until` theo Global Constraints; gọi `/posts` (tối đa 2 trang, dừng nếu `paging.next` lặp lại — Review Focus 4); gọi insights từng bài cho 25 bài mới nhất; `assertHasData`; `saveBundle("facebook", page.id, bundle, { fileName: "Graph API" })`. Mọi `Error` ném ra đều đã qua `redact(message, [page.token])`. Graph trả lỗi mã `190` hoặc `200`/`10` cho insights → ném `Error("Token Facebook hết hạn hoặc thiếu quyền (…)")` với `retryable = false`.

- [ ] **Step 1: Failing tests** (fetcher giả trả theo `url` và `params.metric`):
  - Đường hạnh phúc: 7 metric + 3 bài → `getSummary("facebook", "p1", 0)` có `days` đúng, `posts.length === 3`. **Cần `TEST_DATABASE_URL`**, dùng `withTestDb`.
  - Cả 7 metric trả `data: []` → ném lỗi `retryable === false`, **không** có dòng nào trong `an_daily` (Review Focus 1).
  - 1 metric trả `{ error: { code: 100, message: "(#100) ..." } }` → vẫn lưu 6 metric còn lại, `warnings` có tên metric lỗi (Review Focus 2).
  - Lỗi `190` có chứa token trong message → lỗi ném ra **không chứa token** và `retryable === false` (Review Focus 3).
  - `paging.next` lặp lại cùng URL → dừng, fetcher bị gọi cho `/posts` không quá 2 lần (Review Focus 4).
  - `firstRun: true` gọi `since` cách `until` 90 ngày; `firstRun: false` gọi 14 ngày.
- [ ] **Step 2:** Build + chạy → FAIL. **Step 3:** Implement. **Step 4:** Chạy → PASS.
- [ ] **Step 5: Commit** — `feat(analytics): lấy số liệu Page Facebook qua Graph API`

---

### Task 4: Hàng đợi, lịch ngày và route

**Files:**
- Modify: `src/analytics/index.ts`, `src/http/routes/analytics.ts`
- Test: `test/analytics-queue.test.mts` (thêm), `test/analytics-facebook-pages.test.mts` (thêm)

**Interfaces:**
- Consumes: `listFacebookPages`, `publicPages` (Task 2), `syncFacebook` (Task 3), `getSummary`.
- Produces:
  - `FACEBOOK_SYNC_KIND = "facebook.analytics.sync"`.
  - `requestSync(accountId: string, createdBy?: "human" | "schedule", lookup?: ...)` — **giữ nguyên chữ ký hiện có** cho TikTok; thêm `requestFacebookSync(pageId: string, createdBy?: "human" | "schedule", pages?: () => { id: string }[]): Promise<Task>` (`dedupeKey = "facebook.analytics:" + pageId`, `platform = "facebook"`, `maxAttempts = 2`, ném `Error("Không tìm thấy Page")` nếu Page không có trong cấu hình).
  - Handler `FACEBOOK_SYNC_KIND` dùng `runSync`-kiểu giống TikTok: lỗi cuối cùng ghi `recordFailure("facebook", pageId, redact(message))`.
  - Ticker mới `analytics.facebook.daily` mỗi 6 giờ qua `dueAccounts` (dùng lại) trên các Page có token.
  - Route: `GET /api/analytics/facebook/pages` → `publicPages(listFacebookPages())`; `GET /api/analytics/facebook?page=<id>&days=<n>` → `getSummary("facebook", id, n)`; `POST /api/analytics/facebook/sync` body `{ page }` → `{ taskId, status }`; `GET /api/analytics/facebook/status?page=<id>` → như TikTok.

- [ ] **Step 1: Failing tests:** `requestFacebookSync` hai lần → cùng `id` việc; Page không có → ném `Không tìm thấy Page`; hai Page → hai việc khác nhau (Review Focus 5); handler gặp lỗi không retry → `lastImport.ok === false` và thông báo **không chứa token**.
- [ ] **Step 2–5:** FAIL → implement → PASS (`npx tsc -p tsconfig.json`, rồi test; thêm `dashboard-routes.test.mts` để chắc route không trùng).
- [ ] **Step 6: Commit** — `feat(analytics): việc đồng bộ Facebook, lịch ngày và route /api/analytics/facebook`

---

### Task 5: Tab Facebook

**Files:**
- Create: `apps/dashboard/web/src/tabs/analytics/facebook.tsx`
- Modify: `apps/dashboard/web/src/nav.ts` (thêm `t("an-facebook", "Facebook")` vào hub `analytics`, `TITLES["an-facebook"] = "Phân tích Facebook"`), `apps/dashboard/web/src/tabs/registry.tsx`
- Test: `test/dashboard-nav.test.mts` (có sẵn)

**Interfaces:**
- Consumes: `Summary`, `SyncStatus` (`types.ts`), `lastDays`, `periodChange`, `sum`, `engagementRate` (`metrics.ts`), `LineChart`, `StackedBars`, `HBars` (`charts.tsx`), route Task 4.
- Produces: `FacebookAnalyticsTab()`. Bố cục giống tab TikTok: chọn Page (từ `/api/analytics/facebook/pages`) · khoảng ngày · "Lấy số liệu ngay" · "Cập nhật lúc …"; 5 KPI (Lượt xem `views`, Người xem `reach`, Tương tác `engagements`, Follower mới `follows_new`, Bỏ follow `follows_lost`) kèm `periodChange`; `LineChart` lượt xem theo ngày; `StackedBars` follower mới và bỏ follow; bảng top bài (tiêu đề, ngày đăng, lượt xem, reaction, bình luận, chia sẻ, tương tác). Chưa nối Page nào → thẻ hướng dẫn "Nối Fanpage ở Kênh Chat (Zalo · Telegram) và cấp quyền `read_insights`, `pages_read_engagement`".

- [ ] **Step 1: Failing test:** thêm khoá `an-facebook` vào `nav.ts` (không thêm registry) → `dashboard-nav.test.mts` FAIL.
- [ ] **Step 2:** Viết `facebook.tsx` bằng cách **trích phần dùng chung** (bộ lọc, polling việc, bảng top bài, `Delta`) từ `tiktok.tsx` sang file dùng chung nếu việc trích gọn hơn là sao chép; không đổi hành vi của tab TikTok. Đăng ký registry.
- [ ] **Step 3:** `npm --prefix apps/dashboard/web run typecheck && npm --prefix apps/dashboard/web run build`; chạy `dashboard-nav`, `dashboard-routes` → PASS.
- [ ] **Step 4: Xem bằng mắt** bằng máy chủ giả như giai đoạn 1 (chưa có Page thật): trạng thái chưa nối Page, có dữ liệu, lỗi; kiểm màn 375px không tràn ngang; đổi Page giữa lúc đang lấy không làm kẹt nút.
- [ ] **Step 5: Chạy thật một lần (làm tay, khi có Page):** nối Fanpage trong Kênh Chat với token đủ quyền, bấm "Lấy số liệu ngay". Kỳ vọng: có số trong tab; nếu Graph báo `100` cho metric nào thì sửa `PAGE_METRICS` và ghi vào spec. Chưa có Page → ghi rõ trong báo cáo là **chưa chạy thật**.
- [ ] **Step 6: Commit** — `feat(dashboard): tab Phân tích Facebook`

---

## Self-review

- **Spec coverage (mục 3):** token từ cấu hình chat-hub (T2), quyền và lỗi rõ ràng khi thiếu (T1, T3), metric cấp Page và bài viết (T1, T3), lịch ngày + nút lấy ngay (T4), lưu `an_*` (T3), tab (T5).
- **Kiểu nhất quán:** `ParsedBundle` (giai đoạn 1) ← T1 → `saveBundle` (T3); `Summary` dùng lại nguyên cho route Facebook; khoá `dedupeKey`/kind chỉ định nghĩa ở T4.
- **Rủi ro còn lại:** (1) chưa chạy thật vì chưa có token — tên metric và hai trường `reactions`/`comments` summary chưa được chạy thử; (2) ngày của `end_time` suy theo múi giờ Page, có thể lệch 1 ngày so với Meta Business Suite — kiểm khi chạy thật; (3) Meta còn đang gỡ metric (guide nói thêm đợt "June 15, 2026"), nên `PAGE_METRICS` là chỗ sửa duy nhất.
