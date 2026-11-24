# Đăng nhóm: lọc/bốc ngẫu nhiên + AI web viết lại (Đợt 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lọc/bốc ngẫu nhiên nhóm Facebook, và (tuỳ chọn) viết lại nội dung mỗi nhóm bằng trình duyệt ẩn vào ChatGPT/Gemini/Muse, lưu DB rồi để bộ lập lịch `rotation` đăng.

**Architecture:** Module TS strict `src/ai/webchat/` (driver mỗi trang + bộ chạy song song nhận hàm mở phiên được truyền vào, nên test được bằng driver giả và không kéo `browser.ts` chưa có kiểu vào kiểm tra kiểu). `marketing.ts` thêm trạng thái `rewriting` chạy NGOÀI hàng đợi `publisher` (không chặn việc đăng khác), mỗi bản xong lưu DB ngay. Giao diện: `GroupPicker` lọc/bốc, Cài đặt thêm thẻ AI + trình duyệt, form soạn bài thêm ô bật.

**Tech Stack:** Node 26 (chạy `.ts` bằng type-stripping), TypeScript ~5.9, playwright-core, React 19 + Tailwind 4 + shadcn (dashboard web), test `node --test` trên `dist/`.

**Spec:** `docs/superpowers/specs/2026-11-24-group-post-ai-rewrite-design.md` (chỉ Đợt 1). **Đợt 2 (extension sang TS)** là plan riêng, viết sau khi Đợt 1 chạy được.

## Skills theo việc

- BE (Task 1–5): `ponytail`, `error-handling-patterns`, `superpowers:test-driven-development`.
- FE (Task 6–9): `frontend-design` + `shadcn` (dùng lại `components/ui/*`, không đổi phong cách hiện có), `web-design-guidelines` để rà lại Task 7–9.
- Cuối (Task 10): `superpowers:verification-before-completion`, `run`.

## Global Constraints

- Chỉ file MỚI bắt buộc qua `tsconfig.check.json` (strict); KHÔNG đổi `noCheck` toàn cục. File cũ (`marketing.ts`, `browser.ts`…) vẫn `noCheck`.
- Không gọi API chính thức của OpenAI/Google/Meta; không chọn model; không kiểm tra trùng chủ đề.
- Việc **đăng** vẫn tuần tự theo nhịp `rotation` (không song song). Chỉ bước viết lại chạy song song.
- Số tab song song: cấu hình riêng mỗi loại AI, `1–12`, mặc định `4`.
- Lỗi viết lại một nhóm ⇒ đăng **bản gốc** (đã `spin`), ghi lịch sử, không dừng lượt đăng.
- Nền màu: bản viết lại dài hơn `130` ký tự ⇒ dùng bản gốc.
- Cookie/phiên AI không được xuất hiện trong log hay UI (chỉ tên cookie, như `listAccounts` đang làm).
- `aiRewrite` mặc định **tắt**; nhà cung cấp chỉ chọn ở Thiết lập.
- Tên mã mới bằng tiếng Anh; chữ hiển thị tiếng Việt. Commit tiếng Việt kiểu `feat: …`.
- Test chạy trên `dist/` (`npm run build` trước); test cho hàm thuần của FE import thẳng file `.ts` (không thêm framework test).
- Cây làm việc đang có nhiều thay đổi chưa commit không liên quan (README, login.ts, browser.ts…). Mỗi commit chỉ `git add` đúng file của task; với file đã sửa dở (`src/social/browser.ts`, `src/accounts/login.ts`) dùng `git add -p` chỉ lấy hunk của mình — hoặc nhờ người dùng commit/stash phần dở trước.

## Review Focus

