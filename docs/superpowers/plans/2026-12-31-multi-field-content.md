# Một app, nhiều lĩnh vực — kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Một app phục vụ nhiều lĩnh vực: mỗi lĩnh vực có hồ sơ, ý tưởng, đối thủ, lịch Page, video riêng, và bài không đăng nhầm Page.

**Architecture:** Giao diện gửi mã lĩnh vực trong header. Một middleware ở `server.ts` kiểm mã và mở `AsyncLocalStorage`; các hàm đọc hồ sơ, ngữ cảnh, bảng giá tự lấy theo đó nên nơi gọi giữ nguyên. Bản ghi của lĩnh vực khác mặc định mang `fieldId`; việc chạy nền lấy mã từ bản ghi.

**Tech Stack:** Node 26, NestJS/Express, TypeScript strict, SQLite, React + Vite, `node:test`, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-31-shop-context-in-content-design.md` (đã duyệt 31/12/2026). Đọc cả hai.

## Global Constraints

- **Trước khi bắt đầu:** phần bảng giá tour (`tour-prices.mts`, `public-api.mts`, `post-scheduler.mts`) và phần gộp cách dùng ảnh của Video Studio phải được commit. Làm trên nhánh riêng `feat/multi-field`.
- Bước Commit chỉ chạy khi chủ shop đã cho phép commit. Stage đúng tệp của task, không `git add -A`.
- Chưa xong Task 9 thì không thêm lĩnh vực thứ hai trên dữ liệu thật.
- Lĩnh vực mặc định: mã `default`, tên "Du lịch". Bản ghi thiếu `fieldId` là của mặc định; **không** ghi `fieldId` cho mặc định, không ghi lại dữ liệu cũ.
- Chỉ có một lĩnh vực thì màn hình, prompt và dữ liệu ghi ra giống hệt hiện tại.
- Mã lạ trả lỗi 400 `Lĩnh vực này không còn. Tải lại trang.`, không âm thầm dùng mặc định.
- Bot, Hộp thư, CRM, chăm khách, Trợ lý AI tự chạy luôn ở mặc định, kể cả khi nút đang chọn lĩnh vực khác.
- Không thêm dependency. Test dùng AI giả, Facebook giả, dữ liệu giả.
- Lệnh test lẻ: `npm run build && node --import ./test/helpers/env.mts --test test/<tệp>`. Dưới đây viết tắt là `T <tệp>`.

## Review Focus

1. Trình duyệt nhớ một lĩnh vực đã bị xoá: app phải mở được và về mặc định, không lỗi mọi màn (Task 1, 3).
2. Đang chọn Thời trang mà mở Hộp thư hoặc chat thử: câu trả lời vẫn theo hồ sơ du lịch (Task 2).
3. Phiên hội đồng của ý du lịch được bấm chốt khi nút đang ở Thời trang: vẫn ra bài du lịch, ý vẫn thành `used` (Task 8).
4. Chế độ "AI tự làm": bình luận dưới bài thời trang không được tự trả lời bằng tài liệu tour (Task 5).
5. Sửa bài đã đăng (ví dụ bật "đăng lại") sau khi Page đổi lĩnh vực: vẫn lưu được (Task 4).

## Bản đồ tệp

| Tệp | Việc |
| --- | --- |
| `shared/fields.ts` (mới) | Hằng số và kiểu dùng chung hai phía |
| `backend/infrastructure/fields.ts` (mới) | Danh sách lĩnh vực, lĩnh vực đang chạy, Page thuộc lĩnh vực nào |
| `backend/infrastructure/field-request.ts` (mới) | Middleware đọc header |
| `backend/modules/social/social/page-fields.ts` (mới) | Page đã biết, gán Page, câu báo sai Page |
| `backend/modules/social/http/routes/fields.ts` (mới) | `/api/fields` |
| `frontend/src/shared/lib/field.ts` (mới) | Mã đang chọn, nhớ trong trình duyệt |
| `frontend/src/dashboard/field-context.tsx` (mới) | `FieldProvider`, `useFields` |
| `frontend/src/features/chat-hub/fields-card.tsx` (mới) | Thêm, đổi tên, xoá lĩnh vực, gán Page |
| `frontend/src/dashboard/profile-reminder.tsx` (mới) | Dòng nhắc hồ sơ trống |
| `backend/migrations/055-video-fields.sql` (mới) | Lĩnh vực của dự án và video |

---

## Bước 1 — Lĩnh vực, hồ sơ, nút chọn, dòng nhắc

### Task 1: Lõi lĩnh vực và middleware

**Files:**
- Create: `shared/fields.ts`, `backend/infrastructure/fields.ts`, `backend/infrastructure/field-request.ts`
- Modify: `backend/server.ts` (sau `cors(req, res)`), `backend/modules/social/http/router.ts` (`access-control-allow-headers`), `backend/modules/video-studio/gateway.mts:47` (cùng header)
- Test: `test/fields.test.mts`

**Interfaces — Produces:**

```ts
// shared/fields.ts
export const FIELD_HEADER = "x-field-id";
export const DEFAULT_FIELD_ID = "default";
export interface FieldInfo { id: string; name: string; tiktok: string; brief: string; persona: string }
export interface PageInfo { id: string; name: string; fieldId: string | null } // null = chưa gán

