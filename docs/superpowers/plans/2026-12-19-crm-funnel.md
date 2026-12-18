# Phễu chăm khách và báo cáo hiệu suất — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Khách mang thẻ (vd "Hỏi giá", "Xin link") đã được trả lời mà im lặng quá X phút thì tự nhận một tin nhắc kèm ưu đãi. Chủ shop biết bài nào ra khách và bot tự chốt được bao nhiêu.

**Architecture:** Gắn thẻ theo từ khóa đã có (`autoTags` trong `chat-hub/domain/inbox.mts`), plan này không làm lại. Phần nhắc lại nằm trong `chat-hub/domain/drip.mts`: một hàm thuần chọn cuộc cần nhắc, một vòng 5 phút gửi qua `ChannelRegistry`. Báo cáo theo bài đăng đọc hộp thư bình luận và lead (module social). Báo cáo bot đọc bảng `messages` của Kênh Chat.

**Tech Stack:** SQLite (migrations `backend/migrations/NNN-*.sql`), NestJS controllers của Kênh Chat, React.

**Spec:** `docs/superpowers/specs/2026-12-19-growth-roadmap-design.md` (giai đoạn 4)

**Phụ thuộc:** báo cáo theo bài cần `item.auto` và lead `source: "comment-rule"` của plan `2026-12-19-comment-link-automation.md`.

## Global Constraints

- Mỗi cuộc chat nhận mỗi luật nhắc tối đa một lần (bảng `drip_sent`, khóa chính `(conversation_key, rule_id)`).
- Kênh Fanpage (`fb`): chỉ nhắc khi tin cuối của khách chưa quá 24 giờ.
- Không nhắc cuộc đã `resolved = 1`, cuộc đang có nhân viên trả tay (`human_takeover_until > now`), hoặc cuộc mà tin cuối là của khách.
- `afterMinutes` trong khoảng 30–4320 (3 ngày).
- Mỗi vòng gửi tối đa 20 tin, cách nhau 3–8 giây.
- Tin nhắc ghi vào hộp chat với `role: "bot"`, `source: "drip"`.
- Chạy test: `npm run build:backend && node --test test/<file>.test.mts`.

## Review Focus

1. Khách trả lời ngay trước vòng quét: tin cuối là của khách nên không được nhắc. Test ở Task 1.
2. Một cuộc khớp hai luật cùng lúc: chỉ gửi luật có `afterMinutes` nhỏ nhất trong vòng đó. Test ở Task 1.
3. Kênh gửi lỗi (Zalo mất phiên): không ghi `drip_sent`, để vòng sau thử lại, nhưng tối đa 3 lần (`attempts`). Test ở Task 2.
4. Bài đăng không có bình luận nào: vẫn hiện trong báo cáo với số 0, không bị bỏ. Test ở Task 3.
5. Cuộc chỉ có tin của bot (bot chủ động nhắn): không tính vào thời gian phản hồi. Test ở Task 4.

---

### Task 1: Chọn cuộc cần nhắc

**Files:**
- Create: `backend/modules/chat-hub/domain/drip.mts`
- Test: `test/chat-hub-drip.test.mts`

**Interfaces:**
- Produces:
  ```ts
  export interface DripRule { id: string; tagId: string; afterMinutes: number; text: string; active: boolean }
  export interface ConvState { key: string; channel: string; contactId: string; tags: string[]; resolved: boolean; takeoverUntil: number; lastCustomerAt: number | null; lastOutboundAt: number | null }
  export interface DripDue { key: string; channel: string; contactId: string; ruleId: string; text: string }
  export function normalizeDripRules(v: unknown): DripRule[]       // bỏ luật thiếu tagId/text, kẹp afterMinutes 30..4320
  export function dueFollowUps(convs: ConvState[], rules: DripRule[], sent: Set<string>, now: number): DripDue[]   // sent chứa "key|ruleId"
  ```

- [ ] **Step 1: Viết test fail**

