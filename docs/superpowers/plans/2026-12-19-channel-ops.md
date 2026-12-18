# Vận hành kênh: chuyển nội dung theo nền tảng, giờ vàng, Evergreen, theo dõi đối thủ — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Một ý tưởng được viết lại cho từng nền tảng. Gợi ý giờ đăng dựa trên số liệu thật của tài khoản. Khi không có bài mới, kho bài Evergreen tự đăng lại bài cũ (có viết lại). Page đối thủ có bài nổi bất thường thì báo về và mở được ngay trong trình soạn bài.

**Architecture:** Mỗi phần là một module nhỏ trong `backend/modules/social`, có hàm thuần để test. Lịch chạy dùng `tasks.registerTicker` (cùng kiểu `startInbox`). AI viết dùng `askWebChat(..., { purpose: "write" })`. Số liệu giờ lấy từ `getSummary(...).activity`.

**Tech Stack:** TypeScript, store JSON (`getDb()`), SQLite cho analytics, Playwright, React.

**Spec:** `docs/superpowers/specs/2026-12-19-growth-roadmap-design.md` (giai đoạn 3)

## Global Constraints

- Giờ vàng mặc định khi chưa có số liệu: `[11, 19, 21]`.
- Evergreen: một bài chỉ được đăng lại sau ít nhất 30 ngày. Bản đăng lại luôn bật `aiRewrite: true`.
- Evergreen chỉ chèn bài khi trong ±3 giờ quanh khung giờ đó, nơi đăng chưa có bài `scheduled` hay `published`.
- Đối thủ: quét mỗi 24 giờ cộng tối đa 2 giờ ngẫu nhiên, đọc 10 bài mới nhất mỗi Page, tối đa 20 Page. Dùng tài khoản người dùng chọn và hạn mức `kind: "read"` (`{ hourly: 10, daily: 40 }`).
- Bài nổi bất thường (outlier): cảm xúc lớn hơn hoặc bằng 3 lần trung vị 20 bài gần nhất của chính Page đó, và có ít nhất 5 bài để so.
- Câu lệnh "làm lại" gửi AI phải có câu: `"Chỉ lấy ý tưởng, viết hoàn toàn bằng lời mới, không chép câu nào."`
- Chạy test: `npm run build:backend && node --test test/<file>.test.mts`.

## Review Focus

1. AI trả JSON thiếu nền tảng hoặc bọc trong ```` ``` ````: phải đọc được khi có rào code, và báo lỗi rõ khi thiếu. Test ở Task 1.
2. Tài khoản chưa có số liệu analytics: dùng giờ mặc định, không lỗi. Test ở Task 2.
3. Kho Evergreen rỗng hoặc toàn bài chưa đủ 30 ngày: không làm gì. Test ở Task 3.
4. Hai khung giờ trùng nhau trong cùng một lượt tick: chỉ tạo một bản đăng lại. Test ở Task 3 (dedupe theo `slotKey`).
5. Số đếm dạng "1,2K", "3,4 Tr", "1.234": đọc đúng. Test ở Task 4.

---

### Task 1: Chuyển một ý tưởng sang từng nền tảng

**Files:**
- Create: `backend/modules/social/social/post-adapt.ts`
- Modify: `backend/modules/social/http/routes/posts.ts` (`POST /api/posts/adapt`)
- Modify: `frontend/src/features/planner/composer/index.tsx` (nút "Viết cho từng nền tảng")
- Test: `test/post-adapt.test.mts`

**Interfaces:**
- Produces:
  ```ts
  export type AdaptPlatform = "facebook" | "tiktok" | "reels" | "youtube"
  export const PLATFORM_RULES: Record<AdaptPlatform, string>
  // facebook: "bài dài 120–250 chữ, xuống dòng dễ đọc, không đặt link trong bài (link để ở bình luận đầu)"
  // tiktok:   "caption dưới 150 ký tự, đúng 4 hashtag ngách"
  // reels:    "tiêu đề giật tít dưới 60 ký tự + 1 câu mô tả"
  // youtube:  "tiêu đề dưới 70 ký tự + mô tả 2–3 câu"
  export function adaptPrompt(idea: string, platforms: AdaptPlatform[]): string
  export function parseAdaptReply(text: string, platforms: AdaptPlatform[]): Record<AdaptPlatform, string>
  export async function adaptPost(idea: string, platforms: AdaptPlatform[]): Promise<Record<AdaptPlatform, string>>
  ```

- [ ] **Step 1: Viết test fail**

```ts
test('parseAdaptReply: đọc JSON trong rào code', () => {
  const r = parseAdaptReply('Đây:\n```json\n{"facebook":"A","tiktok":"B #a #b #c #d"}\n```', ['facebook', 'tiktok']);
  assert.deepEqual(r, { facebook: 'A', tiktok: 'B #a #b #c #d' });
});
test('parseAdaptReply: thiếu nền tảng → lỗi nêu tên', () => {
  assert.throws(() => parseAdaptReply('{"facebook":"A"}', ['facebook', 'tiktok']), /tiktok/);
});
test('adaptPrompt: có ý tưởng và đúng luật của nền tảng được chọn', () => {
  const s = adaptPrompt('Mẹo giữ da không bóng dầu', ['tiktok']);
  assert.ok(s.includes('Mẹo giữ da') && s.includes(PLATFORM_RULES.tiktok) && !s.includes(PLATFORM_RULES.facebook));
});
```

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/post-adapt.test.mts`
Expected: FAIL.

