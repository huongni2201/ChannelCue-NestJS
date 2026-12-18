# Comment-to-DM, ẩn SĐT, bình luận đầu kèm link — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bình luận khớp từ khóa trên bài Facebook thì tự trả lời, nhắn riêng kèm link và ẩn bình luận có SĐT. Bài đăng xong thì tự để lại bình luận đầu chứa link Affiliate.

**Architecture:** Luật nằm trong store JSON (`getDb().commentRules`). Bộ quét hộp thư có sẵn tìm ra bình luận mới, đem so với luật bằng một hàm thuần, rồi xếp việc `comment.auto` vào hàng đợi. Handler chạy các thao tác trình duyệt qua hạn mức an toàn có sẵn. Bình luận đầu là việc `post.first-comment`, được hẹn giờ sau khi bài đăng thành công.

**Tech Stack:** Node 26, TypeScript, Playwright (`playwright-core`), `node:test` chạy trên `dist/`, React + Tailwind cho UI.

**Spec:** `docs/superpowers/specs/2026-12-19-growth-roadmap-design.md` (giai đoạn 1)

## Global Constraints

- Luật mới mặc định `mode: "dry"`: chạy thử, chụp ảnh, không bấm gửi.
- Mọi thao tác trình duyệt gọi `checkAccount` trước và `recordAction` sau. Lỗi thì gọi `noteFailure`.
- Loại hạn mức: trả lời bình luận `kind: "comment"`; nhắn riêng `kind: "dm"`; ẩn bình luận `kind: "hide"`, riêng mức `{ hourly: 30, daily: 200 }`.
- Mỗi bình luận chỉ được xử lý một lần (`dedupeKey: "comment.auto:" + item.key`).
- Mỗi việc chờ ngẫu nhiên 20–90 giây trước khi chạy (`notBefore`).
- Tài khoản có luật đang bật thì quét mỗi 4 phút cộng tối đa 2 phút ngẫu nhiên; tài khoản khác giữ 10 phút.
- Chữ trên giao diện bằng tiếng Việt.
- Chạy test: `npm run build:backend && node --test test/<file>.test.mts`.

## Review Focus

1. Bot tự kích hoạt chính nó: câu trả lời của Page chứa "link" bị quét lại như bình luận mới. Phải bỏ qua bình luận của chính tài khoản hoặc Page (`fromSelf`). Test ở Task 1.
2. Bình luận cũ ở lượt quét đầu sau khi tạo luật bị xử lý hàng loạt. Chỉ xử lý bình luận được ghi nhận sau `rule.createdAt`. Test ở Task 1.
3. Một người bình luận "link" năm lần sẽ bị nhắn năm tin. Mỗi bộ (luật, tác giả, bài) chỉ một lượt trong 24 giờ. Test ở Task 1.
4. Hạn mức DM chạm trần giữa chừng: phần trả lời và ẩn đã làm vẫn được giữ, bước DM ghi `skipped` và việc không bị thử lại. Test ở Task 3.
5. Reel hoặc bài chờ duyệt không có URL: không hẹn bình luận đầu. Test ở Task 5.

---

### Task 1: Hàm thuần so luật

**Files:**
- Create: `backend/modules/social/social/comment-rules.ts`
- Modify: `backend/modules/social/social/leads.ts` (thêm `export` cho `normPhones`)
- Test: `test/comment-rules.test.mts`

**Interfaces:**
- Produces:
  ```ts
  export interface CommentRule {
    id: string; accountId: string; actAs: string;        // actAs = pageId, "" = trang cá nhân
    keywords: string[]; replies: string[]; dm: string;   // replies là mẫu spin, chọn ngẫu nhiên một
    hidePhone: boolean; postUrls: string[];              // rỗng = mọi bài được quét
    mode: "dry" | "live"; active: boolean; createdAt: string;
  }
  export interface CommentItem { key: string; accountId: string; author: string; text: string; url: string; postUrl: string; createdAt: string; fromSelf?: boolean }
  export interface CommentAction { ruleId: string; reply: string; dm: string; hide: boolean; phones: string[]; dryRun: boolean }
  export function matchKeyword(text: string, keyword: string): boolean
  export function matchRule(rules: CommentRule[], item: CommentItem, recent: { ruleId: string; author: string; postUrl: string; at: string }[], now?: number, rng?: () => number): CommentAction | null
  ```

