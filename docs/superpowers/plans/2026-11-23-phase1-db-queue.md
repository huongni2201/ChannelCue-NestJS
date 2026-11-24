# Đợt 1: Nền DB chung và hàng đợi bền — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Một pool và một bộ migration dùng chung; hàng đợi việc và khóa tài khoản nằm trong PostgreSQL, sống sót khi khởi động lại.

**Architecture:** `src/db.ts` giữ pool duy nhất, `src/migrate.ts` chạy `migrations/*.sql`. Hàng đợi chuyển từ `src/tasks.ts` (mảng trong cục JSON) sang `src/task-queue.ts` (bảng `cc_tasks`, lấy việc bằng `FOR UPDATE SKIP LOCKED`). Khóa tài khoản sang `src/account-locks.ts` (bảng `cc_account_locks`, có hạn). `tasks.ts` giữ vòng lặp ticker và re-export API hàng đợi, nên đường import cũ (`tasks.enqueue`...) giữ nguyên nhưng các hàm trả Promise.

**Tech Stack:** Node 26, TypeScript 5.9, NestJS 12, `pg` 8.23.1, `node:test`.

**Spec:** `docs/superpowers/specs/2026-11-23-unified-database-design.md` (mục "Đợt 1").

## Global Constraints

- Giữ nguyên URL API (`/api/tasks`, `/api/tasks/stats`, `/api/tasks/op`, `/api/tasks/drain`, `/api/health`...).
- Node `>=26 <27`, PostgreSQL 18, `pg` đúng `8.23.1` (không thêm dependency mới).
- Giữ advisory lock `pg_try_advisory_lock(13478, 8788)` trong `src/postgres.ts`: vẫn chỉ một backend trên một database.
- Tên file/biến tiếng Việt cũ giữ nguyên; code mới viết TypeScript và được kiểm `strict` (thêm vào `tsconfig.check.json`).
- Dữ liệu Social (`cc_state`) chưa đổi trong đợt này (làm ở đợt 3). Phát hiện "bài/job tới hạn" vẫn đọc từ cục này.
- Không commit nếu chủ dự án chưa yêu cầu; các bước "Commit" dưới đây chỉ chạy khi được phép.

## Review Focus

1. Hai worker lấy việc cùng lúc: mỗi việc chỉ được một worker nhận.
2. Tiến trình chết khi việc đang `running`: sau khi khởi động lại việc quay về `queued`, không mất và không chạy hai lần.
3. Cùng một bài/job được xếp hai lần (tick chạy chồng): chỉ có một việc sống.
4. Khóa tài khoản quá hạn (tiến trình chết khi đang giữ khóa): khóa được thu hồi, tài khoản không kẹt vĩnh viễn.
5. Migration chạy hai lần hoặc hai tiến trình cùng chạy: không lỗi, không chạy lặp.

## Chuẩn bị môi trường test

Tests cần một PostgreSQL thật. Khởi động bằng compose rồi đặt `TEST_DATABASE_URL` (cùng URL với `DATABASE_URL` trong `.env`). Mỗi test tạo một schema ngẫu nhiên `t_<hex>` và xóa sau khi xong, nên không đụng dữ liệu thật. Nếu thiếu `TEST_DATABASE_URL`, test DB tự `skip` (không fail).

```bash
docker compose up -d --wait postgres
```

---

### Task 1: Pool dùng chung và bộ chạy migration

**Files:**
- Create: `src/db.ts`, `src/migrate.ts`, `migrations/001-hang-doi.sql`, `test/helpers/db.mts`, `test/db.test.mts`
- Modify: `tsconfig.check.json` (thêm `src/db.ts`, `src/migrate.ts`), `package.json` (không đổi `test` script: glob `test/*.test.mts` đã bao phủ)

**Interfaces:**
- Produces (`src/db.ts`):
  - `initDb(opts?: { url?: string; schema?: string }): Promise<void>` — mặc định `process.env.DATABASE_URL`; thiếu URL thì ném `Error('Thiếu DATABASE_URL cho PostgreSQL.')`. Có `schema` thì tạo schema nếu chưa có và đặt `search_path=<schema>` cho mọi kết nối của pool (qua option `-c search_path=...`). Gọi lại khi đã init thì không tạo pool thứ hai.
  - `getPool(): pg.Pool` — ném lỗi nếu chưa `initDb`.
  - `query<R extends pg.QueryResultRow = pg.QueryResultRow>(text: string, params?: unknown[]): Promise<pg.QueryResult<R>>`
  - `tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T>` — BEGIN/COMMIT, ROLLBACK khi `fn` ném lỗi, luôn `release()`.
  - `closeDb(): Promise<void>`