```ts
const now = Date.parse('2026-12-19T12:00:00Z');
const min = 60_000;
const rule = { id: 'r1', tagId: 'hoi-gia', afterMinutes: 120, text: 'Shop tặng bạn mã giảm 10% nè', active: true };
const conv = (x = {}) => ({ key: 'zalo:1', channel: 'zalo', contactId: '1', tags: ['hoi-gia'], resolved: false, takeoverUntil: 0,
  lastCustomerAt: now - 200 * min, lastOutboundAt: now - 150 * min, ...x });
test('đủ điều kiện → nhắc', () => { assert.deepEqual(dueFollowUps([conv()], [rule], new Set(), now).map((d) => d.ruleId), ['r1']); });
test('không nhắc: chưa đủ giờ, tin cuối của khách, đã gửi, resolved, nhân viên đang trả, thiếu thẻ, luật tắt', () => {
  const none = (c, r = rule, s = new Set()) => assert.deepEqual(dueFollowUps([c], [r], s, now), []);
  none(conv({ lastOutboundAt: now - 60 * min }));
  none(conv({ lastCustomerAt: now - 10 * min }));
  none(conv(), rule, new Set(['zalo:1|r1']));
  none(conv({ resolved: true }));
  none(conv({ takeoverUntil: now + min }));
  none(conv({ tags: [] }));
  none(conv(), { ...rule, active: false });
});
test('fb: khách im quá 24 giờ → không nhắc', () => {
  assert.deepEqual(dueFollowUps([conv({ channel: 'fb', lastCustomerAt: now - 25 * 60 * min, lastOutboundAt: now - 24.5 * 60 * min })], [rule], new Set(), now), []);
});
test('khớp hai luật → chỉ luật afterMinutes nhỏ nhất', () => {
  const r2 = { ...rule, id: 'r2', afterMinutes: 60 };
  assert.deepEqual(dueFollowUps([conv()], [rule, r2], new Set(), now).map((d) => d.ruleId), ['r2']);
});
test('normalizeDripRules kẹp và lọc', () => {
  assert.deepEqual(normalizeDripRules([{ id: 'a', tagId: 't', afterMinutes: 5, text: 'x', active: true }, { id: 'b', tagId: '', text: 'x' }]).map((r) => [r.id, r.afterMinutes]), [['a', 30]]);
});
```

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/chat-hub-drip.test.mts`
Expected: FAIL.

- [ ] **Step 3: Viết hai hàm thuần**

- [ ] **Step 4: Chạy, xác nhận pass**

Run: `npm run build:backend && node --test test/chat-hub-drip.test.mts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "feat(chat-hub): chọn cuộc chat cần nhắc lại theo thẻ" -- backend/modules/chat-hub/domain/drip.mts test/chat-hub-drip.test.mts`

---

### Task 2: Gửi tin nhắc theo vòng

**Files:**
- Create: `backend/migrations/002-drip.sql`
- Modify: `backend/modules/chat-hub/domain/drip.mts`
- Modify: `backend/modules/chat-hub/config.mts` (khóa `drip: DripRule[]`, mặc định `[]`)
- Modify: `backend/modules/chat-hub/bootstrap.mts` (`setInterval(runDrip, 5 * 60e3).unref()`)
- Test: `test/chat-hub-drip.test.mts`

**Interfaces:**
- Consumes: `dueFollowUps`, `normalizeDripRules` (Task 1); `Inbox.recordMessage`; `ChannelRegistry.require(id).send(contactId, text)`
- Produces:
  ```sql
  CREATE TABLE IF NOT EXISTS drip_sent (conversation_key text NOT NULL, rule_id text NOT NULL, sent_at integer, attempts integer NOT NULL DEFAULT 0, error text, PRIMARY KEY (conversation_key, rule_id));
  ```
  ```ts
  export async function loadConvStates(db: Database, since: number): Promise<ConvState[]>   // cuộc có cập nhật trong 4 ngày; lastCustomerAt/lastOutboundAt lấy từ messages (role khach / bot|nhan_vien)
  export async function runDrip(o: { db: Database; inbox: Inbox; channels: ChannelRegistry; getConfig: () => Record<string, any>; now?: number; pause?: () => Promise<void> }): Promise<{ sent: number; failed: number }>
  ```
  `Database` là kiểu đang dùng trong `inbox.mts` (`this.db`).

- [ ] **Step 1: Viết test fail**

```ts
test('runDrip: gửi, ghi drip_sent và tin bot source=drip; vòng sau không gửi lại', withTestDb(async () => {
  const sent = [];
  const channels = { require: () => ({ send: async (c, t) => sent.push([c, t]) }) };
  await seedConversation({ key: 'zalo:1', tags: ['hoi-gia'], customerAgoMin: 200, outboundAgoMin: 150 });
  const cfg = () => ({ drip: [{ id: 'r1', tagId: 'hoi-gia', afterMinutes: 120, text: 'Nhắc', active: true }] });
  assert.deepEqual(await runDrip({ db, inbox, channels, getConfig: cfg, pause: async () => {} }), { sent: 1, failed: 0 });
  assert.deepEqual(await runDrip({ db, inbox, channels, getConfig: cfg, pause: async () => {} }), { sent: 0, failed: 0 });
  assert.deepEqual(sent, [['1', 'Nhắc']]);
}));
test('kênh lỗi: attempts tăng, sau 3 lần thì thôi', withTestDb(async () => { /* send ném lỗi; chạy 4 vòng; attempts = 3; lần 4 không gọi send */ }));
```

`seedConversation`, `db`, `inbox` lấy theo cách dựng trong `test/chat-hub-domain-db.test.mts`.

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/chat-hub-drip.test.mts`
Expected: FAIL.