1. Trả lời rỗng / chỉ là câu hỏi lại (Muse "agent") / làm mất link hay số điện thoại ⇒ phải thành `failed` và đăng bản gốc, không đăng văn bản hỏng. (Task 3)
2. Một tab gặp giới hạn tốc độ/bị chặn ⇒ các tab khác ngừng lấy việc mới, phần còn lại `failed`, không treo. (Task 3)
3. Khởi động lại giữa `rewriting` ⇒ chỉ viết nhóm chưa có bản; nhóm `failed` chỉ chạy lại khi bấm "Viết lại các bản lỗi". (Task 5)
4. Bật `aiRewrite` mà chưa chọn nhà cung cấp/tài khoản AI ⇒ báo lỗi rõ khi bấm bắt đầu, lượt đăng vẫn `draft`. (Task 5)
5. Lọc: truy vấn có dấu/hoa thường/`đ`, truy vấn rỗng, bốc N lớn hơn số nhóm có; nhóm "cần duyệt" không bao giờ bị bốc. (Task 6)

---

### Task 1: Thiết lập AI + trình duyệt (BE)

**Files:**
- Create: `src/ai/webchat/settings.ts`
- Modify: `src/http/routes/system.ts:5-18` (PATCH `/api/settings`), `src/accounts/profiles.ts:132` (`browserExecutable`), `tsconfig.check.json` (include)
- Test: `test/webchat.test.mts`

**Interfaces:**
- Produces:
  ```ts
  export type Provider = "chatgpt" | "gemini" | "muse";
  export const PROVIDERS: readonly Provider[];
  export interface AiSettings { provider: Provider | ""; accountId: string; headless: boolean; browserPath: string; tabs: Record<Provider, number> }
  export function readAiSettings(settings: Record<string, unknown>): AiSettings;   // áp mặc định + clamp
  export function applyAiPatch(settings: Record<string, unknown>, body: Record<string, unknown>): void; // ghi vào settings các khoá: aiProvider, aiAccountId, browserHeadless, browserPath, aiTabs
  ```
  Khoá lưu: `aiProvider`, `aiAccountId`, `browserHeadless` (đã có, `!== false` là ẩn), `browserPath`, `aiTabs: {chatgpt,gemini,muse}`.

- [ ] **Step 1: Test (thất bại)** trong `test/webchat.test.mts` (import từ `../dist/src/ai/webchat/settings.js`):
  - `readAiSettings({}).tabs` deepEqual `{chatgpt:4,gemini:4,muse:4}`, `provider === ""`, `headless === true`.
  - `readAiSettings({ aiTabs: { gemini: 99, muse: 0, chatgpt: "7" } }).tabs` deepEqual `{chatgpt:7,gemini:12,muse:1}`.
  - `applyAiPatch(s, { aiProvider: "bing" })` không đổi `s.aiProvider` (nhà cung cấp lạ bị bỏ); `{ aiProvider: "muse" }` đặt được; `{ browserHeadless: false }` ⇒ `readAiSettings(s).headless === false`.
- [ ] **Step 2:** `npm run build && node --test test/webchat.test.mts` ⇒ FAIL (thiếu module).
- [ ] **Step 3:** Viết `settings.ts` (strict). Thêm vào `tsconfig.check.json` include `"src/ai/webchat/*.ts"` — mọi file mới của module này đều qua kiểm tra kiểu.
- [ ] **Step 4:** `routes/system.ts`: trong handler PATCH gọi `applyAiPatch(d.settings, body)` trước `saveDb()`. `profiles.ts` `browserExecutable()`: nếu `getDb().settings.browserPath` là chuỗi và `fs.existsSync` ⇒ trả nó, không thì như cũ (đã import từ `core/store.js`, không vòng).
- [ ] **Step 5:** `npm run typecheck && npm run build && node --test test/webchat.test.mts` ⇒ PASS.
- [ ] **Step 6: Commit** `feat: lưu thiết lập AI và trình duyệt cho bước viết lại`

### Task 2: Ba nền tảng AI (pack) + miền cookie (BE)