// backend/infrastructure/fields.ts
export function listFields(): FieldInfo[];                       // mặc định luôn đứng đầu
export function hasField(id: string): boolean;
export function currentFieldId(): string;                        // ngoài ALS = "default"
export function runInField<T>(id: string, work: () => T): T;     // mã lạ thì throw
export function fieldIdOf(record: { fieldId?: string }): string;
export function inCurrentField(record: { fieldId?: string }): boolean;
export function fieldStamp(): { fieldId?: string };              // {} khi là mặc định
export function fieldSettings(): Record<string, any>;            // mặc định: db.settings; khác: bản ghi lĩnh vực
export function addField(name: string): FieldInfo;
export function updateField(id: string, patch: { name?: unknown; tiktok?: unknown; brief?: unknown; persona?: unknown }): FieldInfo;
export function deleteField(id: string): Promise<void>;
export function registerFieldUse(label: string, count: (fieldId: string) => number | Promise<number>): void;
export function pageFieldId(pageId: string): string | null;

// backend/infrastructure/field-request.ts
export function fieldMiddleware(req: IncomingMessage, res: ServerResponse, next: () => void): void;
```

Lưu ở `getDb().fields: { id, name, tiktok?, profile?, brief?, persona?, pagePlan?, ideas? }[]` (thiếu thì coi như chỉ có Du lịch) và `getDb().pageFields: Record<pageId, fieldId>`. Mã mới tạo bằng `id("field")`.

`pageFieldId`: chỉ có một lĩnh vực thì luôn trả `default`; từ hai trở lên thì trả `pageFields[pageId] ?? null`.

`fieldMiddleware`: bỏ qua header khi `isForwarded(req.headers)` hoặc đường dẫn là `/api/fields…`. Có header mà `!hasField` thì trả 400. Chỉ mở `runInField` cho các đường dẫn nội dung, còn lại chạy mặc định:

```ts
const FIELD_PATHS = /^\/(api\/(business|brain|write|research|ideas|page-plan|competitors|posts|content-review)|chat-hub\/api\/(business-profile|status)|video-studio)(\/|$)/;
```

- [ ] **Step 1: Viết test**

```ts
test("hai việc chạy cùng lúc giữ đúng lĩnh vực qua await", withTestDb(async () => {
  await initializeStore();
  const { id } = addField("Thời trang");
  const read = (field: string) => runInField(field, async () => { await delay(5); return currentFieldId(); });
  assert.deepEqual(await Promise.all([read(id), read("default")]), [id, "default"]);
  assert.equal(currentFieldId(), "default");
  assert.deepEqual(runInField(id, fieldStamp), { fieldId: id });
  assert.deepEqual(fieldStamp(), {});
  assert.throws(() => runInField("khong-co", () => 1), /không còn/);
}));

test("chỉ có Du lịch: Page nào cũng thuộc mặc định; không xoá được mặc định", withTestDb(async () => {
  await initializeStore();
  assert.deepEqual(listFields().map((f) => [f.id, f.name]), [["default", "Du lịch"]]);
  assert.equal(pageFieldId("p1"), "default");
  await assert.rejects(deleteField("default"), /mặc định/);
}));

test("còn dữ liệu thì không xoá và nói rõ còn gì", withTestDb(async () => {
  await initializeStore();
  const { id } = addField("Thời trang");
  registerFieldUse("mục thử", (f) => (f === id ? 2 : 0));
  await assert.rejects(deleteField(id), /2 mục thử/);
}));

test("server: mã lạ trả 400, /api/fields vẫn đọc được", withTestDb(async () => {
  await initializeStore(); await flushDb();
  const server = await startMainServer();
  try {
    const headers = { "x-field-id": "khong-co" };
    assert.equal((await fetch(server.base + "/api/ideas", { headers })).status, 400);
    assert.notEqual((await fetch(server.base + "/api/fields", { headers })).status, 400);
    assert.equal((await fetch(server.base + "/api/ideas")).status, 200);
  } finally { await server.close(); }
}));
```

- [ ] **Step 2:** `T fields.test.mts` → FAIL, chưa có module `fields.js`.
- [ ] **Step 3: Viết ba tệp theo Interfaces**, gắn `app.use(fieldMiddleware)` ngay sau middleware cors. `updateField` cắt tên và TikTok 100 ký tự, `brief` 4000, `persona` 1000; tên trống hoặc trùng tên thì throw; `brief`/`persona` của mặc định thì throw `Sửa ở trang Trợ lý AI và Chatbot`. `listFields()` trả `brief`, `persona` rỗng cho mặc định.
- [ ] **Step 4:** `T fields.test.mts` → PASS. `npm run typecheck` → không lỗi.
- [ ] **Step 5: Commit** `feat: giữ lĩnh vực đang chọn cho từng request`

### Task 2: Hồ sơ, ngữ cảnh viết bài và bảng giá theo lĩnh vực

**Files:**
- Modify: `backend/modules/chat-hub/public-api.mts` (`readBusinessProfile`, `updateBusinessBrand`, `tourPriceBlock`, `tourPostProblem`), `chat-hub/http/controllers/settings.controller.mts:114-127`, `chat-hub/http/controllers/status.controller.mts:21`
- Modify: `backend/modules/social/ai/javis.ts` (`brain`, `context`, `saveNote`, `write`), `social/ai/lab.ts` (`listResearch`, `startResearch`), `social/social/facebook-post-rules.ts` (`favoritePosts`)
- Test: `test/field-context.test.mts`; giữ xanh `test/prompt-content-rules.test.mts`, `test/chat-hub-server-characterization.test.mts`, `test/tour-price-block.test.mts`

**Interfaces:**
- Consumes: Task 1.
- Produces: `writeBusinessProfile(profile: BusinessProfile | null): void`; `readProfileForm(): { businessProfile: BusinessProfile | null; businessProfileDraft: Record<string, string> | null }` (cả hai trong `public-api.mts`).

Quy tắc: `currentFieldId() === DEFAULT_FIELD_ID` thì đọc, ghi `config.json` như cũ; khác thì đọc, ghi `fieldSettings().profile`. `context()` lấy `brief` và `persona` từ `fieldSettings()` khi không phải mặc định. Ghi nhớ, bài viết AI, nghiên cứu lọc bằng `inCurrentField` và ghi kèm `...fieldStamp()`. `brain().chatbot` luôn trả cấu hình chatbot chung. `tourPriceBlock()` và `tourPostProblem()` trả `""` ngoài mặc định.

- [ ] **Step 1: Viết test**

```ts
// seed: hồ sơ du lịch {name:"Biển Xanh", industry:"du lịch"}, bảng giá "Tour Hà Giang 3.990.000đ",
// ghi nhớ cho khách "Đón tại Mỹ Đình", bài mẫu "Hà Giang mùa hoa"; Thời trang: {name:"Mặc Đẹp", industry:"thời trang"}
test("prompt hai lĩnh vực chạy cùng lúc không lẫn nhau", withTestDb(async () => {
  const fashion = await seedTwoFields();
  const prompt = (f: string) => runInField(f, async () => { await delay(5); return [context(), facebookPostRules(), tourPriceBlock()].join("\n"); });
  const [a, b] = await Promise.all([prompt("default"), prompt(fashion)]);
  for (const text of ["Biển Xanh", "Đón tại Mỹ Đình", "Hà Giang mùa hoa", "3.990.000"]) { assert.ok(a.includes(text)); assert.ok(!b.includes(text)); }
  assert.ok(b.includes("Mặc Đẹp")); assert.ok(!a.includes("Mặc Đẹp"));
}));

