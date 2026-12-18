# Theo dõi sức khỏe tài khoản Facebook — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Định kỳ kiểm từng tài khoản Facebook xem còn phiên, có bị checkpoint hay đang tạm nghỉ vì bị chặn không. Tài khoản có vấn đề hiện cảnh báo đỏ trên tab Hôm nay.

**Architecture:** Module `accounts/health.ts` gồm một hàm thuần phân loại kết quả và một vòng chạy dùng `checkFacebookSession` có sẵn. Kết quả lưu trên tài khoản (`acc.health`). Tab Tổng quan đọc qua một route mới.

**Tech Stack:** TypeScript, Playwright, React.

**Spec:** `docs/superpowers/specs/2026-12-19-growth-roadmap-design.md` (giai đoạn 5)

## Global Constraints

- Mỗi tài khoản kiểm mỗi 6 giờ cộng tối đa 1 giờ ngẫu nhiên. Mỗi vòng kiểm tối đa 1 tài khoản.
- Bỏ qua tài khoản đang có trình duyệt chạy việc khác (khóa tài khoản trong `queue`, xem `test/account-locks.test.mts`).
- Trạng thái: `ok`, `expired` (hết phiên), `checkpoint`, `resting` (đang tạm nghỉ vì bị chặn, theo `blockedUntil`), `error` (không kiểm được).
- Chỉ đọc, không bấm gì trên Facebook.
- Chạy test: `npm run build:backend && node --test test/<file>.test.mts`.

## Review Focus

1. Mạng lỗi hoặc timeout khi kiểm: ghi `error`, không đổi thành `expired`. Test ở Task 1.
2. Tài khoản vừa hết `blockedUntil`: hết `resting`, kiểm lại bình thường. Test ở Task 1.
3. Đăng nhập lại xong (người dùng bấm "Kiểm lại ngay"): cảnh báo biến mất ngay, không chờ 6 giờ. Có ở Task 2 (route kiểm ngay).
4. Không có tài khoản Facebook nào: thẻ không hiện. Có ở Task 2.
5. Tài khoản bị xóa giữa vòng kiểm: không ném lỗi. Có ở Task 1 (`healthTick` đọc lại tài khoản trước khi ghi).

---

### Task 1: Phân loại và vòng kiểm

**Files:**
- Create: `backend/modules/social/accounts/health.ts`
- Modify: `backend/modules/social/queue/boot.ts` (gọi `startHealth()`)
- Test: `test/account-health.test.mts`

**Interfaces:**
- Consumes: `checkFacebookSession(account)` trả `{ ok, verdict, url, error? }`
- Produces:
  ```ts
  export type HealthStatus = "ok" | "expired" | "checkpoint" | "resting" | "error"
  export interface Health { status: HealthStatus; note: string; checkedAt: string; nextAt: string }
  export function classify(r: { ok: boolean; url?: string; error?: string } | Error, blockedUntil: string | undefined, now: number): Pick<Health, "status" | "note">
  export function dueAccounts(accounts: { id: string; platform: string; health?: Health }[], now: number): string[]
  export async function checkHealth(accountId: string, now?: number): Promise<Health>
  export async function healthTick(now?: number): Promise<number>
  export function startHealth(): void                   // tasks.registerTicker("health", 10 * 60_000, ...)
  export function healthSummary(): { id: string; label: string; health: Health | null }[]
  ```

- [ ] **Step 1: Viết test fail**

```ts
const now = Date.parse('2026-12-19T12:00:00Z');
test('classify', () => {
  assert.equal(classify({ ok: true }, undefined, now).status, 'ok');
  assert.equal(classify({ ok: false, url: 'https://www.facebook.com/checkpoint/123' }, undefined, now).status, 'checkpoint');
  assert.equal(classify({ ok: false, url: 'https://www.facebook.com/login' }, undefined, now).status, 'expired');
  assert.equal(classify(new Error('Timeout 30000ms exceeded'), undefined, now).status, 'error');
  assert.equal(classify({ ok: true }, new Date(now + 3600_000).toISOString(), now).status, 'resting');
  assert.equal(classify({ ok: true }, new Date(now - 1).toISOString(), now).status, 'ok');
});
test('dueAccounts: chỉ facebook, chưa kiểm hoặc đã tới nextAt, tối đa 1', () => {
  const a = [{ id: 'z', platform: 'zalo' }, { id: 'a', platform: 'facebook', health: { status: 'ok', note: '', checkedAt: '', nextAt: new Date(now + 1).toISOString() } },
    { id: 'b', platform: 'facebook' }, { id: 'c', platform: 'facebook' }];
  assert.deepEqual(dueAccounts(a, now), ['b']);
});
```

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm run build:backend && node --test test/account-health.test.mts`
Expected: FAIL.

- [ ] **Step 3: Viết module**

- `note` bằng tiếng Việt: `"Hết phiên — đăng nhập lại"`, `"Checkpoint — mở Facebook để xác minh"`, `"Đang nghỉ tới <giờ> vì vừa bị chặn"`, `"Không kiểm được: <lỗi>"`.
- `nextAt` = `checkedAt` + 6 giờ + ngẫu nhiên 0–60 phút.
- `checkHealth` đọc lại tài khoản sau khi kiểm xong. Tài khoản đã bị xóa thì bỏ qua, không ghi.

- [ ] **Step 4: Chạy, xác nhận pass**

Run: `npm run build:backend && node --test test/account-health.test.mts`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "feat(accounts): kiểm sức khỏe phiên Facebook định kỳ" -- <các file trên>`

---

### Task 2: Route và cảnh báo trên tab Hôm nay

**Files:**
- Modify: `backend/modules/social/http/routes/accounts.ts` (`GET /api/accounts/health`, `POST /api/accounts/:id/health`)
- Create: `frontend/src/features/system/health-card.tsx` (`HealthCard`)
- Modify: `frontend/src/features/system/overview.tsx` (đặt `HealthCard` ở đầu trang)

**Interfaces:**
- Consumes: `healthSummary`, `checkHealth` (Task 1)

- [ ] **Step 1: Viết route và thẻ**

- Thẻ chỉ hiện khi có ít nhất một tài khoản Facebook.
- Có tài khoản khác `ok`: nền đỏ nhạt, mỗi dòng ghi tên tài khoản, `note`, giờ kiểm, và nút "Kiểm lại ngay" (gọi POST rồi tải lại).
- Tất cả `ok`: một dòng xanh "N tài khoản đều ổn · kiểm lúc …".
- Dùng `Card`, `Button`, `toast` như các tab khác.

- [ ] **Step 2: Kiểm tra build**

Run: `npm run build:backend && npm run build:frontend`
Expected: không lỗi.

- [ ] **Step 3: Kiểm tra tay**

Đăng xuất một tài khoản trong hồ sơ Chrome của nó, rồi bấm "Kiểm lại ngay". Thẻ phải hiện "Hết phiên — đăng nhập lại".

- [ ] **Step 4: Commit**

`git commit -m "feat(overview): cảnh báo tài khoản hết phiên hoặc bị checkpoint" -- <các file trên>`