**Files:**
- Create: `ops/chatgpt.json`, `ops/gemini.json`, `ops/muse.json`
- Modify: `src/social/browser.ts:168` và các chỗ `COOKIE_DOMAINS[account.platform]` (dòng 77, 83, 110); xem `src/accounts/login.ts:20-40`
- Test: `test/webchat.test.mts`

**Interfaces:**
- Produces: `getPacks()` có `chatgpt|gemini|muse` với `platform, label, accountLabel, loginUrl, cookieDomain, requiredCookies, hosts, ops: []`. `openSession` dùng miền cookie của pack khi `platform` không nằm trong `COOKIE_DOMAINS`.
- Giá trị: ChatGPT `chatgpt.com`, cookie `__Secure-next-auth.session-token`; Gemini `gemini.google.com`, `cookieDomain: ".google.com"`, cookie `__Secure-1PSID`; Muse `www.meta.ai`/`muse.ai` (xác nhận URL thật khi có tài khoản), `requiredCookies: []` (chưa biết — spec "để người xây quyết").

- [ ] **Step 1: Test (thất bại):** `getPacks().chatgpt.cookieDomain === "chatgpt.com"`-dạng (đúng giá trị file), `listPlatforms()` chứa cả ba; `createAccount({platform:"gemini", cookies:"a=1"})` chạy được (dùng `withTestDb` như `test/store-optimizations.test.mts`).
- [ ] **Step 2:** FAIL. **Step 3:** Thêm ba file JSON theo mẫu `ops/tiktok.json` (`ops: []`). Trong `browser.ts` thêm `const cookieDomain = (platform) => COOKIE_DOMAINS[platform] || getPacks({ customOps: getDb().customOps })[platform]?.cookieDomain` và dùng ở ba chỗ; để nguyên hành vi Facebook/TikTok/Zalo.
- [ ] **Step 4:** Đọc `login.ts` vòng chờ cookie: với `requiredCookies: []` (Muse) phải KHÔNG báo "xong" ngay lúc chưa đăng nhập — nếu đang vậy, đổi thành chờ tới khi người dùng đóng cửa sổ rồi lưu cookie hiện có. Thêm assert cho nhánh này nếu tách được hàm thuần; không thì ghi chú vào lịch sử commit.
- [ ] **Step 5:** build + test ⇒ PASS. **Step 6: Commit** `feat: thêm nền tảng ChatGPT, Gemini, Muse cho tài khoản AI`

### Task 3: Lõi viết lại (`rewriteMany`, lệnh, kiểm kết quả)

**Files:**
- Create: `src/ai/webchat/types.ts`, `src/ai/webchat/prompt.ts`, `src/ai/webchat/rewrite.ts`
- Test: `test/webchat.test.mts`

**Interfaces:**
- Consumes: `Provider` (Task 1).
- Produces:
  ```ts
  // types.ts
  import type { Page } from "playwright-core";
  export interface WebChatDriver { url: string; newChat(page: Page): Promise<void>; send(page: Page, prompt: string): Promise<void>; readReply(page: Page): Promise<string> }
  export interface WebChatSession { newPage(): Promise<Page>; close(): Promise<void> }
  export class RateLimitError extends Error {}   // driver ném khi gặp giới hạn tốc độ/bị chặn
  export interface RewriteJob { key: string; text: string }
  export type RewriteOutcome = { key: string; ok: true; text: string } | { key: string; ok: false; error: string };
  // prompt.ts
  export function buildPrompt(original: string): string;
  export function keepsFacts(original: string, rewrite: string): boolean; // mọi URL và mọi dãy ≥6 chữ số của bản gốc còn trong bản mới; rewrite không rỗng
  // rewrite.ts
  export function rewriteMany(jobs: RewriteJob[], opts: { driver: WebChatDriver; open: () => Promise<WebChatSession>; tabs: number; gapMs?: [number, number]; sleep?: (ms: number) => Promise<void>; shouldStop?: () => boolean; onResult?: (o: RewriteOutcome) => void | Promise<void> }): Promise<RewriteOutcome[]>;
  ```
  `buildPrompt` giữ đúng ý spec: giữ nguyên ý, số điện thoại, link, giá, emoji; chỉ đổi câu chữ và cách mở đầu; không thêm khuyến mãi/thông tin; **chỉ trả bản viết lại, không hỏi lại**.