- [ ] **Step 3: Viết migration, `loadConvStates`, `runDrip`, cấu hình và vòng trong bootstrap**

- `runDrip` coi `sent` là các khóa có `sent_at IS NOT NULL` hoặc `attempts >= 3`.
- Gửi thành công: `INSERT … ON CONFLICT DO UPDATE SET sent_at`, rồi `inbox.recordMessage(channel, contactId, { role: "bot", text, source: "drip" })`.
- Gửi lỗi: tăng `attempts`, ghi `error`.

- [ ] **Step 4: Chạy, xác nhận pass**

Run: `npm run build:backend && node --test test/chat-hub-drip.test.mts test/chat-hub-migration.test.mts`
Expected: PASS.

- [ ] **Step 5: Giao diện**

Trang "Thẻ & câu mẫu" (`frontend/src/features/chat-hub/`, `TagsTemplatesPage`) có thêm mục "Nhắc lại khách im lặng". Mỗi dòng gồm: thẻ, sau bao lâu (30 phút / 2 giờ / 24 giờ / 3 ngày), nội dung, bật/tắt. Lưu bằng `saveConfig` có sẵn (`draft.ts` thêm khóa `drip`).

- [ ] **Step 6: Commit**

`git commit -m "feat(chat-hub): tự nhắc khách im lặng theo thẻ" -- <các file trên>`

---

### Task 3: Báo cáo theo bài đăng

**Files:**
- Create: `backend/modules/social/social/post-report.ts`
- Modify: `backend/modules/social/http/routes/inbox.ts` (`GET /api/inbox/post-report?days=30`)
- Modify: `frontend/src/features/social-inbox/index.tsx` (bảng "Bài nào ra khách" trên tab Bình luận)
- Test: `test/post-report.test.mts`

**Interfaces:**
- Consumes: inbox items `{ kind: "comment", postUrl, auto?: { steps } }`; leads `{ source, postUrl, phones }`; `posts[].results[*].url`
- Produces:
  ```ts
  export interface PostFunnelRow { postUrl: string; title: string; comments: number; replied: number; dms: number; phones: number }
  export function postFunnel(posts: { content: string; results?: Record<string, { status: string; url?: string }> }[], items: Record<string, any>[], leads: Record<string, any>[], since: number): PostFunnelRow[]   // sắp xếp phones giảm dần rồi comments giảm dần
  ```

- [ ] **Step 1: Viết test fail**