- [ ] **Step 1: Viết test fail**

```ts
const rule = { id: 'r1', accountId: 'a1', actAs: 'p1', keywords: ['link', 'giá'], replies: ['Mình inbox bạn rồi nha'], dm: 'Link: https://s.shopee.vn/x',
  hidePhone: true, postUrls: [], mode: 'dry', active: true, createdAt: '2026-12-19T00:00:00.000Z' };
const item = (text, extra = {}) => ({ key: 'k', accountId: 'a1', author: 'An', text, url: 'u', postUrl: 'https://facebook.com/p/1', createdAt: '2026-12-19T01:00:00.000Z', ...extra });

test('matchKeyword: không phân biệt hoa thường và dấu, khớp nguyên từ', () => {
  assert.equal(matchKeyword('Cho mình xin LINK với', 'link'), true);
  assert.equal(matchKeyword('Gía bao nhiêu', 'giá'), true);
  assert.equal(matchKeyword('linking', 'link'), false);
});
test('khớp từ khóa → reply, dm, dryRun theo mode', () => {
  const a = matchRule([rule], item('xin link'), []);
  assert.deepEqual([a.reply, a.dm, a.hide, a.dryRun], ['Mình inbox bạn rồi nha', rule.dm, false, true]);
});
test('có SĐT và hidePhone → hide, phones chuẩn hóa', () => {
  assert.deepEqual(matchRule([rule], item('gọi mình 0912 345 678'.replace(/ /g, '')), []).phones, ['0912345678']);
});
test('chỉ có SĐT, không từ khóa → hide, không reply/dm', () => {
  const a = matchRule([rule], item('0912345678'), []);
  assert.deepEqual([a.hide, a.reply, a.dm], [true, '', '']);
});
test('bỏ qua: fromSelf, luật tắt, khác tài khoản, khác bài, bình luận trước createdAt', () => {
  assert.equal(matchRule([rule], item('link', { fromSelf: true }), []), null);
  assert.equal(matchRule([{ ...rule, active: false }], item('link'), []), null);
  assert.equal(matchRule([rule], item('link', { accountId: 'a2' }), []), null);
  assert.equal(matchRule([{ ...rule, postUrls: ['https://facebook.com/p/2'] }], item('link'), []), null);
  assert.equal(matchRule([rule], item('link', { createdAt: '2026-12-18T00:00:00.000Z' }), []), null);
});
test('cùng luật + tác giả + bài trong 24 giờ → null', () => {
  const recent = [{ ruleId: 'r1', author: 'An', postUrl: 'https://facebook.com/p/1', at: '2026-12-19T00:30:00.000Z' }];
  assert.equal(matchRule([rule], item('link'), recent, Date.parse('2026-12-19T01:00:00.000Z')), null);
});
```

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/comment-rules.test.mts`
Expected: FAIL, `comment-rules.js` không tồn tại.

- [ ] **Step 3: Viết `matchKeyword`, `matchRule` trong `comment-rules.ts`**

- Bỏ dấu bằng `normalize('NFD')`, xóa `̀-ͯ`, đổi `đ` thành `d`, rồi hạ chữ thường. Khớp nguyên từ bằng `(^|[^\p{L}\p{N}])kw($|[^\p{L}\p{N}])` với cờ `u`.
- So `postUrls` bằng `postKey` trong `accounts/guard.ts`.
- `reply` lấy bằng `render(replies[floor(rng()*n)])` trong `infrastructure/spin.ts`.
- `dryRun = rule.mode !== "live"`.
- Duyệt luật theo thứ tự, trả luật đầu tiên khớp.

- [ ] **Step 4: Chạy, xác nhận pass**

Run: `npm run build:backend && node --test test/comment-rules.test.mts`
Expected: PASS 6/6.

- [ ] **Step 5: Commit**

`git add test/comment-rules.test.mts backend/modules/social/social/comment-rules.ts backend/modules/social/social/leads.ts && git commit -m "feat(comment-rules): so khớp bình luận với luật từ khóa" -- test/comment-rules.test.mts backend/modules/social/social/comment-rules.ts backend/modules/social/social/leads.ts`

---

### Task 2: Lưu luật và API

**Files:**
- Modify: `backend/modules/social/social/comment-rules.ts`
- Modify: `backend/modules/social/http/routes/inbox.ts`
- Test: `test/comment-rules.test.mts`

**Interfaces:**
- Consumes: `CommentRule` (Task 1)
- Produces:
  ```ts
  export function normalizeRule(input: Record<string, unknown>, now?: string): CommentRule   // ném Error khi không hợp lệ
  export function listRules(): CommentRule[]
  export function saveRule(input: Record<string, unknown>): CommentRule   // có id thì cập nhật, giữ createdAt
  export function deleteRule(ruleId: string): { ok: true }
  export function hasActiveRules(accountId: string): boolean
  ```
  Routes: `GET /api/comment-rules`, `POST /api/comment-rules`, `DELETE /api/comment-rules/:id`.

- [ ] **Step 1: Viết test fail**

```ts
test('normalizeRule: mặc định dry, active, cắt khoảng trắng, bỏ từ khóa rỗng', () => {
  const r = normalizeRule({ accountId: 'a1', keywords: [' link ', ''], replies: ['ok'], dm: 'x' }, '2026-12-19T00:00:00.000Z');
  assert.deepEqual([r.mode, r.active, r.keywords, r.createdAt], ['dry', true, ['link'], '2026-12-19T00:00:00.000Z']);
});
test('normalizeRule: không từ khóa và không hidePhone → lỗi', () => {
  assert.throws(() => normalizeRule({ accountId: 'a1', keywords: [], hidePhone: false }), /ít nhất 1 từ khoá/);
});
test('normalizeRule: có từ khóa nhưng không reply và không dm → lỗi', () => {
  assert.throws(() => normalizeRule({ accountId: 'a1', keywords: ['link'] }), /câu trả lời hoặc tin nhắn/);
});
test('normalizeRule: dm dài quá 1000 ký tự → lỗi', () => {
  assert.throws(() => normalizeRule({ accountId: 'a1', keywords: ['link'], dm: 'x'.repeat(1001) }), /1000/);
});
```

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/comment-rules.test.mts`
Expected: FAIL, `normalizeRule` chưa có.