- [ ] **Step 1: Test (thất bại)** — driver giả (`send` ghi nhận, `readReply` trả theo bảng), `open` trả `WebChatSession` giả, `sleep: async () => {}`:
  - 5 job, `tabs: 2` ⇒ tại mọi thời điểm không quá 2 `newChat` đang chạy; trả đủ 5 outcome; `onResult` được gọi 5 lần theo thứ tự hoàn thành.
  - `readReply` trả `""` ⇒ `{ ok:false }`; trả bản làm rơi `https://x.vn/a` hoặc `0901234567` ⇒ `{ ok:false }` (`keepsFacts`).
  - Một job ném `Error("lạ")` ⇒ chỉ job đó `ok:false`, các job khác vẫn chạy.
  - Một job ném `RateLimitError` ⇒ không job mới nào được lấy sau đó; các job chưa chạy ra `{ ok:false, error: /giới hạn|chặn/ }`; `rewriteMany` vẫn resolve và `session.close()` vẫn được gọi.
  - `shouldStop()` trả `true` ⇒ dừng lấy việc mới; `open` ném lỗi ⇒ mọi job `ok:false` với lỗi đó (không ném ra ngoài).
- [ ] **Step 2:** FAIL. **Step 3:** Viết ba file. Hàng đợi: một con trỏ chung, mỗi worker (`min(tabs, jobs.length)`) lặp "lấy job kế → `newPage` một lần cho worker → `newChat` → `send` → `readReply` → kiểm → `sleep` ngẫu nhiên trong `gapMs` (mặc định 2000–6000)"; `try/finally` luôn đóng session. Chuyển lỗi thành `RewriteOutcome`, không để lỗi lọt ra.
- [ ] **Step 4:** `npm run typecheck && npm run build && node --test test/webchat.test.mts` ⇒ PASS. **Step 5: Commit** `feat: lõi viết lại nội dung qua trình duyệt, chạy song song nhiều tab`

### Task 4: Driver ba trang + cầu nối phiên Playwright

**Files:**
- Create: `src/ai/webchat/chatgpt.ts`, `gemini.ts`, `muse.ts`, `index.ts`
- Modify: `src/social/browser.ts` (xuất thêm `openAiSession`)
- Test: `test/webchat.test.mts` (chỉ phần chọn driver)

**Interfaces:**
- Consumes: `WebChatDriver`, `WebChatSession`, `RateLimitError` (Task 3), `Provider` (Task 1).
- Produces:
  ```ts
  // index.ts
  export function driverFor(provider: Provider): WebChatDriver;
  // browser.ts (untyped)
  export async function openAiSession(account, { headless, url }): Promise<WebChatSession>  // = openSession(account,{headless}) + newPage() lấy từ cùng context; close() đóng phiên
  ```
- Mỗi driver: `url`; `newChat` mở/làm mới chat mới; `send` điền ô nhập và gửi; `readReply` chờ phản hồi ngừng cập nhật (văn bản ổn định ~2 giây) rồi trả văn bản; gặp trang chặn (Cloudflare/“quá nhiều yêu cầu”/đòi đăng nhập) thì ném `RateLimitError` hoặc `Error("chưa đăng nhập")`. Mọi selector gom ở đầu mỗi file, một hằng `SEL`.
- Nhiều tab dùng chung một context nên `openAiSession` KHÔNG mở thêm phiên (tránh khoá profile).