```ts
test('postFunnel: đếm theo postKey, bài không có bình luận vẫn có dòng 0', () => {
  const posts = [{ content: 'Bài A dài…', results: { k: { status: 'ok', url: 'https://facebook.com/x/posts/111' } } }, { content: 'Bài B', results: { k: { status: 'ok', url: 'https://facebook.com/x/posts/222' } } }];
  const items = [
    { kind: 'comment', postUrl: 'https://facebook.com/x/posts/111?comment_id=9', createdAt: '2026-12-18T00:00:00Z', auto: { steps: [{ step: 'reply', status: 'ok' }, { step: 'dm', status: 'ok' }] } },
    { kind: 'comment', postUrl: 'https://facebook.com/x/posts/111', createdAt: '2026-12-18T00:00:00Z' },
  ];
  const leads = [{ source: 'comment-rule', postUrl: 'https://facebook.com/x/posts/111?comment_id=9', phones: ['0912345678'], at: '2026-12-18T00:00:00Z' }];
  const rows = postFunnel(posts, items, leads, Date.parse('2026-12-01T00:00:00Z'));
  assert.deepEqual(rows.map((r) => [r.comments, r.replied, r.dms, r.phones]), [[2, 1, 1, 1], [0, 0, 0, 0]]);
});
```

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/post-report.test.mts`
Expected: FAIL.

- [ ] **Step 3: Viết hàm, route và bảng**

Gom nhóm bằng `postKey` trong `accounts/guard.ts`. `title` là 60 ký tự đầu của `content`. Bảng có cột: Bài, Bình luận, Đã trả lời, Đã nhắn, SĐT, và link mở bài.

- [ ] **Step 4: Chạy, xác nhận pass**

Run: `npm run build:backend && node --test test/post-report.test.mts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "feat(inbox): báo cáo bài nào ra khách" -- <các file trên>`

---

### Task 4: Báo cáo bot và nhân viên

**Files:**
- Create: `backend/modules/chat-hub/domain/bot-report.mts`
- Create: `backend/modules/chat-hub/http/controllers/reports.controller.mts` (`GET api/reports/bot?days=7`, quyền như `StatusController`)
- Modify: `backend/modules/chat-hub/chat-hub.module.mts` (thêm vào `CONTROLLERS` trước `FallbackController`)
- Modify: `frontend/src/features/chat-hub/` trang Nhân viên (`StaffPage`): thẻ số liệu
- Test: `test/chat-hub-bot-report.test.mts`

**Interfaces:**
- Produces:
  ```ts
  export interface MsgRow { conversation_key: string; role: string; sent_at: number }
  export interface BotReport { conversations: number; botOnly: number; botOnlyRate: number; avgFirstReplySec: number | null; byStaff: { role: string; replies: number }[] }
  export function botReport(rows: MsgRow[]): BotReport   // rows đã sắp theo conversation_key, sent_at
  ```

- [ ] **Step 1: Viết test fail**

```ts
test('botReport: tỉ lệ bot tự xử lý và thời gian phản hồi đầu', () => {
  const rows = [
    { conversation_key: 'a', role: 'khach', sent_at: 0 }, { conversation_key: 'a', role: 'bot', sent_at: 4000 },
    { conversation_key: 'b', role: 'khach', sent_at: 0 }, { conversation_key: 'b', role: 'nhan_vien', sent_at: 60_000 },
    { conversation_key: 'c', role: 'bot', sent_at: 0 },
  ];
  const r = botReport(rows);
  assert.deepEqual([r.conversations, r.botOnly, r.botOnlyRate, r.avgFirstReplySec], [2, 1, 0.5, 32]);
});
test('botReport: không có dữ liệu → avgFirstReplySec null, rate 0', () => {
  assert.deepEqual([botReport([]).avgFirstReplySec, botReport([]).botOnlyRate], [null, 0]);
});
```

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/chat-hub-bot-report.test.mts`
Expected: FAIL.

- [ ] **Step 3: Viết hàm, controller, thẻ UI**

Controller đọc `SELECT conversation_key, role, sent_at FROM messages WHERE sent_at >= $1 ORDER BY conversation_key, sent_at`. Thẻ UI ghi: "Bot tự xử lý 64% · Phản hồi đầu trung bình 12 giây · 7 ngày".

- [ ] **Step 4: Chạy, xác nhận pass**

Run: `npm run build:backend && node --test test/chat-hub-bot-report.test.mts test/chat-hub-router.test.mts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "feat(chat-hub): báo cáo bot tự xử lý và thời gian phản hồi" -- <các file trên>`