- [ ] **Step 3: Viết module, route và nút**

- `parseAdaptReply`: lấy khối trong rào code (nếu có), nếu không thì từ `{` đầu tới `}` cuối. Kiểm bằng `zod` `z.object` với đúng các khóa được yêu cầu.
- Nút trong composer: hỏi chọn nền tảng, gọi API, rồi hiện từng bản kèm nút "Dùng bản này" (đổ vào `content` của form hiện tại).

- [ ] **Step 4: Chạy, xác nhận pass**

Run: `npm run build:backend && node --test test/post-adapt.test.mts && npm run build:frontend`
Expected: PASS, build không lỗi.

- [ ] **Step 5: Commit**

`git commit -m "feat(posts): viết lại một ý tưởng cho từng nền tảng" -- <các file trên>`

---

### Task 2: Giờ vàng

**Files:**
- Create: `backend/modules/social/analytics/best-time.ts`
- Modify: `backend/modules/social/http/routes/analytics.ts` (`GET /api/analytics/best-time?platform=&account=`)
- Modify: `frontend/src/features/planner/composer/index.tsx` (chip giờ vàng cạnh ô hẹn giờ)
- Test: `test/best-time.test.mts`

**Interfaces:**
- Consumes: `getSummary(platform, account, days)` → `Summary.activity: { day, hour, value }[]`
- Produces:
  ```ts
  export const DEFAULT_HOURS = [11, 19, 21]
  export function bestHours(activity: { hour: number; value: number }[], n?: number): number[]   // n mặc định 3, tăng dần theo giờ
  export function nextSlot(hours: number[], now: Date): Date                                     // lần tới gần nhất, phút 0, sau now ít nhất 15 phút
  export async function bestTime(platform: string, account: string): Promise<{ hours: number[]; source: "data" | "default" }>
  ```

- [ ] **Step 1: Viết test fail**