- [ ] **Step 1: Test (thất bại):** `driverFor("chatgpt").url` bắt đầu bằng `https://chatgpt.com`; `driverFor("gemini").url` chứa `gemini.google.com`; `driverFor("bing" as never)` ném lỗi.
- [ ] **Step 2:** FAIL. **Step 3:** Viết ba driver + `index.ts` + `openAiSession`. **Selector chưa kiểm chứng được** (spec): viết theo cấu trúc phổ biến hiện tại (ChatGPT `#prompt-textarea` + `[data-message-author-role="assistant"]`; Gemini `rich-textarea` + `message-content`; Muse xác định khi có tài khoản), đặt `TODO(verify-selector)` đúng một chỗ mỗi file và nói rõ trong báo cáo cuối là chưa chạy thật.
- [ ] **Step 4:** typecheck + build + test ⇒ PASS. **Step 5: Commit** `feat: driver ChatGPT, Gemini, Muse cho bước viết lại`

### Task 5: Trạng thái `rewriting` trong lượt đăng nhóm

**Files:**
- Create: `src/social/rotation-text.ts` (strict, thêm vào `tsconfig.check.json`)
- Modify: `src/social/marketing.ts` (`cleanRotation` :87, `rotationView` :124, `saveRotation` :135, `controlRotation` :153, `tick` :655, `rotationStep` :173-250), `src/http/routes/marketing.ts:12`
- Test: `test/webchat.test.mts`

**Interfaces:**
- Consumes: `readAiSettings` (T1), `rewriteMany` + `driverFor` + `openAiSession` (T3–4).
- Produces (`rotation-text.ts`):
  ```ts
  export const MAX_BACKGROUND_CHARS = 130;
  export interface Rewrite { text: string; provider: string; at: string; status: "ok" | "failed"; error?: string }
  export function groupsToRewrite(groups: { id: string }[], rewrites: Record<string, Rewrite> | undefined, mode: "missing" | "failed"): string[];
  export function postText(rewrite: Rewrite | undefined, spun: string, format: string): string; // rewrite ok ⇒ rewrite.text, trừ khi format==="background" và dài > MAX_BACKGROUND_CHARS
  ```
  Dữ liệu rotation thêm `aiRewrite: boolean` (mặc định false), `rewrites: Record<groupId, Rewrite>`, trạng thái `"rewriting"`.

- [ ] **Step 1: Test (thất bại)** (`rotation-text`): `groupsToRewrite` mode `missing` bỏ nhóm đã có bản (kể cả `failed`), mode `failed` chỉ trả nhóm `failed`; `postText(ok, "gốc", "status")` ⇒ bản viết lại; `status:"failed"` hoặc `undefined` ⇒ `"gốc"`; `format:"background"` với bản viết lại 131 ký tự ⇒ `"gốc"`, 130 ký tự ⇒ bản viết lại.
- [ ] **Step 2:** FAIL. **Step 3:** Viết `rotation-text.ts`.
- [ ] **Step 4:** `marketing.ts`:
  - `cleanRotation`: `aiRewrite: !!pick("aiRewrite", false)`.
  - `saveRotation`: từ chối khi `prev.status` là `running` **hoặc `rewriting`** (thông báo "đang viết lại — tạm dừng trước khi sửa").
  - `controlRotation` `start`: nếu `r.aiRewrite`, đọc `readAiSettings`; thiếu `provider` hoặc tài khoản AI không tồn tại ⇒ `throw new Error("chưa chọn nhà cung cấp AI/tài khoản AI ở Cài đặt")` TRƯỚC khi đổi trạng thái. Nếu còn nhóm cần viết (`groupsToRewrite(..., "missing")`) ⇒ `status = "rewriting"` và chạy `rewriteRotation(r)` bằng một `Set` riêng `rewriting` (key `rw:${id}`), **không** qua `enqueueTask`; không còn gì cần viết ⇒ như cũ (`running`). Thêm action `rewrite` (viết lại nhóm `failed`, cùng đường chạy). `pause` khi đang `rewriting` ⇒ `status = "paused"` và `shouldStop` trả true.
  - `rewriteRotation(r)`: `rewriteMany(jobs, { driver, tabs: ai.tabs[provider], open: () => openAiSession(acc, { headless: ai.headless }), shouldStop, onResult })`; `onResult` ghi `r.rewrites[gid]` (`ok`/`failed`, `provider`, `at`) + `saveDb()` ngay. Job text = `spin(variant)` của nhóm đó theo cùng công thức chọn bản như `rotationStep` (`done % variants.length`) — tách hàm chung nếu cần để hai chỗ không lệch. Xong: nếu vẫn `rewriting` ⇒ `running`, `nextAt = now`, `pushHist` ghi "đã viết lại X/Y bản, Z lỗi sẽ đăng bản gốc".
  - `tick`: lượt `rewriting` mà `rw:${id}` chưa chạy (vừa khởi động lại) ⇒ chạy lại `rewriteRotation` (chỉ nhóm `missing`).
  - `rotationStep`: `const text = postText(r.rewrites?.[g.id], spin(r.variants[vIndex]), fmt)`; khi bản gốc được dùng thay vì bản lỗi, `entry.note = "AI lỗi, đăng bản gốc"`.
  - `rotationView.stats` thêm `rewritten`, `rewriteFailed`; `routes/marketing.ts` regex `(start|pause|reset|retry|rewrite)`.