- [ ] **Step 3: Viết `normalizeRule` và phần lưu trong `getDb().commentRules ||= []` (cùng kiểu `db()` trong `inbox.ts`), kèm 3 route theo kiểu `route(...)` trong `http/routes/inbox.ts`**

Thông báo lỗi đúng như test: `"cần ít nhất 1 từ khoá hoặc bật ẩn SĐT"`, `"cần câu trả lời hoặc tin nhắn riêng"`, `"tin nhắn riêng tối đa 1000 ký tự"`. `saveRule` lỗi khi `accountId` không thuộc `getDb().accounts`.

- [ ] **Step 4: Chạy, xác nhận pass**

Run: `npm run build:backend && node --test test/comment-rules.test.mts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "feat(comment-rules): lưu luật và API /api/comment-rules" -- <các file trên>`

---

### Task 3: Ẩn bình luận, nhắn riêng trên trình duyệt, và handler `comment.auto`

**Files:**
- Modify: `backend/modules/social/social/browser.ts`
- Create: `backend/modules/social/social/comment-actions.ts`
- Modify: `backend/modules/social/queue/boot.ts` (import `comment-actions.js` để đăng ký handler)
- Test: `test/comment-actions.test.mts`

**Interfaces:**
- Consumes: `CommentAction`, `CommentItem` (Task 1); `replyToComment` (đã có); `ingestLeads` (đã có)
- Produces:
  ```ts
  // browser.ts
  export const HIDE_COMMENT_LABEL: RegExp      // /^(Ẩn bình luận|Hide comment)$/i
  export const PRIVATE_REPLY_LABEL: RegExp     // /^(Nhắn tin|Gửi tin nhắn|Message|Send message)$/i
  export async function hideComment(account: BrowserAccount, commentUrl: string, opts?: { actAs?: string; dryRun?: boolean; headless?: boolean }): Promise<{ ok: boolean; dryRun?: boolean; shot?: string }>
  export async function privateReplyComment(account: BrowserAccount, commentUrl: string, text: string, opts?: { actAs?: string; dryRun?: boolean; headless?: boolean }): Promise<{ ok: boolean; dryRun?: boolean; shot?: string }>
  // comment-actions.ts
  export type StepResult = { step: "hide" | "reply" | "dm"; status: "ok" | "dry" | "skipped" | "failed"; error?: string; shot?: string }
  export interface ActionDeps { hide: typeof hideComment; reply: typeof replyToComment; dm: typeof privateReplyComment }
  export async function planCommentAction(item: CommentItem): Promise<import("../queue/task-queue.js").Task | null>
  export async function runCommentAction(payload: { itemId: string; ruleId: string; accountId: string; actAs: string } & CommentAction, deps?: ActionDeps): Promise<StepResult[]>
  ```