- Produces (`src/migrate.ts`): `runMigrations(dir?: string): Promise<string[]>` — mặc định `<ROOT>/migrations` (`ROOT` từ `src/store.ts`); trả danh sách tên file vừa áp dụng (rỗng nếu không có gì mới).
- Produces (`test/helpers/db.mts`): `withTestDb(fn: () => Promise<void>): () => Promise<void>` — nếu không có `TEST_DATABASE_URL` thì gọi `t.skip`-tương đương (trả sớm); ngược lại `initDb({url, schema: 't_'+hex})`, `runMigrations()`, chạy `fn`, rồi `DROP SCHEMA ... CASCADE` và `closeDb()`.

- [ ] **Step 1: Viết test thất bại** trong `test/db.test.mts`, dùng `withTestDb`:
  - `runMigrations áp dụng 001 đúng một lần`: lần gọi đầu trả mảng chứa `'001-hang-doi.sql'`; lần gọi thứ hai trả `[]`; `SELECT version FROM schema_migrations` có đúng 1 dòng.
  - `hai runMigrations song song không lỗi và không áp dụng lặp`: `Promise.all([runMigrations(), runMigrations()])` trên schema mới; tổng số tên file trả về gộp lại bằng 1.
  - `tx hoàn tác khi lỗi`: trong `tx` chèn một dòng vào `cc_account_locks` rồi ném lỗi; sau đó bảng rỗng.
  - `initDb không có URL thì báo lỗi rõ`: gọi `initDb({ url: '' })` khi không có env, `assert.rejects(..., /Thiếu DATABASE_URL/)`.
- [ ] **Step 2: Chạy để thấy thất bại**
  Run: `npm run build 2>&1 | tail -5; node --test test/db.test.mts` — Expected: FAIL (module `dist/src/db.js` chưa tồn tại).
- [ ] **Step 3: Cài đặt `src/db.ts` và `src/migrate.ts`.** `runMigrations`: trong một `tx`, lấy `pg_advisory_xact_lock(13478, 1)`, `CREATE TABLE IF NOT EXISTS schema_migrations(version integer PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`, đọc `*.sql` sắp theo tên, version là số đứng đầu tên file, bỏ qua version đã có, chạy từng file rồi ghi vào `schema_migrations`.
- [ ] **Step 4: Viết `migrations/001-hang-doi.sql`** (mọi `CREATE ... IF NOT EXISTS`):
  - `cc_tasks(id text PRIMARY KEY, seq bigint GENERATED ALWAYS AS IDENTITY, kind text NOT NULL, what text NOT NULL, created_by text NOT NULL DEFAULT 'human', priority int NOT NULL DEFAULT 1, account_id text, platform text, payload jsonb NOT NULL DEFAULT '{}', not_before timestamptz NOT NULL DEFAULT now(), ref_of text, dedupe_key text, status text NOT NULL DEFAULT 'queued', attempts int NOT NULL DEFAULT 0, max_attempts int NOT NULL DEFAULT 3, queued_at timestamptz NOT NULL DEFAULT now(), started_at timestamptz, finished_at timestamptz, locked_by text, locked_until timestamptz, result jsonb, error text, blocked_reason text)`.
  - Chỉ mục `cc_tasks_claim ON cc_tasks(status, not_before, priority, seq)` và chỉ mục duy nhất một phần `cc_tasks_dedupe ON cc_tasks(dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('queued','running','blocked')`.
  - `cc_account_locks(account_id text PRIMARY KEY, task_id text, what text NOT NULL DEFAULT '', since timestamptz NOT NULL DEFAULT now(), locked_until timestamptz NOT NULL)`.
- [ ] **Step 5: Chạy lại, mong đợi PASS**
  Run: `npm run build && node --test test/db.test.mts` — Expected: 4 test pass (hoặc skip nếu không có `TEST_DATABASE_URL`; tối thiểu test URL rỗng phải pass).
- [ ] **Step 6: Commit** — `git add src/db.ts src/migrate.ts migrations test tsconfig.check.json && git commit -m "feat(db): pool dùng chung và migration có version"`

---

### Task 2: `postgres.ts` dùng pool chung

**Files:**
- Modify: `src/postgres.ts` (`openStore`, `closeStore`), `server.ts` (gọi `initDb` + `runMigrations` trước `initializeStore`)
- Test: `test/db.test.mts` (thêm)