```ts
test('bestHours: cộng theo giờ qua các ngày, lấy top 3, trả tăng dần', () => {
  const a = [{ hour: 20, value: 50 }, { hour: 20, value: 60 }, { hour: 8, value: 90 }, { hour: 12, value: 70 }, { hour: 3, value: 1 }];
  assert.deepEqual(bestHours(a), [8, 12, 20]);
});
test('bestHours: rỗng → DEFAULT_HOURS', () => { assert.deepEqual(bestHours([]), DEFAULT_HOURS); });
test('nextSlot: cách now dưới 15 phút thì sang giờ kế; hết giờ trong ngày thì sang ngày sau', () => {
  assert.equal(nextSlot([11, 19], new Date('2026-12-19T10:50:00')).getHours(), 19);
  const d = nextSlot([11], new Date('2026-12-19T22:00:00'));
  assert.deepEqual([d.getDate(), d.getHours(), d.getMinutes()], [20, 11, 0]);
});
```

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/best-time.test.mts`
Expected: FAIL.

- [ ] **Step 3: Viết module, route, chip**

`bestTime` đọc `getSummary(platform, account, 28)`. Rỗng thì `{ hours: DEFAULT_HOURS, source: "default" }`. Chip ghi `"Giờ vàng: 11h · 19h · 21h"`, bấm chip thì đặt `scheduledAt = nextSlot(...)`. Nếu `source: "default"` thì thêm chú thích `"(chưa có số liệu)"`.

- [ ] **Step 4: Chạy, xác nhận pass**

Run: `npm run build:backend && node --test test/best-time.test.mts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "feat(analytics): gợi ý giờ vàng từ số liệu hoạt động" -- <các file trên>`

---

### Task 3: Kho bài Evergreen

**Files:**
- Create: `backend/modules/social/social/evergreen.ts`
- Modify: `backend/modules/social/social/posts.ts` (nhận `category?: string`, `evergreen?: boolean`)
- Modify: `backend/modules/social/queue/boot.ts` (gọi `startEvergreen()`)
- Modify: `backend/modules/social/http/routes/posts.ts` (`GET/POST /api/evergreen/slots`, `DELETE /api/evergreen/slots/:id`)
- Modify: `frontend/src/features/planner/composer/index.tsx` (chọn chủ đề và ô "Cho vào kho Evergreen"); `frontend/src/features/planner/calendar.tsx` (khung cài khung giờ)
- Test: `test/evergreen.test.mts`

**Interfaces:**
- Consumes: `bestHours`, `DEFAULT_HOURS` (Task 2)
- Produces:
  ```ts
  export const CATEGORIES = ["Mẹo hay", "Review", "Hài hước", "Bán hàng"]
  export interface EvergreenSlot { id: string; target: { accountId: string; type: string; targetId: string; targetName: string }; hours: number[]; category: string | null; active: boolean }
  export function pickEvergreen(posts: Post[], o: { category: string | null; targetKey: string; now: number }): Post | null
  export function slotBusy(posts: Post[], targetKey: string, at: number): boolean       // ±3 giờ đã có bài scheduled/published
  export function recyclePost(src: Post, slot: EvergreenSlot, at: Date, newId: string): Post
  export async function evergreenTick(now?: Date): Promise<number>                       // số bài đã tạo
  export function startEvergreen(): void                                                 // registerTicker("evergreen", 10 * 60_000, ...)
  ```
  `Post` là kiểu bài trong `posts.ts`. Bài đăng lại có thêm `recycledFrom: string`; bài gốc có thêm `lastRecycledAt: string`.

- [ ] **Step 1: Viết test fail**

```ts
const now = Date.parse('2026-12-19T11:00:00');
const day = 86400_000;
const p = (id, extra = {}) => ({ id, status: 'published', evergreen: true, category: 'Mẹo hay', publishedAt: new Date(now - 60 * day).toISOString(), targets: [], results: {}, ...extra });
test('pickEvergreen: chỉ bài evergreen đã đăng, đúng chủ đề, cách lần đăng lại cuối ≥ 30 ngày; ưu tiên lần đăng lại cũ nhất', () => {
  const posts = [p('a', { lastRecycledAt: new Date(now - 40 * day).toISOString() }), p('b', { lastRecycledAt: new Date(now - 90 * day).toISOString() }),
    p('c', { lastRecycledAt: new Date(now - 5 * day).toISOString() }), p('d', { evergreen: false }), p('e', { category: 'Review' })];
  assert.equal(pickEvergreen(posts, { category: 'Mẹo hay', targetKey: 'a1:page:p1', now }).id, 'b');
});
test('pickEvergreen: bài mới đăng chưa đủ 30 ngày và kho rỗng → null', () => {
  assert.equal(pickEvergreen([p('x', { publishedAt: new Date(now - 3 * day).toISOString() })], { category: null, targetKey: 'k', now }), null);
  assert.equal(pickEvergreen([], { category: null, targetKey: 'k', now }), null);
});
test('slotBusy: có bài scheduled cùng nơi trong ±3 giờ → true', () => {
  const t = { accountId: 'a1', type: 'page', targetId: 'p1' };
  assert.equal(slotBusy([{ id: 's', status: 'scheduled', scheduledAt: new Date(now + 2 * 3600_000).toISOString(), targets: [t] }], 'a1:page:p1', now), true);
  assert.equal(slotBusy([{ id: 's', status: 'scheduled', scheduledAt: new Date(now + 4 * 3600_000).toISOString(), targets: [t] }], 'a1:page:p1', now), false);
});
test('recyclePost: bản mới scheduled, aiRewrite, results rỗng, recycledFrom, không sửa bài gốc', () => {
  const src = p('a', { content: 'x', results: { k: { status: 'ok' } } });
  const r = recyclePost(src, { id: 's1', target: { accountId: 'a1', type: 'page', targetId: 'p1', targetName: 'P' }, hours: [11], category: null, active: true }, new Date(now), 'n1');
  assert.deepEqual([r.id, r.status, r.aiRewrite, r.recycledFrom, Object.keys(r.results).length, r.targets.length], ['n1', 'scheduled', true, 'a', 0, 1]);
  assert.equal(src.results.k.status, 'ok');
});
```

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/evergreen.test.mts`
Expected: FAIL.