- [ ] **Step 1: Viết test fail**

```ts
test('nhãn nút: khớp tiếng Việt và tiếng Anh', () => {
  assert.ok(HIDE_COMMENT_LABEL.test('Ẩn bình luận')); assert.ok(PRIVATE_REPLY_LABEL.test('Send message'));
  assert.equal(HIDE_COMMENT_LABEL.test('Ẩn bình luận khỏi bài'), false);
});
test('runCommentAction: thứ tự hide → reply → dm, truyền dryRun và actAs', withTestDb(async () => {
  const calls = [];
  const deps = { hide: async (_a, _u, o) => (calls.push(['hide', o.dryRun, o.actAs]), { ok: true }),
    reply: async (_a, _u, _t, o) => (calls.push(['reply', o.dryRun, o.actAs]), { ok: true }),
    dm: async (_a, _u, _t, o) => (calls.push(['dm', o.dryRun, o.actAs]), { ok: true }) };
  seedAccount('a1'); seedInboxItem('i1');
  const out = await runCommentAction({ itemId: 'i1', ruleId: 'r1', accountId: 'a1', actAs: 'p1', reply: 'ok', dm: 'link', hide: true, phones: [], dryRun: true }, deps);
  assert.deepEqual(calls.map((c) => c[0]), ['hide', 'reply', 'dm']);
  assert.ok(calls.every((c) => c[1] === true && c[2] === 'p1'));
  assert.deepEqual(out.map((s) => s.status), ['dry', 'dry', 'dry']);
}));
test('hạn mức dm chạm trần → dm skipped, không ném lỗi', withTestDb(async () => {
  seedAccount('a1'); seedInboxItem('i1'); fillActionLog('a1', 'dm', 25);
  const out = await runCommentAction({ ...payload, dryRun: false }, okDeps);
  assert.deepEqual(out.map((s) => [s.step, s.status]), [['reply', 'ok'], ['dm', 'skipped']]);
}));
test('có phones → tạo lead với postUrl = link bình luận, source comment-rule', withTestDb(async () => { /* assert getDb().leads[0] */ }));
test('planCommentAction hai lần cùng item → một việc sống', withTestDb(async () => { /* listTasks({ kind: 'comment.auto', live: true }).length === 1 */ }));
```