**Interfaces:**
- Consumes: `initDb`, `getPool`, `closeDb` (Task 1), `runMigrations`.
- Produces: `openStore(dir, initial)` giữ chữ ký cũ nhưng lấy `pool = getPool()` thay vì `new pg.Pool(...)`; `closeStore()` chỉ release `writer`, KHÔNG `pool.end()` (pool thuộc `db.ts`, đóng bằng `closeDb()` ở `server.ts` `close()`).

- [ ] **Step 1: Test thất bại** `openStore dùng pool chung`: với `withTestDb`, gọi `openStore(tmpDir, initial)` (đã import từ `dist/src/postgres.js`), kiểm `SELECT count(*) FROM cc_state` chạy được qua `query` của `db.ts` (cùng schema), rồi `closeStore()` và xác nhận `getPool()` vẫn dùng được (không bị `end`). Chạy: `node --test test/db.test.mts` — Expected: FAIL.
- [ ] **Step 2: Sửa `openStore`/`closeStore`** như Interfaces. Giữ nguyên advisory lock `(13478, 8788)` và toàn bộ logic nhập `db.json`/`runs.jsonl`.
- [ ] **Step 3: Sửa `server.ts`:** trong khối `try`, trước `initializeStore()` gọi `await initDb(); await runMigrations();`; trong `close()` thêm `await closeDb()` sau `closeStore()`.
- [ ] **Step 4: Chạy** `npm run build && node --test test/db.test.mts` — Expected: PASS.
- [ ] **Step 5: Kiểm thủ công:** `npm start`, `curl -s http://127.0.0.1:8788/api/health` trả `ok: true`; Ctrl+C thoát sạch (không treo). Expected: không còn dòng báo hai pool.
- [ ] **Step 6: Commit** — `git commit -am "refactor(db): postgres.ts dùng pool chung"`

---

### Task 3: Khóa tài khoản trong DB

**Files:**
- Create: `src/account-locks.ts`, `test/account-locks.test.mts`
- Modify: `src/tasks.ts` (xóa phần "Khoá theo từng account" và `accountLocks` Map; re-export từ `account-locks.ts`), `tsconfig.check.json`
- Modify các nơi gọi: chạy `grep -rn "lockAccount\|unlockAccount\|isAccountLocked\|accountLockSnapshot\|withAccountLock" src apps` và thêm `await` ở mọi nơi (hiện thấy `src/app.ts:389`).

**Interfaces:**
- Produces (`src/account-locks.ts`):
  - `export const LOCK_LEASE_MS = 15 * 60_000`
  - `export type LockInfo = { accountId: string; taskId: string | null; what: string; since: string }`
  - `lockAccount(accountId: string, o?: { taskId?: string | null; what?: string }): Promise<{ ok: true } | { ok: false; reason: string; heldBy: LockInfo }>`
  - `unlockAccount(accountId: string): Promise<boolean>`
  - `isAccountLocked(accountId: string): Promise<boolean>`
  - `accountLockSnapshot(): Promise<LockInfo[]>`
  - `withAccountLock<T>(accountId: string, what: string, fn: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; skipped: true; reason: string }>` — luôn mở khóa, kể cả khi `fn` ném lỗi.
  - Chỉ coi khóa còn hiệu lực khi `locked_until > now()`; khóa hết hạn bị thu hồi khi có người xin khóa mới.
  - `accountId` rỗng: `lockAccount` trả `{ ok: false, reason: 'thiếu accountId', heldBy: ... }` không ghi DB (giữ hành vi cũ; `heldBy` rỗng được phép).

- [ ] **Step 1: Test thất bại** (`withTestDb`): `lockAccount lần hai cùng account bị từ chối`, `unlockAccount mở khóa rồi lock lại được`, `khóa quá hạn được thu hồi` (UPDATE `locked_until = now() - interval '1 second'` rồi `lockAccount` ok), `hai lockAccount song song chỉ một ok` (`Promise.all` 2 lần, đúng 1 `ok: true`), `withAccountLock mở khóa khi fn ném lỗi`. Chạy: `node --test test/account-locks.test.mts` — Expected: FAIL.
- [ ] **Step 2: Cài đặt** bằng: xóa dòng hết hạn của account, rồi `INSERT ... ON CONFLICT (account_id) DO NOTHING RETURNING`; không có dòng trả về thì đọc người đang giữ để dựng `reason` giống chuỗi cũ (`kênh đang bận: <what> (từ <since>)`).
- [ ] **Step 3: Sửa `tasks.ts` và các nơi gọi** như trên. Chạy `npm run typecheck && npm run build` — Expected: không lỗi.
- [ ] **Step 4: Chạy** `node --test test/account-locks.test.mts` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat(queue): khóa tài khoản trong PostgreSQL"`