- [ ] **Step 3: Viết `evergreen.ts`**

- `evergreenTick`: với mỗi slot đang bật, giờ hiện tại thuộc `slot.hours` và `!slotBusy` thì lấy `pickEvergreen`, rồi `recyclePost` với `scheduledAt` cách hiện tại 5 phút.
- Ghi vào `getDb().posts`, đặt `lastRecycledAt` cho bài gốc, `saveDb()`.
- Mỗi slot chỉ chạy một lần mỗi giờ: lưu `getDb().evergreenRuns[slotKey] = "YYYY-MM-DDTHH"`.
- Publisher có sẵn sẽ tự viết lại bằng AI khi đăng (`aiRewrite`). Lưu ý `rewritePost` hiện chỉ viết lại cho đích `group`, nên phải sửa `publishPost` để bài có `recycledFrom` được viết lại cho mọi loại đích.

- [ ] **Step 4: Chạy, xác nhận pass**

Run: `npm run build:backend && node --test test/evergreen.test.mts test/publisher-queue.test.mts`
Expected: PASS.

- [ ] **Step 5: Giao diện**

- Composer: chọn chủ đề (`CATEGORIES`) và ô đánh dấu "Cho vào kho Evergreen".
- Lịch đăng: thêm nút "Kho Evergreen" mở khung cài slot gồm nơi đăng, khung giờ (gợi sẵn giờ vàng từ Task 2) và chủ đề.
- Bài đăng lại có nhãn "♻ Đăng lại" trên lịch.

- [ ] **Step 6: Commit**

`git commit -m "feat(posts): kho bài Evergreen tự đăng lại vào khung giờ trống" -- <các file trên>`

---

### Task 4: Theo dõi Page đối thủ

**Files:**
- Create: `backend/modules/social/social/competitors.ts`
- Modify: `backend/modules/social/social/browser.ts` (`collectFeed` trả thêm `reactions: number | null`)
- Modify: `backend/modules/social/http/routes/marketing.ts` (`GET/POST /api/competitors`, `DELETE /api/competitors/:id`, `POST /api/competitors/:id/scan`)
- Create: `frontend/src/features/lab/competitors.tsx`; gắn vào `ResearchTab` (`frontend/src/features/lab/research`, tab `lab-research`)
- Test: `test/competitors.test.mts`