`seedAccount`, `seedInboxItem`, `fillActionLog` là helper trong file test, ghi thẳng vào `getDb()`. `payload` là payload của test thứ hai nhưng `hide: false`; `okDeps` là ba hàm giả luôn trả `{ ok: true }`. Bước nào tắt (`hide: false`, `reply: ""`, `dm: ""`) thì không có trong kết quả.

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/comment-actions.test.mts`
Expected: FAIL, module chưa có.

- [ ] **Step 3: Viết `hideComment` và `privateReplyComment` trong `browser.ts`**

- Mở `commentUrl` bằng `openSession(account, { actAs })` rồi gọi `assertLoggedIn`.
- Tìm `div[role="article"][aria-label]` của bình luận. Bấm nút "…" (aria-label `/(Chỉnh sửa hoặc xóa|Hành động|More|Thêm)/i`), rồi bấm mục khớp nhãn.
- Nếu `dryRun`: chụp `s.shot(...)` rồi `Escape`.
- Không thấy mục: ném Error `"không thấy nút Ẩn bình luận"` / `"không thấy nút nhắn riêng"`, kèm `shot`.
- `privateReplyComment` gõ tin theo đúng kiểu `replyMessenger` trong `inbox.ts` (Shift+Enter giữa các dòng).

- [ ] **Step 4: Viết `comment-actions.ts`**

- `planCommentAction`: đọc luật bằng `listRules()` và các lượt gần đây trong `getDb().commentAutoLog`. Gọi `matchRule`; có kết quả thì `enqueue({ kind: "comment.auto", what: "Tự xử lý bình luận của <author>", accountId, payload, dedupeKey, notBefore })`.
- `runCommentAction`: mỗi bước gọi `checkAccount(accountId, Date.now(), opts)`.
  - Lỗi có `.limit` thì bước đó `skipped`, đi tiếp.
  - Lỗi khác thì `noteFailure` rồi bước đó `failed`. Bị chặn (`isBlockError`) thì dừng các bước sau.
  - Bước thành công và không dry thì `recordAction`.
- Ghi kết quả vào inbox item: `item.auto = { ruleId, steps, at }`. Đẩy `{ ruleId, author, postUrl, at }` vào `commentAutoLog`, chỉ giữ 3 ngày.
- Có phones thì gọi `ingestLeads({ source: "comment-rule", leads: [{ accountId, author, text, phones, postUrl: item.url }] })`.
- Đăng ký handler: `registerHandler("comment.auto", (t) => runCommentAction(t.payload))`.

- [ ] **Step 5: Chạy, xác nhận pass**

Run: `npm run build:backend && node --test test/comment-actions.test.mts`
Expected: PASS.

- [ ] **Step 6: Commit**

`git commit -m "feat(comment-rules): ẩn bình luận, nhắn riêng và việc comment.auto" -- <các file trên>`

---

### Task 4: Nối vào bộ quét hộp thư

**Files:**
- Modify: `backend/modules/social/social/inbox.ts`
- Test: `test/comment-actions.test.mts`

**Interfaces:**
- Consumes: `hasActiveRules`, `listRules` (Task 2), `planCommentAction` (Task 3)
- Produces:
  ```ts
  export function pollGap(accountId: string, rng?: () => number): number   // 4–6 phút nếu có luật bật, còn lại 10–15 phút
  export function watchedPostUrls(accountId: string): string[]             // fbPostUrls ∪ postUrls của luật bật, tối đa 15
  ```

- [ ] **Step 1: Viết test fail**

```ts
test('pollGap: có luật bật → 4–6 phút; không → 10–15 phút', withTestDb(async () => {
  seedAccount('a1'); saveRule({ accountId: 'a1', keywords: ['link'], dm: 'x' });
  assert.equal(pollGap('a1', () => 0), 4 * 60_000); assert.equal(pollGap('a1', () => 1), 6 * 60_000);
  assert.equal(pollGap('a2', () => 0), 10 * 60_000);
}));
test('watchedPostUrls gộp bài app đăng và bài trong luật, không trùng', withTestDb(async () => { /* … */ }));
```

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/comment-actions.test.mts`
Expected: FAIL.