---

### Task 4: Hàng đợi `cc_tasks` và khôi phục khi khởi động

**Files:**
- Create: `src/task-queue.ts`, `test/task-queue.test.mts`
- Modify: `src/tasks.ts` (xóa phần hàng đợi `queue()`, `enqueue`...`clearQueue` và `handlers`; thêm `export * from "./task-queue.js"` và `export * from "./account-locks.js"`; giữ nguyên phần ticker), `src/jobs.ts:169` (`enqueueOp` trả Promise), `src/app.ts` (các route `/api/tasks*` thêm `await`), `src/boot.ts` (đoạn dòng 51 và hàm `status()` thành async + gọi `recoverStale` trước khi bật `tasks.start()`), `tsconfig.check.json`

**Interfaces:**
- Consumes: `query`, `tx` (Task 1); `lockAccount`, `unlockAccount` (Task 3).
- Produces (`src/task-queue.ts`), tên và tham số giữ như bản cũ trong `tasks.ts`, chỉ khác trả Promise:
  - `export type Task` — camelCase tương ứng cột (`id, seq, kind, what, createdBy, priority, accountId, platform, payload, notBefore, refOf, dedupeKey, status, attempts, maxAttempts, queuedAt, startedAt, finishedAt, result, error, blockedReason`); thời gian là ISO string.
  - `enqueue(t: { kind: string; what: string; createdBy?: 'human'|'ai'|'schedule'; priority?: number|'high'|'normal'|'low'; accountId?: string|null; platform?: string; payload?: object; notBefore?: string|null; refOf?: string|null; maxAttempts?: number; dedupeKey?: string|null }): Promise<Task>` — thiếu `what` hoặc `kind` thì ném cùng thông điệp cũ. Có `dedupeKey` đang sống thì KHÔNG tạo mới, trả về việc đang sống đó.
  - `getTask(id: string): Promise<Task | null>`; `listTasks(opts?: { status?: string|string[]; createdBy?: string; kind?: string; accountId?: string; live?: boolean; limit?: number }): Promise<Task[]>` (mới nhất trước); `stats(): Promise<{ total; live; byStatus; byCreatedBy; byKind; lockedAccounts; at }>`.
  - `registerHandler(kind: string, fn: (task: Task) => Promise<unknown>): { kind: string }`, `handlerNames(): string[]` (đồng bộ, handler giữ trong Map vì là code, không phải dữ liệu).
  - `claimNext(): Promise<Task | null>` — một câu `UPDATE ... WHERE id = (SELECT ... FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING`, thứ tự `priority, not_before, seq`, chỉ lấy `queued`/`blocked` đã tới `not_before`, bỏ qua việc có `account_id` đang bị khóa; đặt `running`, `attempts+1`, `locked_by=process.pid`, `locked_until=now()+LOCK_LEASE_MS`; nếu có `account_id` thì `lockAccount` (thất bại do đua thì trả việc về `queued` và `attempts-1`).
  - `finishTask(id, o: { ok: boolean; result?: unknown; error?: string|null; retryable?: boolean }): Promise<Task | null>` — logic thử lại giữ nguyên bản cũ (backoff `[0, 60_000, 300_000, 900_000]` ms, hết lượt thì `dead`, không retry được và còn lượt thì `failed`); luôn `unlockAccount`.
  - `blockTask(id, o?: { reason?: string; retryAfterMs?: number }): Promise<Task | null>`; `cancelTask(id, o?: { reason?: string }): Promise<{ ok: boolean; task?: Task; reason?: string }>` (không tìm thấy thì ném `không tìm thấy việc`); `drain(o?: { max?: number }): Promise<{ ran: number; results: unknown[] }>` (tuần tự, handler thiếu thì `dead` với thông điệp cũ); `clearQueue(o?: { keepLive?: boolean }): Promise<{ removed: number; left: number }>`.
  - `recoverStale(o?: { all?: boolean }): Promise<number>` — đưa việc `running` về `queued` (`all: true` cho mọi việc `running`, dùng lúc khởi động vì advisory lock bảo đảm chỉ có một tiến trình; mặc định chỉ việc có `locked_until < now()`), xóa `cc_account_locks` của chúng, trả số việc được phục hồi.
  - Giữ lại `KEEP_FINISHED = 500`: sau `enqueue`, xóa việc đã kết thúc cũ nhất vượt 500.