test("ghi hồ sơ thời trang không đụng config.json của du lịch", withTestDb(async () => {
  const fashion = await seedTwoFields();
  runInField(fashion, () => updateBusinessBrand({ usp: "Đổi size miễn phí" }));
  assert.equal(readBusinessProfile()?.usp, undefined);
  assert.equal(runInField(fashion, readBusinessProfile)?.usp, "Đổi size miễn phí");
}));

test("bài thời trang ghi giá không bị đối chiếu bảng tour", withTestDb(async () => {
  const fashion = await seedTwoFields();
  assert.equal(runInField(fashion, () => tourPostProblem("Tour Hà Giang 1.000.000đ")), "");
}));

test("server: lưu và đọc hồ sơ qua HTTP theo header; chat thử vẫn là du lịch", withTestDb(async () => { /* startMainServer */
  // POST /chat-hub/api/business-profile kèm x-field-id = thời trang → 200
  assert.equal((await status(fashion)).config.businessProfile.name, "Mặc Đẹp");
  assert.equal((await status()).config.businessProfile.name, "Biển Xanh");
  assert.equal((await getJson("/api/business", fashion)).industry, "thời trang");
}));
```

Thêm test hàm `chatPrompt([{ role: "user", content: "giá?" }])` gọi ngoài ALS chứa "Biển Xanh", và `FIELD_PATHS` không khớp `/api/chatbot/test`, `/api/inbox`, `/api/agent/runs`, `/api/approvals`.

- [ ] **Step 2:** `T field-context.test.mts` → FAIL ở "không lẫn nhau".
- [ ] **Step 3: Sửa theo quy tắc trên.** Hai controller chỉ đổi chỗ đọc, ghi sang `readProfileForm()` và `writeBusinessProfile()`; mẫu câu lỗi giữ nguyên.
- [ ] **Step 4:** Chạy lại cùng ba tệp test giữ xanh → PASS hết.
- [ ] **Step 5: Commit** `feat: hồ sơ và ngữ cảnh viết bài theo lĩnh vực`

### Task 3: `/api/fields`, nút chọn, thẻ lĩnh vực, dòng nhắc

**Files:**
- Create: `backend/modules/social/http/routes/fields.ts` (thêm vào `routes/index.ts`), bốn tệp frontend trong bản đồ (trừ phần gán Page)
- Modify: `frontend/src/shared/lib/http.ts`, `frontend/src/dashboard/api.ts`, `frontend/src/app/app.tsx`, `frontend/src/app/layout/topbar.tsx`, `frontend/src/features/chat-hub/index.tsx`, `business-profile-card.tsx`, `frontend/src/features/javis/write.tsx`, `frontend/src/features/video-studio/create/step-source.tsx`
- Modify (khoá nháp): `planner/composer/draft.ts`, `planner/composer/other-platforms.tsx`, `content-review/api.ts`, `video-studio/studio-page.tsx`
- Test: `test/fields.test.mts`, `test/frontend-data.test.mts`, `test/dashboard-smoke.mts`

**Interfaces — Produces:**

```ts
// HTTP: GET /api/fields → { fields: FieldInfo[]; pages: PageInfo[] } (pages = [] tới Task 4)
//       POST /api/fields {name} · PATCH /api/fields/:id · DELETE /api/fields/:id
// frontend/src/shared/lib/field.ts
export function getFieldId(): string;            // localStorage "channelcue.field"; bị chặn thì giữ trong bộ nhớ
export function setFieldId(id: string): void;
export function fieldHeaders(): Record<string, string>; // {} khi là mặc định
export function fieldKey(key: string): string;   // mặc định giữ nguyên key, khác thì `${key}:${id}`
// frontend/src/shared/lib/http.ts
export function pendingWrites(): number;         // số request khác GET đang chờ, mọi client
// frontend/src/dashboard/field-context.tsx
export function useFields(): { fields: FieldInfo[]; pages: PageInfo[]; current: FieldInfo; select(id: string): void; reload(): Promise<void> };
// frontend/src/dashboard/profile-reminder.tsx
export function needsProfile(s: { data?: { industry?: string }; error?: string; loading: boolean }): boolean;
export function ProfileReminder(): JSX.Element | null;
```

Quyết định:
- `FieldProvider` bọc ngoài `AppProvider`, chờ `GET /api/fields` xong (kể cả lỗi) rồi mới vẽ con. Mã nhớ không có trong danh sách thì `setFieldId("default")` trước khi vẽ. Phản hồi thiếu `fields` thì coi như chỉ có Du lịch.
- Đổi lĩnh vực: `PageHost` nhận `key={current.id}` để mọi màn tải lại. Khi `pendingWrites() > 0` thì hỏi trước: "Đang có việc AI chạy. Đổi lĩnh vực thì kết quả không hiện ở màn này nữa. Vẫn đổi?".
- Nút chọn: `Select` có `aria-label="Lĩnh vực"` ở đầu cụm điều khiển của `Topbar`, chỉ hiện khi `fields.length > 1`.
- `createHttp.request` gắn `fieldHeaders()` lúc gọi. Khoá chống nhấp đúp ở `dashboard/api.ts` thêm `getFieldId()`.
- Thẻ lĩnh vực đặt trên thẻ hồ sơ: tên, tài khoản TikTok, nút Thêm, Xoá; lĩnh vực khác mặc định có thêm ô "Mô tả thêm cho AI" (`brief`) và "Giọng và cách xưng hô" (`persona`). Xoá phải xác nhận, nói rõ ý tưởng, đối thủ, ghi nhớ và bản nháp AI của lĩnh vực đó mất theo; `deleteField` xoá đúng các bản ghi đó.
- Dòng nhắc: chữ "AI chưa biết lĩnh vực này bán gì nên dễ viết chung chung.", nút "Điền hồ sơ" gọi `navigateTo("business-profile")`. Tải lại khi có sự kiện `PROFILE_EVENT` (thêm vào `badge-events.ts`, bắn sau khi lưu hoặc xoá hồ sơ) và khi cửa sổ được focus.

- [ ] **Step 1: Viết test**

```ts
// frontend-data.test.mts
test("request mang mã lĩnh vực lúc bấm; mặc định thì không gửi", async (t) => { /* server ghi lại headers */
  await client.json("POST", "/a", {}); assert.equal(seen[0]["x-field-id"], undefined);
  setFieldId("field_2");
  const sent = client.json("POST", "/b", {}); setFieldId("default"); await sent;
  assert.equal(seen[1]["x-field-id"], "field_2");
});
test("cùng một lệnh ở hai lĩnh vực là hai lệnh", …); // api("POST","/x",{a:1}) ở hai mã trong 800 ms → server nhận 2
test("dòng nhắc chỉ hiện khi đã tải xong và thiếu ngành", () => {
  assert.equal(needsProfile({ loading: true }), false);
  assert.equal(needsProfile({ loading: false, error: "x" }), false);
  assert.equal(needsProfile({ loading: false, data: {} }), true);
  assert.equal(needsProfile({ loading: false, data: { industry: "thời trang" } }), false);
});
// fields.test.mts, qua server
assert.equal((await post("/api/fields", { name: "Thời trang" })).status, 200);
assert.equal((await post("/api/fields", { name: "Thời trang" })).status, 400);
```

`dashboard-smoke.mts`: một lĩnh vực thì không có nút "Lĩnh vực"; trả hai lĩnh vực thì có, chọn xong request sau mang header; `localStorage` có sẵn mã đã xoá thì trang vẫn mở và mã về `default`; hồ sơ trống thì dòng nhắc hiện ở Viết bài và Tạo video, lưu hồ sơ rồi quay lại Tạo video thì mất.

- [ ] **Step 2:** `T fields.test.mts test/frontend-data.test.mts` → FAIL.
- [ ] **Step 3: Viết theo Interfaces và quyết định trên.** Thay khoá nháp bằng `fieldKey(...)`; map `memory` trong `draft.ts` cũng dùng khoá đó.
- [ ] **Step 4:** Test trên → PASS. `npm run build:frontend && node test/dashboard-smoke.mts` → xong không lỗi. Xem bằng mắt ở rộng 390 và 1440.
- [ ] **Step 5: Commit** `feat: chọn lĩnh vực ở đầu trang và nhắc khi hồ sơ trống`

---

## Bước 2 — Gán Page, chặn đăng nhầm

### Task 4: Gán Page và kiểm ở mọi đường của Social

**Files:**
- Create: `backend/modules/social/social/page-fields.ts`
- Modify: `social/social/posts.ts` (`clean`, `updatePost`), `publisher.ts` (`publishTarget`, chỗ gọi `publishPost`), `sheet-posts.ts` (`syncRow`), `evergreen.ts` (`recyclePost`, `createEvergreenSlot`, `evergreenTick`), `post-images.ts`, `page-plan.ts` (`savePagePlan`), `http/routes/fields.ts`
- Test: `test/page-fields.test.mts`; giữ xanh `test/evergreen.test.mts`, `test/sheet-posts.test.mts`, `test/publisher-guards.test.mts`, `test/publisher-queue.test.mts`, `test/post-content.test.mts`

**Interfaces — Produces:**

```ts
type AnyTarget = { type: string; targetId: string; targetName?: string; actAs?: string };
export function knownPages(): PageInfo[];  // pagesCache của tài khoản, đích của bài và lịch, listConnectedFacebookPages()
export function assignPage(pageId: string, fieldId: string): void;
export function targetsProblem(targets: AnyTarget[], fieldId: string): string; // "" = được
export function createField(name: string): FieldInfo; // addField + gán Page đang có vào mặc định; route dùng hàm này
// posts.ts
export function updatePost(postId: string, patch: Record<string, any>, fieldId?: string): Post;
// HTTP: PATCH /api/fields/pages/:pageId { fieldId }
```

Quy tắc:
- `createField`: khi trước đó chỉ có một lĩnh vực, mọi Page của `knownPages()` chưa có trong `pageFields` được gán `default`. Page xuất hiện sau đó là "chưa gán".
- `targetsProblem` xét `targetId` của đích `page` và `actAs` của đích `group`; bỏ qua nhóm thường và trang cá nhân. Câu báo: `Page "X" chưa gán lĩnh vực. Gán ở Hồ sơ doanh nghiệp.` hoặc `Page "X" thuộc lĩnh vực Du lịch, bài này thuộc Thời trang.`
- `clean`: bài mới lấy `fieldStamp()`, bài cũ giữ `prev.fieldId`; bỏ qua `input.fieldId`. Gọi `targetsProblem`, trừ khi trạng thái sau sửa là `published`.
- `publishTarget` gọi `targetsProblem` đầu tiên, trước hạn mức và trước khi mở trình duyệt. `publishPost` và tạo ảnh chạy trong `runInField(fieldIdOf(post), …)`.
- Sheet: lĩnh vực là của Page đầu tiên trong dòng, không có Page thì mặc định; truyền vào `runInField` khi tạo và `updatePost(..., fieldId)` khi sửa.
- Đăng lại định kỳ: bản mới chép `fieldId` của bài gốc; `evergreenTick` chỉ chọn bài có `targetsProblem([slot.target], fieldIdOf(p)) === ""`. Tạo khung giờ cho Page chưa gán thì từ chối.
- `assignPage` từ chối khi Page còn bài `review`, `scheduled`, `publishing` (`Page còn 3 bài chờ đăng. Đăng hoặc xoá xong rồi đổi.`) hoặc đang là Page của lịch tự động (`Page đang dùng trong Lịch đăng Page của Du lịch. Chọn Page khác ở đó trước.`).
- `registerFieldUse("Page", …)`, `("bài", …)`, `("ý ở hội đồng", …)`.

- [ ] **Step 1: Viết test** (`p1` của Du lịch, `p2` gán Thời trang, `p3` chưa gán)

```ts
const toP1 = { content: "Áo mới", targets: [page("p1")] };
await assert.rejects(async () => runInField(fashion, () => createPost(toP1)), /Page "p1" thuộc lĩnh vực Du lịch, bài này thuộc Thời trang/);
const post = runInField(fashion, () => createPost({ ...toP1, targets: [page("p2")], status: "review" }));
assert.equal(post.fieldId, fashion);
assert.throws(() => updatePost(post.id, { targets: [page("p1")] }), /Du lịch/);             // sửa, ngoài ALS
await assert.rejects(approvePost(post.id, { targets: [page("p1")] }), /Du lịch/);           // duyệt
assert.throws(() => runInField(fashion, () => createPost({ ...toP1, targets: [group("g1", { actAs: "p1" })] })), /Du lịch/);
assert.ok(runInField(fashion, () => createPost({ ...toP1, targets: [group("g1")] })));       // nhóm thường
assert.throws(() => createPost({ ...toP1, targets: [page("p3")] }), /chưa gán lĩnh vực/);
assert.throws(() => assignPage("p2", "default"), /1 bài chờ đăng/);
```

Các test riêng, cùng tệp:
- *trước khi đăng*: đẩy thẳng vào `getDb().posts` một bài thời trang nhắm `p1`, thay `io.createPost` bằng hàm đếm, `publishPost` → 0 lần gọi, kết quả của đích là lỗi "Du lịch".
- *Sheet*: dòng nhắm `p2` tạo bài có `fieldId === fashion`; đổi đích dòng đó sang `p1` thì bài về mặc định; dòng nhắm cả `p1` và `p2` báo lỗi.
- *đăng lại*: bài gốc thời trang, khung giờ `p1` → 0 bài; khung giờ `p2` → 1 bài, `fieldId === fashion`.
- *bài đã đăng*: bài `published` ở `p2`, đổi `p2` về Du lịch, `updatePost(id, { evergreen: true })` không lỗi.
- *một lĩnh vực*: `createPost` tới Page bất kỳ thành công và không có khoá `fieldId`.
- *Page đang có*: `createField` lần đầu gán Page trong `pagesCache` vào mặc định.

- [ ] **Step 2:** `T page-fields.test.mts` → FAIL.
- [ ] **Step 3: Viết theo quy tắc trên.**
- [ ] **Step 4:** Chạy lại cùng năm tệp giữ xanh → PASS.
- [ ] **Step 5: Commit** `feat: chặn đăng bài sang Page của lĩnh vực khác`

### Task 5: Kênh Chat và trả lời tự động

**Files:**
- Modify: `chat-hub/domain/post-channels.mts` (kind `fb`, `ig`; kiểu `PostChannelInfo`), `chat-hub/domain/post-scheduler.mts` (`targetChannels`), `chat-hub/domain/reply-engine.mts` (`replyBlocker`, lý do ở `handleIncoming`), `social/social/customer-care.ts` (`inboxVerdict`, `listPending`)
- Test: `test/chat-hub-post-channels.test.mts`, `test/chat-hub-reply-engine.test.mts`, `test/page-fields.test.mts`

**Interfaces:** Consumes `pageFieldId`, `runInField`, `fieldIdOf`. Produces `PostChannelInfo.blocked?: string`.

- [ ] **Step 1: Viết test**
  - `find("fb:p2").publish(body)` reject `/không thuộc lĩnh vực mặc định/`, không có request mạng nào; `find("ig:…")` của Page đó cũng vậy. `list()` vẫn có `fb:p2` (để gỡ được) kèm `blocked`.
  - Bộ lập lịch chỉ nhận kênh không có `blocked`.
  - `reply("fb", "p2:khach1", "giá bao nhiêu")` trả `null`, AI giả được gọi 0 lần, tin khách vẫn có trong hộp thư; `p1` vẫn được trả lời. Page chưa gán (`p3`) cũng không trả lời.
  - `careMode = "automatic"`, bình luận có `postUrl` trùng kết quả đăng của bài thời trang: `listPending()` cho mục đó `auto === false`, ghi chú có `lĩnh vực khác`.
  - `listPending()` với bài thời trang ghi "Tour Hà Giang 1.000.000đ" không có cảnh báo bảng giá.
- [ ] **Step 2:** `T chat-hub-post-channels.test.mts test/chat-hub-reply-engine.test.mts test/page-fields.test.mts` → FAIL.
- [ ] **Step 3: Sửa.** `replyBlocker(key)`: key bắt đầu `fb:` và `pageFieldId(<phần thứ hai>) !== "default"` thì `"silent"`; lý do ghi `Page này thuộc lĩnh vực khác hoặc chưa gán lĩnh vực nên bot không trả lời.` Trong `inboxVerdict` khớp bài bằng `postKey` có sẵn ở `accounts/guard.ts`. `listPending` gọi `tourPostProblem` trong `runInField(fieldIdOf(p), …)`.
- [ ] **Step 4:** Chạy lại → PASS, kèm `test/auto-reply-policy.test.mts`, `test/chat-hub-regression.test.mts`.
- [ ] **Step 5: Commit** `feat: Kênh Chat chỉ đăng và trả lời ở Page của lĩnh vực mặc định`

### Task 6: Giao diện gán Page và chọn nơi đăng

**Files:**
- Modify: `features/chat-hub/fields-card.tsx`, `features/planner/composer/destinations.tsx`, `composer/index.tsx`, `features/ideas/index.tsx` (`PagePlanCard`), `features/planner/calendar.tsx` (`EvergreenPanel`)
- Test: `test/frontend-data.test.mts`, `test/dashboard-smoke.mts`

**Interfaces — Produces** (trong `shared/lib/field.ts`): `pagesOfField<T extends { id: string }>(list: T[], pages: PageInfo[], fieldId: string, fieldCount: number): { shown: T[]; unassigned: number }`; một lĩnh vực thì `shown = list`, `unassigned = 0`.

- [ ] **Step 1: Viết test** `pagesOfField([p1,p2,p3], pages, "default", 2)` → `shown = [p1]`, `unassigned = 1`; với `fieldCount = 1` → cả ba. Smoke: chọn Thời trang, mở Tạo bài thì chỉ thấy Page thời trang; mở bài du lịch cũ khi đang ở Thời trang thì vẫn thấy Page du lịch.
- [ ] **Step 2:** Chạy → FAIL.
- [ ] **Step 3: Sửa.** Thẻ lĩnh vực có bảng Page với ô chọn lĩnh vực, Page chưa gán đứng đầu, ghi "Chưa gán: chưa đăng được, bot chưa trả lời". Ô chọn nơi đăng và ô "Đăng dưới tên" trong nhóm lọc theo `existing?.fieldId ?? current.id`. Bản nháp mới bỏ các đích Page không thuộc lĩnh vực. Có Page chưa gán thì hiện dòng "Còn N Page chưa gán lĩnh vực" kèm nút sang Hồ sơ. Khung đăng lại ở Lịch hiện mọi Page đã gán.
- [ ] **Step 4:** Test và `npm run build:frontend && node test/dashboard-smoke.mts` → PASS.
- [ ] **Step 5: Commit** `feat: gán Page cho lĩnh vực và lọc nơi đăng`

---

## Bước 3 — Ý tưởng, đối thủ, lịch Page, hội đồng, nhãn

### Task 7: Ý tưởng, đối thủ và lịch Page theo lĩnh vực

**Files:**
- Modify: `social/social/ideas.ts`, `idea-generator.ts`, `competitors.ts`, `page-plan.ts`, `social/public-api.ts` (xuất `findIdea`)
- Test: `test/field-ideas.test.mts`; giữ xanh `test/ideas.test.mts`, `test/page-plan.test.mts`, `test/competitors.test.mts`

**Interfaces — Produces:** `findIdea(id: string): Idea | undefined` (mọi lĩnh vực); `Idea.fieldId?: string`; `Competitor.fieldId?: string`. `listIdeas(status?)` và `listCompetitors()` chỉ trả của lĩnh vực đang chạy; `updateIdea(id, …)` vẫn tìm mọi lĩnh vực.

Quy tắc: kiểm trùng tiêu đề, `MAX_IDEAS`, `MAX_COMPETITORS`, trùng link đều tính trong từng lĩnh vực. `ideaSettings()` và `pagePlan()` đọc `fieldSettings().ideas` và `.pagePlan`. Cờ `busy` của hai tệp thành `Set<string>` theo mã lĩnh vực. Ticker "ideas" và "page-plan" chạy lần lượt `for (const f of listFields())` trong `runInField`; một lĩnh vực lỗi thì ghi `lastError` của nó và chạy tiếp lĩnh vực sau. Ticker đối thủ quét tất cả. `collectSignals` chỉ lấy hộp thư và câu bot chưa trả lời khi là mặc định. `savePagePlan` từ chối Page khác lĩnh vực bằng `targetsProblem`.

- [ ] **Step 1: Viết test**

```ts
test("ý của hai lĩnh vực tách nhau, trùng tiêu đề vẫn nhận", …);   // cùng "Mẹo xếp vali" → mỗi bên 1
test("300 ý du lịch mới không đẩy mất ý thời trang", …);           // runInField(fashion, listIdeas).length === 1
test("câu hỏi của khách chỉ thành tín hiệu ở mặc định", …);        // collectSignals: 1 và 0 mục "question"
test("lịch chạy nền viết đúng lĩnh vực", …);
// bật lịch cả hai (p1, p2), mỗi bên 1 ý picked, chạy hàm của ticker với ask giả ghi lại prompt:
assert.ok(prompts.find((p) => p.includes("ý thời trang"))!.includes("Mặc Đẹp"));
assert.ok(!prompts.find((p) => p.includes("ý thời trang"))!.includes("Biển Xanh"));
assert.deepEqual(posts.map((p) => [p.targets[0].targetId, p.fieldId]), [["p1", undefined], ["p2", fashion]]);
test("đổi lĩnh vực khi AI đang viết, bài vẫn thuộc lĩnh vực lúc bấm", …);
// runInField(fashion, fillCalendar) với ask chờ; tạo một bài ở mặc định; cho ask trả lời → bài p2 có fieldId === fashion
test("lịch du lịch lỗi thì lịch thời trang vẫn chạy", …);           // ask ném lỗi ở prompt du lịch → vẫn có 1 bài p2
```

Để test gọi được, xuất `pagePlanTick(now?: Date, deps?)` từ `page-plan.ts`; `startPagePlan` dùng chính hàm đó. `ideasTick` giữ tên, tự lặp qua các lĩnh vực.

- [ ] **Step 2:** `T field-ideas.test.mts` → FAIL.
- [ ] **Step 3: Sửa theo quy tắc trên.**
- [ ] **Step 4:** Chạy lại cùng ba tệp giữ xanh → PASS.
- [ ] **Step 5: Commit** `feat: ý tưởng, đối thủ và lịch Page theo lĩnh vực`

### Task 8: Hội đồng AI chạy theo lĩnh vực của ý

**Files:**
- Modify: `shared/content-review.ts:114` (`snapshot.fieldId?: string`), `content-review/post-handoff.ts`, `engine.ts:588` (`applyAction`), `content-review.controller.ts:70`
- Test: `test/content-review-handoff.test.mts`

**Interfaces:** Consumes `findIdea`, `runInField`, `fieldIdOf`. Chữ ký `applyAction` và `openIdeaSession` giữ nguyên.

- [ ] **Step 1: Viết test**

```ts
test("chốt ý du lịch khi đang chọn Thời trang vẫn ra bài du lịch", withTestDb(async () => {
  const { idea: made, deps } = await seed();
  const { id: fashion } = createField("Thời trang");
  const s = await drafted(made.id, deps);
  await runInField(fashion, () => act(s.id, deps, { type: "lock" }));
  assert.equal(posts()[0].fieldId, undefined);
  assert.equal(posts()[0].targets[0].targetId, "p1");
  assert.equal(findIdea(made.id)!.status, "used");
}));
```

Và chiều ngược lại: ý thời trang, chạy lượt AI ngoài ALS với `ask` giả → prompt có "Mặc Đẹp", không có "Biển Xanh" hay bảng giá.

- [ ] **Step 2:** `T content-review-handoff.test.mts` → FAIL.
- [ ] **Step 3: Sửa.** `openIdeaSession` tìm ý bằng `findIdea`, chạy phần còn lại trong `runInField(fieldIdOf(idea), …)`, lưu `snapshot.fieldId` khi khác mặc định. `applyAction` nạp phiên rồi chạy toàn bộ phần xử lý trong lĩnh vực của `snapshot`; lượt `detach` kế thừa ALS. Thay mọi `listIdeas().find/some` trong hai tệp bằng `findIdea`.
- [ ] **Step 4:** Chạy lại kèm mọi `test/content-review*.test.mts` → PASS.
- [ ] **Step 5: Commit** `feat: hội đồng AI theo lĩnh vực của ý tưởng`

### Task 9: Nhãn và bộ lọc ở Chờ duyệt, Lịch đăng

**Files:**
- Modify: `social/social/customer-care.ts` (`listPending`), `features/approvals/index.tsx`, `approvals/post-details.tsx`, `features/planner/calendar.tsx`, `planner/post-chip.tsx`, `planner/post-model.ts` (`fieldId?`)
- Test: `test/page-fields.test.mts`, `test/dashboard-smoke.mts`

**Interfaces — Produces:** mục trả về từ `listPending()` có thêm `fieldId: string`; mục không phải bài là `default`.

- [ ] **Step 1: Viết test:** `listPending()` trả đúng `fieldId` cho bài mỗi bên và cho tin nhắn. Smoke với hai lĩnh vực: thẻ có nhãn "Thời trang"; lọc "Thời trang" thì nút "Duyệt tất cả" chỉ đếm và chỉ gửi bài đang hiện; dòng TikTok ghi `TikTok · @macdep`. Một lĩnh vực: không nhãn, không bộ lọc.
- [ ] **Step 2:** Chạy → FAIL.
- [ ] **Step 3: Sửa.** Bộ lọc "Tất cả / từng lĩnh vực" là state của màn, mặc định "Tất cả", không theo nút đầu trang. Tên lĩnh vực và TikTok lấy từ `useFields()`.
- [ ] **Step 4:** Chạy lại → PASS.
- [ ] **Step 5: Commit** `feat: nhãn lĩnh vực ở Chờ duyệt và Lịch đăng`

---

## Bước 4 — Video Studio

### Task 10: Dự án và video theo lĩnh vực

**Files:**
- Create: `backend/migrations/055-video-fields.sql`
- Modify: `video-studio/orchestration/repository.mts:42` (`ensureProject`), `library.mts`, `ai-edit.mts` (`enqueueEdit` dòng 297, `editJob`), `controllers/core.controller.mts` (`listVideos`, `recentJobs`), `controllers/assets.controller.mts:41,105`, `controllers/storyboard.controller.mts:231,445`, `remix.mts:71`
- Test: `test/video-fields.test.mts`

```sql
ALTER TABLE video_projects ADD COLUMN field_id text NOT NULL DEFAULT 'default';
CREATE TABLE video_outputs (id text PRIMARY KEY, field_id text NOT NULL);
```

**Interfaces — Produces:** `listVideos(): Promise<…>` (nay là async) và `listProjects()` chỉ trả của lĩnh vực đang chạy; `recordOutput(id: string, fieldId: string): Promise<void>` trong `library.mts`; `job.fieldId: string`.

Quy tắc: `ensureProject` ghi `currentFieldId()` khi tạo và **không** đổi khi đã có. Mọi chỗ tạo thư mục trong `PRODUCTS_DIR` ở trên gọi `ensureProject(projectId)` trước. Thư mục không có dòng trong DB là mặc định. `video_outputs` chỉ ghi khi khác mặc định, ở đầu `editJob`; `job.fieldId` lấy `currentFieldId()` trong `enqueueEdit`, nơi duy nhất tạo việc. `deleteVideo` xoá dòng đó. `registerFieldUse("video", …)` đếm dự án và tệp video còn tồn tại.

- [ ] **Step 1: Viết test**
  - Tải ảnh lên dự án A với header thời trang: `GET /video-studio/create/projects` theo thời trang có A, theo mặc định không có.
  - Mở lại A khi đang ở mặc định rồi tải thêm ảnh: A vẫn của thời trang.
  - Thư mục dự án và tệp `<32 hex>.mp4` cũ không có dòng DB chỉ hiện ở mặc định.
  - `recordOutput(v, fashion)`: `listVideos()` chỉ thấy `v` trong thời trang; `deleteVideo` xong bảng trống; còn dự án thì `deleteField(fashion)` bị từ chối có chữ "video".
- [ ] **Step 2:** `T video-fields.test.mts` → FAIL.
- [ ] **Step 3: Viết migration và sửa theo quy tắc.**
- [ ] **Step 4:** Chạy lại kèm `test/video-studio*.test.mts` → PASS.
- [ ] **Step 5: Commit** `feat: dự án và video theo lĩnh vực`

### Task 11: Bảng giá trong kịch bản, bước dựng cuối không ép mua

**Files:**
- Modify: `video-studio/controllers/script.controller.mts:131`, `video-studio/ai-edit.mts:147,164,174`, `video-studio/AGENTS.md:11`
- Test: `test/video-script-prices.test.mts`, `test/video-studio-image-use.test.mts`

- [ ] **Step 1: Viết test**

```ts
// create/script với AI giả ghi lại prompt, lặp qua product, long, standard
assert.ok(prompt.indexOf("Hồ sơ shop") < prompt.indexOf("Bảng giá tour đang bán"));
assert.ok(!fashionPrompt.includes("Bảng giá tour"));      // header thời trang
assert.ok(!withoutTable.includes("Bảng giá tour"));       // chưa nạp bảng: prompt như cũ
// buildEditPrompt(brief có CTA "Nhắn tin nhận lịch")
for (const old of ["vì sao nên mua", "như người bán hàng", "lời kêu gọi mua ở cuối", "và lời mời mua", "video quảng cáo"]) assert.ok(!text.includes(old));
assert.match(text, /MỘT video ngắn hoàn chỉnh/);
assert.match(text, /để người xem nắm ngay ý chính của kịch bản đã duyệt/);
assert.match(text, /tự nhiên như đang nói với người xem, khớp từng cảnh; kết bằng CTA đã duyệt, không có CTA thì không tự thêm lời mời mua/);
assert.match(text, /cảm xúc khi mặc hoặc dùng, và CTA đã duyệt/);
assert.ok(text.includes("Nhắn tin nhận lịch"));
```

- [ ] **Step 2:** `T video-script-prices.test.mts test/video-studio-image-use.test.mts` → FAIL.
- [ ] **Step 3: Sửa.** Thêm `tourPriceBlock()` ngay sau `shopProfile()` trong `userPrompt` của `create/script`; không thêm ở bước chia cảnh, dựng hay link sản phẩm. Thay đúng ba câu theo mục 7 của spec, giữ các phần khác.
- [ ] **Step 4:** Chạy lại → PASS.
- [ ] **Step 5: Commit** `feat: kịch bản video đọc bảng giá, dựng cuối bám CTA đã duyệt`

### Task 12: Tài liệu và kiểm tra cuối

**Files:** `docs/architecture.md`, `backend/AGENTS.md`, `backend/modules/{chat-hub,social,video-studio,content-review}/AGENTS.md`, `frontend/AGENTS.md`, `frontend/build/index.html`

- [ ] **Step 1:** Ghi vào `docs/architecture.md`: header, `FIELD_PATHS`, nơi lưu, việc nền phải tự gọi `runInField(fieldIdOf(record))`. Mỗi AGENTS.md thêm một dòng cho phần của mình; route nội dung mới phải thêm vào `FIELD_PATHS`.
- [ ] **Step 2:** `npm ci`, rồi `npm test` → không test nào lỗi.
- [ ] **Step 3:** `node test/dashboard-smoke.mts`, `node test/frontend-state-smoke.mts`, `node test/video-studio-smoke.mts` → xong không lỗi.
- [ ] **Step 4:** Chạy app với thư mục dữ liệu tạm (`REVID_DATA_DIR`, `CHANNELCUE_DB`, `CHAT_HUB_DATA`, `VIDEO_STUDIO_DATA`, `DISABLE_TUNNEL=1`): thêm Thời trang, điền hồ sơ, gán Page giả, đổi nút qua lại ở màn hẹp và rộng. Không đăng nhập, không gọi AI thật.
- [ ] **Step 5: Commit** `docs: ghi cách chạy nhiều lĩnh vực`
- [ ] **Step 6 (chủ shop làm):** điền hai hồ sơ, tạo thử 3 bài và 1 video mỗi lĩnh vực.