**Interfaces:**
- Consumes: `readTimelinePosts` (đã có), `openComposer` (`frontend/src/features/planner/open-composer.ts`)
- Produces:
  ```ts
  export function parseCount(s: string): number | null      // "1,2K"→1200, "3,4 Tr"→3400000, "1.234"→1234, "12"→12, ""→null
  export interface CompetitorPost { url: string; text: string; reactions: number | null; seenAt: string }
  export interface Competitor { id: string; url: string; label: string; accountId: string; posts: CompetitorPost[]; lastScanAt: string | null; nextAt: string | null }
  export function findOutliers(history: CompetitorPost[], latest: CompetitorPost[], factor?: number): CompetitorPost[]
  export function remakePrompt(post: CompetitorPost): string
  export async function scanCompetitor(id: string): Promise<{ added: number; outliers: CompetitorPost[] }>
  export function startCompetitors(): void
  ```

- [ ] **Step 1: Viết test fail**

```ts
test('parseCount', () => {
  assert.deepEqual(['1,2K', '3,4 Tr', '1.234', '12', '', '2 N'].map(parseCount), [1200, 3400000, 1234, 12, null, 2000]);
});
test('findOutliers: ≥ 3× trung vị, cần ≥ 5 bài lịch sử, bỏ bài không có số', () => {
  const h = [10, 12, 8, 11, 9].map((r, i) => ({ url: `h${i}`, text: '', reactions: r, seenAt: '' }));
  const latest = [{ url: 'x', text: '', reactions: 40, seenAt: '' }, { url: 'y', text: '', reactions: 25, seenAt: '' }, { url: 'z', text: '', reactions: null, seenAt: '' }];
  assert.deepEqual(findOutliers(h, latest).map((p) => p.url), ['x']);
  assert.deepEqual(findOutliers(h.slice(0, 4), latest), []);
});
test('remakePrompt có câu cấm chép', () => { assert.ok(remakePrompt({ url: 'u', text: 'abc', reactions: 1, seenAt: '' }).includes('không chép câu nào')); });
```

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/competitors.test.mts`
Expected: FAIL.

- [ ] **Step 3: Viết module**

- `collectFeed`: trong mỗi bài, đọc nhãn có `aria-label` khớp `/(Tất cả cảm xúc|All reactions)/i` (hoặc chữ ngay cạnh) rồi đưa qua `parseCount`. Viết bản riêng của `parseCount` bên trong `page.evaluate` chỉ để lấy chuỗi; việc đổi số làm ở phía Node.
- `scanCompetitor`: `checkAccount(accountId, now, { kind: "read", hourly: 10, daily: 40 })`, rồi `readTimelinePosts(account, url, { limit: 10 })` và `recordAction(..., { kind: "read" })`.
- Gộp bài theo `url`, giữ 40 bài. Có outlier thì `log("info", ...)` và `emit("competitor.viral", ...)`; thêm `"competitor.viral"` vào `EVENTS` trong `ai/studio.ts`.
- `startCompetitors` dùng `registerTicker("competitors", 30 * 60_000, ...)` và chỉ quét Page đã tới `nextAt`.

- [ ] **Step 4: Chạy, xác nhận pass**

Run: `npm run build:backend && node --test test/competitors.test.mts`
Expected: PASS.

- [ ] **Step 5: Giao diện**

- Thêm/xóa Page đối thủ (link và tài khoản dùng để đọc), tối đa 20.
- Danh sách bài nổi bật kèm số cảm xúc và mức "×N so với thường".
- Nút "Viết bản của mình": gọi `askWebChat` qua route `POST /api/competitors/remake` với `remakePrompt`, rồi `openComposer({ content })`.
- Nút "Làm video": chuyển sang Video Studio với `topic` là tóm tắt bài.

- [ ] **Step 6: Commit**

`git commit -m "feat(research): theo dõi Page đối thủ và báo bài nổi bất thường" -- <các file trên>`