- [ ] **Step 1: Test thất bại** (`withTestDb`, mỗi test một dòng assert chính):
  - `enqueue rồi getTask trả cùng dữ liệu, status queued, priority mặc định 1`.
  - `enqueue không có what ném 'việc mới phải có mô tả (what)'`.
  - `dedupeKey đang sống: enqueue lần hai trả cùng id; sau finishTask ok thì enqueue lại tạo id mới`.
  - `claimNext chạy song song 2 lần trên 1 việc: đúng một lần nhận được, lần kia trả null`.
  - `claimNext bỏ qua việc của account đang bị khóa, lấy việc kế`.
  - `claimNext theo thứ tự priority rồi seq`.
  - `finishTask lỗi retryable: status queued, notBefore tương lai; hết lượt: dead`.
  - `recoverStale({ all: true }) đưa việc running về queued và mở khóa account của nó`; `việc đã done không bị đụng`.
  - `drain gọi handler đã đăng ký, ghi done; loại việc không có handler thành dead với 'chưa có bộ xử lý'`.
  - `cancelTask việc đã done trả { ok:false }`.
  Chạy `node --test test/task-queue.test.mts` — Expected: FAIL.
- [ ] **Step 2: Cài `src/task-queue.ts`** (bảng đã có từ migration 001); mapping cột `snake_case` ↔ `camelCase` trong một hàm `rowToTask(row): Task`.
- [ ] **Step 3: Sửa `tasks.ts`, `jobs.ts`, `app.ts`, `boot.ts`** như phần Files. Thứ tự khởi động trong `boot.ts`: `await recoverStale({ all: true })` TRƯỚC `tasks.start()`. Chạy `grep -rn "tasks\.\(enqueue\|getTask\|listTasks\|stats\|claimNext\|finishTask\|drain\|cancelTask\|clearQueue\)\|enqueueOp" src apps` để không sót chỗ gọi.
- [ ] **Step 4: Chạy** `npm run typecheck && npm run build && node --test test/task-queue.test.mts` — Expected: PASS.
- [ ] **Step 5: Kiểm thủ công:** `npm start`; `curl -s -X POST localhost:8788/api/tasks -H 'content-type: application/json' -d '{"kind":"x","what":"thử"}'` rồi `curl -s localhost:8788/api/tasks/stats`; dừng app bằng Ctrl+C, bật lại, `curl -s localhost:8788/api/tasks?live=1` vẫn thấy việc. Expected: việc còn nguyên sau khi khởi động lại.
- [ ] **Step 6: Commit** — `git add -A && git commit -m "feat(queue): hàng đợi cc_tasks bền, khôi phục khi khởi động"`

---

### Task 5: Publisher và scheduler job dùng hàng đợi bền

**Files:**
- Modify: `src/publisher.ts` (xóa `busy`, `queue`, `queued`, `enqueue` cục bộ, `queuePost`, `enqueueTask`, `queueState`; thêm handler), `src/jobs.ts` (xóa `running` Set; `runJob`/ticker dùng hàng đợi), `src/boot.ts` (`queueState` dùng bản mới), `src/agent.ts:221` (nếu gọi `queuePost`/`enqueueTask`)
- Test: `test/publisher-queue.test.mts`

**Interfaces:**
- Consumes: `enqueue`, `registerHandler`, `listTasks` (Task 4).
- Produces:
  - `queuePost(postId: string, opts?: { onlyFailed?: boolean }): Promise<{ queued: true }>` — gọi `enqueue({ kind: 'post.publish', what: 'Đăng bài <postId>', createdBy: 'schedule', refOf: postId, dedupeKey: 'post:' + postId, priority: 'normal', payload: { onlyFailed } })`.
  - Handler `post.publish` gọi `publishPost(task.refOf, { onlyFailed: task.payload.onlyFailed })`; ném lỗi thì hàng đợi tự thử lại (thay cho cơ chế `retryAfter` của bài giữ nguyên).
  - `queueState(): Promise<{ busy: boolean; waiting: number }>` — `busy` = có việc `post.publish` đang `running`; `waiting` = số việc `post.publish` ở `queued`/`blocked`.
  - Ticker `jobs`: với job tới hạn, `enqueue({ kind: 'job.run', what: 'Chạy job <name>', createdBy: 'schedule', refOf: job.id, dedupeKey: 'job:' + job.id, payload: { source: 'scheduler' } })` thay cho `runJob(...)` trực tiếp; handler `job.run` gọi `runJob(task.refOf, { source })`. `runJob` bỏ kiểm `running.has` (chống chạy đôi do `dedupeKey` lo); trường `job.status` vẫn đặt `running`/`idle` như cũ để UI không đổi.
  - Đường API "chạy ngay" giữ nguyên gọi `runJob` trực tiếp để vẫn trả kết quả cho người bấm; chống chạy đôi với ticker bằng cách `runJob` tự `enqueue` một việc `job.run` có `dedupeKey: 'job:' + id` ở trạng thái đang chạy hoặc bỏ qua nếu đã có việc sống cùng khóa (trả `{ skipped: true, reason: 'job đang chạy' }` như cũ).