- [ ] **Step 5:** typecheck + build + `node --test test/webchat.test.mts` ⇒ PASS. Chạy thử tay lượt `dryRun` + `aiRewrite` với driver thật nếu có tài khoản; không có thì ghi rõ chưa chạy.
- [ ] **Step 6: Commit** `feat: bước viết lại AI trước khi đăng nhóm, lưu bản viết lại vào lượt đăng`

### Task 6: Lọc và bốc ngẫu nhiên nhóm (FE)

**Files:**
- Create: `apps/dashboard/web/src/lib/group-filter.ts` (không import gì, chỉ cú pháp xoá được để Node chạy thẳng)
- Modify: `apps/dashboard/web/src/tabs/marketing/shared.tsx:83-140` (`GroupPicker`)
- Test: `test/group-filter.test.mts`

**Interfaces:**
- Produces:
  ```ts
  export function foldVi(s: string): string;                 // bỏ dấu, đ→d, thường hoá
  export function filterGroups<T extends { name: string }>(groups: T[], query: string): T[];
  export function pickRandom<T>(items: T[], n: number, rand?: () => number): T[]; // n > length ⇒ trả hết; không lặp
  ```

- [ ] **Step 1: Test (thất bại)** `import('../apps/dashboard/web/src/lib/group-filter.ts')`: `filterGroups([{name:"Du lịch Đà Nẵng"}], "da nang")` có 1 kết quả; `"ĐÀ"` cũng khớp; query rỗng/`"  "` ⇒ trả hết; `pickRandom([1..5], 10)` có đủ 5 phần tử khác nhau; `pickRandom([1..100], 20)` có 20 phần tử khác nhau và `rand` cố định cho kết quả lặp lại được.
- [ ] **Step 2:** `node --test test/group-filter.test.mts` ⇒ FAIL. **Step 3:** Viết `group-filter.ts` (Fisher–Yates một phần cho `pickRandom`).
- [ ] **Step 4:** `GroupPicker`: `shown` dùng `filterGroups`; nút **"Chọn hết kết quả lọc"** (thay "Chọn hết (trừ nhóm cần duyệt)", vẫn bỏ nhóm `approval === "required"`, và chỉ nhóm đang hiển thị); nhóm nút **"Ngẫu nhiên"** `10 / 20 / 50 / 100` bốc trong kết quả đang lọc đã bỏ nhóm cần duyệt, **thay** lựa chọn hiện có (`onChange(new Map(picked))` mới). Hiện rõ số kết quả lọc ("N nhóm khớp"). Skill: `frontend-design`/`shadcn`, dùng `Button size="sm" variant="ghost"` như các nút sẵn có.
- [ ] **Step 5:** `node --test test/group-filter.test.mts` PASS; `npm --prefix apps/dashboard/web run typecheck` sạch. **Step 6: Commit** `feat: lọc nhóm không dấu và bốc ngẫu nhiên 10/20/50/100`