- [ ] **Step 3: Sửa `inbox.ts`**

- Thay `nextGap()` bằng `pollGap(acc.id)` ở `pollAccount` và `connectZalo`.
- `pollFacebook` dùng `watchedPostUrls`.
- Đặt `fromSelf: true` khi `r.author` trùng tên tài khoản (`acc.label`, `pagesCache.profile.name`) hoặc tên Page trong `pagesCache.pages`.
- Trong `addItem`, sau khi thêm bình luận: `import("./comment-actions.js").then((m) => m.planCommentAction(item)).catch((e) => log("error", ...))`. Import động để tránh vòng import.
- Bình luận `fromSelf` vẫn lưu vào hộp thư như cũ, chỉ không xếp việc.

- [ ] **Step 4: Chạy toàn bộ test liên quan, xác nhận pass**

Run: `npm run build:backend && node --test test/comment-actions.test.mts test/comment-rules.test.mts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "feat(inbox): quét nhanh hơn khi có luật và xếp việc tự xử lý bình luận" -- backend/modules/social/social/inbox.ts test/comment-actions.test.mts`

---

### Task 5: Bình luận đầu kèm link sau khi đăng

**Files:**
- Modify: `backend/modules/social/social/posts.ts` (nhận `firstComment`)
- Modify: `backend/modules/social/social/publisher.ts`
- Create: `backend/modules/social/social/first-comment.ts`
- Test: `test/first-comment.test.mts`

**Interfaces:**
- Produces:
  ```ts
  export interface FirstComment { text: string; delaySec: number }              // delaySec trong [30, 600], mặc định 45
  export function normalizeFirstComment(v: unknown): FirstComment | null        // text rỗng → null; text tối đa 2000 ký tự
  export function firstCommentTask(post: { id: string; firstComment?: FirstComment | null }, target: { accountId: string; type: string; targetId: string }, result: { status: string; url?: string }, now?: number): EnqueueInput | null
  export async function runFirstComment(payload: { postId: string; targetKey: string; accountId: string; actAs: string; url: string; text: string }): Promise<{ ok: boolean }>
  ```
  Kiểu việc: `post.first-comment`, `dedupeKey: "first:" + postId + ":" + targetKey`.

- [ ] **Step 1: Viết test fail**