- [ ] **Step 1: Test thất bại** (`withTestDb`, handler giả để không mở trình duyệt):
  - `queuePost hai lần liên tiếp chỉ tạo một việc sống` (đếm `listTasks({ kind: 'post.publish', live: true })` bằng 1).
  - `sau khi handler ném lỗi lần đầu, việc quay lại queued với notBefore tương lai` (dùng `registerHandler('post.publish', ...)` ghi đè bằng hàm ném lỗi; `drain`).
  - `tick đăng bài tới hạn: bài scheduledAt trong quá khứ sinh đúng một việc, bài tương lai không sinh việc` — dùng `queuePost` qua `tick()` với `getDb()` chứa 2 bài giả (cần `initializeStore` hoặc stub `getDb`; nếu nặng, kiểm `tick` bằng cách tiêm danh sách bài qua tham số `tick(posts = getDb().posts)`).
  Chạy `node --test test/publisher-queue.test.mts` — Expected: FAIL.
- [ ] **Step 2: Cài đặt** như Interfaces. `startPublisher()` vẫn đưa bài `publishing` kẹt về `scheduled` + `retryOnly` (giữ nguyên) vì trạng thái bài còn nằm trong cục JSON.
- [ ] **Step 3: Chạy** `npm run typecheck && npm run build && node --test test/*.test.mts` — Expected: tất cả PASS.
- [ ] **Step 4: Kiểm thủ công:** `npm start`, tạo một bài hẹn giờ vài giây tới, dừng app đúng lúc việc `post.publish` ở `running` (dùng `SIGINT`), bật lại; việc phải về `queued` rồi chạy tiếp, bài không bị đăng hai lần. Ghi lại kết quả vào mô tả commit.
- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat(queue): publisher và scheduler job chạy qua cc_tasks"`

---

### Task 6: Sức khỏe, tài liệu, kiểm toàn bộ

**Files:**
- Modify: `src/app.ts` (`dashboardHealth` thêm `queue: { queued, running, blocked, dead }` từ `stats()`), `README.md` (mục cài đặt: nêu `TEST_DATABASE_URL` và `docker compose up -d --wait postgres`; thêm một đoạn "Hàng đợi nằm trong PostgreSQL"), `.env.example` (thêm dòng `TEST_DATABASE_URL=` để trống)
- Test: `test/embedded-apps.test.mts` (nếu kiểm health, thêm trường `queue`)

**Interfaces:** Consumes `stats()` (Task 4).

- [ ] **Step 1:** Thêm trường `queue` vào `/api/health`; viết test nhỏ kiểm `dashboardHealth()` có `queue.queued` là số (dùng `withTestDb`).
- [ ] **Step 2: Chạy toàn bộ:** `npm test` (có `TEST_DATABASE_URL`) — Expected: typecheck, build và mọi test PASS, không test nào skip do thiếu DB.
- [ ] **Step 3: Rà soát:** `grep -rn "getDb().tasks\|d.tasks\|accountLocks\|new Set()\|busy" src/tasks.ts src/publisher.ts src/jobs.ts` — Expected: không còn trạng thái hàng đợi/khóa nào giữ trong RAM (ngoại trừ ticker Map và handler Map).
- [ ] **Step 4: Cập nhật** `docs/superpowers/specs/2026-11-23-unified-database-design.md` mục Đợt 1 nếu thực tế lệch (ghi rõ chỗ lệch).
- [ ] **Step 5: Commit** — `git add -A && git commit -m "docs+health: hàng đợi bền trong PostgreSQL"`