### Task 7: Thẻ Thiết lập AI + Trình duyệt (FE)

**Files:**
- Modify: `apps/dashboard/web/src/tabs/system/settings.tsx` (thêm hai `Card` sau thẻ RevidAPI key)

**Interfaces:**
- Consumes: `PATCH /api/settings` với `aiProvider, aiAccountId, browserHeadless, browserPath, aiTabs` (Task 1); `state.settings`, `state.accounts` từ `useApp()`.

- [ ] **Step 1:** Thẻ **"AI viết lại bài đăng nhóm"**: `Select` nhà cung cấp (ChatGPT/Gemini/Muse/— chưa chọn —), `Select` tài khoản AI (chỉ tài khoản có `platform` thuộc nhà cung cấp đã chọn), nút Lưu. Cảnh báo (`Alert`) hiện khi chọn Gemini: "Đồng bộ cookie .google.com là đồng bộ cả tài khoản Google — nên dùng 'Đăng nhập trực tiếp' (profile riêng)." và dòng chung: "Điều khiển web AI bằng tự động hoá thường trái điều khoản, tài khoản có thể bị khoá."
- [ ] **Step 2:** Thẻ **"Trình duyệt"**: `Checkbox` "Chạy ẩn (không hiện cửa sổ)" ↔ `browserHeadless`, `Input` đường dẫn Chrome (để trống = tự tìm), ba `Input type=number min=1 max=12` "Số tab song song — ChatGPT / Gemini / Muse" (mặc định 4), nút Lưu; ghi chú "12 tab cùng lúc dễ chạm giới hạn tốc độ hoặc bị chặn".
- [ ] **Step 3:** `npm --prefix apps/dashboard/web run typecheck` sạch. Mở thử bằng trình duyệt (skill `run`): lưu, tải lại, giá trị còn nguyên; giá trị ngoài 1–12 bị kéo về khoảng.
- [ ] **Step 4: Commit** `feat: thẻ thiết lập AI và trình duyệt trong Cài đặt`

### Task 8: Thêm tài khoản AI ở "Thêm kênh" (FE)

**Files:**
- Modify: `apps/dashboard/web/src/tabs/planner/add-channel.tsx:11` (`PLATFORMS`), `apps/dashboard/web/src/tabs/system/common.ts:8` (`SHORT_PLATFORM`), `apps/dashboard/web/src/components/account-avatar.tsx:5` (màu viền, có fallback)

- [ ] **Step 1:** Thêm `["chatgpt","ChatGPT","https://chatgpt.com/"]`, `["gemini","Gemini","https://gemini.google.com/"]`, `["muse","Muse","https://www.meta.ai/"]` (URL Muse khớp pack Task 2); nhãn ngắn tương ứng; Gemini hiện cảnh báo như Task 7 và đề nghị "Đăng nhập trực tiếp". Đợt 1 không dùng đồng bộ extension cho ba loại này: ẩn nút đồng bộ qua extension khi `platform` là AI, chỉ để "Đăng nhập trực tiếp" và dán cookie.
- [ ] **Step 2:** typecheck FE sạch; mở thử: thêm tài khoản ChatGPT bằng "Đăng nhập trực tiếp" mở được cửa sổ đăng nhập (người dùng tự nhập mật khẩu — không nhập hộ).
- [ ] **Step 3: Commit** `feat: thêm tài khoản ChatGPT, Gemini, Muse ở Thêm kênh`

### Task 9: Ô bật viết lại và theo dõi tiến độ (FE)