```ts
test('normalizeFirstComment: kẹp delay 30..600, mặc định 45, rỗng → null', () => {
  assert.deepEqual(normalizeFirstComment({ text: 'link', delaySec: 5 }), { text: 'link', delaySec: 30 });
  assert.deepEqual(normalizeFirstComment({ text: 'link' }), { text: 'link', delaySec: 45 });
  assert.equal(normalizeFirstComment({ text: '  ' }), null);
});
test('firstCommentTask: chỉ khi status ok và có url; notBefore = now + delay; actAs theo Page', () => {
  const post = { id: 'p1', firstComment: { text: 'link', delaySec: 60 } };
  const t = { accountId: 'a1', type: 'page', targetId: 'pg1' };
  assert.equal(firstCommentTask(post, t, { status: 'pending' }), null);
  assert.equal(firstCommentTask(post, t, { status: 'ok' }), null);
  const e = firstCommentTask(post, t, { status: 'ok', url: 'https://fb.com/x' }, 0);
  assert.deepEqual([e.kind, e.notBefore, e.payload.actAs], ['post.first-comment', new Date(60_000).toISOString(), 'pg1']);
});
```

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/first-comment.test.mts`
Expected: FAIL.

- [ ] **Step 3: Viết `first-comment.ts` và nối vào `publishPost`**

- `publishPost`: ngay sau dòng `results[k] = { status: ..., url }`, gọi `firstCommentTask`; có kết quả thì `tasks.enqueue(...)`.
- `runFirstComment`: `checkAccount(accountId, now, { kind: "comment" })`, rồi `createComment(account, url, { text, actAs })`, rồi `recordAction(..., { comment: true, kind: "comment" })`. Ghi `post.results[targetKey].firstComment = { status, at, error? }`.
- `posts.ts`: `createPost` và `updatePost` lưu `firstComment: normalizeFirstComment(input.firstComment)`.

- [ ] **Step 4: Chạy, xác nhận pass**

Run: `npm run build:backend && node --test test/first-comment.test.mts test/publisher-queue.test.mts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "feat(publisher): tự bình luận đầu kèm link sau khi đăng" -- <các file trên>`

---

### Task 6: Giao diện

**Files:**
- Create: `frontend/src/features/social-inbox/comment-rules.tsx` (`CommentRulesPanel`)
- Modify: `frontend/src/features/social-inbox/index.tsx` (hiện panel trên tab Bình luận)
- Modify: `frontend/src/features/planner/post-model.ts` (`Post.firstComment?: { text: string; delaySec: number } | null`)
- Modify: `frontend/src/features/planner/composer/index.tsx` (ô "Bình luận đầu (link Affiliate)" và chọn 30 giây / 1 phút / 2 phút)

**Interfaces:**
- Consumes: routes `/api/comment-rules` (Task 2); `inbox` items có `auto.steps` (Task 3); `Post.firstComment` (Task 5)

- [ ] **Step 1: `CommentRulesPanel`**

- Danh sách luật dạng thẻ (`Card`). Mỗi thẻ có: tài khoản, Page, từ khóa, huy hiệu "Chạy thử" hoặc "Đang chạy thật", nút Bật/Tắt, Sửa, Xóa.
- Form có các ô:
  - tài khoản (`Select` lấy từ `/api/accounts`) và Page (`pagesCache.pages`);
  - từ khóa, cách nhau bằng dấu phẩy;
  - câu trả lời, mỗi dòng một mẫu;
  - tin nhắn riêng;
  - ẩn bình luận có SĐT;
  - link bài cụ thể (không bắt buộc).
- Chuyển sang "Chạy thật" thì hỏi xác nhận: `"Đã xem ảnh chạy thử chưa? Bật chạy thật sẽ gửi tin dưới tên Page."`.
- Dùng `Button`, `Card`, `Input`, `Select`, `toast` theo kiểu `planner/auto-comment.tsx`.

- [ ] **Step 2: Trong danh sách bình luận, item có `auto` thì hiện chip từng bước (`Đã ẩn`, `Đã trả lời`, `Đã nhắn`, `Thử`, `Bỏ qua`, `Lỗi`), có link ảnh khi có `shot`.**

- [ ] **Step 3: Composer: ô bình luận đầu, chỉ hiện khi đăng bài (không hiện ở chế độ Bình luận), gửi kèm `firstComment` khi lưu.**

- [ ] **Step 4: Kiểm tra build**

Run: `npm run build:frontend`
Expected: không lỗi TypeScript, Vite build xong.

- [ ] **Step 5: Kiểm tra tay trên tài khoản thật (người dùng làm, chế độ chạy thử)**

1. Tạo luật từ khóa "link" cho một Page, để chế độ Chạy thử.
2. Dùng nick khác bình luận "link" vào bài của Page đó.
3. Sau tối đa 6 phút, tab Bình luận hiện chip "Thử" cho cả ba bước, kèm ảnh chụp thấy đúng nút Ẩn và Nhắn tin.
4. Đăng một bài có bình luận đầu. Khoảng 45 giây sau thấy bình luận dưới bài.

- [ ] **Step 6: Commit**

`git commit -m "feat(ui): luật tự xử lý bình luận và ô bình luận đầu" -- <các file frontend trên>`