**Files:**
- Modify: `apps/dashboard/web/src/tabs/marketing/rotation-editor.tsx` (state + body của `save`), `apps/dashboard/web/src/tabs/marketing/rotate.tsx` (`Rotation` type, `STATUS`, `RotationCard`, `ACTION_TOAST`)

- [ ] **Step 1:** `Rotation` thêm `aiRewrite?: boolean`, `stats.rewritten?`, `stats.rewriteFailed?`, `rewrites?`. Editor: `Checkbox` "Viết lại mỗi nhóm một bản bằng AI (tránh bị coi là spam)" mặc định tắt, gửi `aiRewrite` trong body; chú thích "Nhà cung cấp và số tab chọn ở Cài đặt" và ước tính thêm thời gian khi bật. Không cho lưu form khi `r.status === "rewriting"` (nút khoá + dòng giải thích).
- [ ] **Step 2:** `rotate.tsx`: `STATUS.rewriting = ["Đang viết lại", "bg-warning-soft text-warning"]`; thẻ hiển thị "đã viết lại X/Y · Z lỗi sẽ đăng bản gốc"; nút **"Viết lại các bản lỗi"** (`POST …/rewrite`, toast "Đang viết lại các bản lỗi") chỉ hiện khi `stats.rewriteFailed > 0`; nút Tạm dừng dùng được khi `rewriting`; lịch sử hiện ghi chú "AI lỗi, đăng bản gốc".
- [ ] **Step 3:** typecheck FE sạch. Skill `web-design-guidelines` rà lại ba file FE của Task 7–9 (nhãn, trạng thái lỗi, bàn phím).
- [ ] **Step 4: Commit** `feat: bật viết lại AI trong form đăng nhóm và theo dõi tiến độ`

### Task 10: Tài liệu và nghiệm thu

**Files:** Modify `README.md` (mục thiết lập AI + rủi ro), `docs/superpowers/specs/2026-11-24-group-post-ai-rewrite-design.md` (đổi "Trạng thái" thành Đợt 1 đã làm).

- [ ] **Step 1:** `npm test` (typecheck + build + build:web + toàn bộ test) ⇒ xanh. Lưu ý `build:web` ghi lại `apps/dashboard/index.html` (đã có thay đổi dở của người dùng) — chỉ commit file này nếu người dùng đồng ý.
- [ ] **Step 2:** Skill `run`: chạy app, (a) lọc "da nang" + bốc 10 + bấm bắt đầu lượt `dryRun` KHÔNG bật AI ⇒ đăng như cũ; (b) bật AI với tài khoản thật nếu người dùng đã đăng nhập, không thì ghi rõ "chưa chạy với trang AI thật; selector chưa kiểm chứng".
- [ ] **Step 3:** Skill `superpowers:verification-before-completion`, rồi báo cáo: gì đã kiểm chứng, gì chưa (driver thật, Muse, Cloudflare ChatGPT).
- [ ] **Step 4: Commit** `docs: hướng dẫn thiết lập AI viết lại cho đăng nhóm`

---

## Tự rà soát

- Spec phủ: lọc/bốc (T6), thiết lập AI + trình duyệt + tab theo loại (T1, T7), pack tài khoản (T2, T8), module webchat (T3–4), dữ liệu + `rewriting` + quay về bản gốc + nền màu 130 + nút viết lại lỗi (T5, T9), kiểm thử (T1–T6). Đợt 2 và "để người xây quyết" (selector, cookie Muse) ghi rõ là chưa làm / chưa kiểm chứng.
- Thêm so với spec (nhỏ, bảo vệ dữ liệu): `keepsFacts` (T3) buộc bản viết lại giữ link và số điện thoại, nếu không coi như lỗi và đăng bản gốc. Bỏ nếu không muốn.
- Quyết định kiến trúc ngoài spec: viết lại chạy ngoài hàng đợi `publisher` để không chặn các việc đăng khác trong lúc AI chạy hàng chục phút.
