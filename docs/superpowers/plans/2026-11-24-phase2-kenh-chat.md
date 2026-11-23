# Đợt 2: Kênh Chat vào DB chung, bỏ code cũ — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dữ liệu Kênh Chat không bí mật (nhật ký, vé của chủ, danh sách đã nhắc) nằm trong PostgreSQL cùng một schema với phần Social; bỏ đường nhập SQLite cũ và tự cập nhật từ upstream.

**Architecture:** Migration `002-kenh-chat.sql` chuyển các bảng từ schema `kenh_chat` sang schema hiện hành (giữ nguyên dữ liệu) và thêm 3 bảng mới. `apps/kenh-chat` mở DB không còn tự tạo schema. Ba kho nhỏ (`nhat-ky.mts`, `ve.mts`, `da-nhac.mts`) thay các file JSON.

**Tech Stack:** Node 26, TypeScript 5.9, `pg` 8.23.1, `node:test`.

**Spec:** `docs/superpowers/specs/2026-11-23-unified-database-design.md` (Đợt 2). Các quyết định của chủ dự án ngày 2026-11-24: (1) bí mật (mật khẩu quản trị, token, khóa API, cookie/phiên Zalo, phiên quản trị) GIỮ ở file chmod 0600 như cũ; (2) xóa hẳn đường nhập dữ liệu cũ; (3) gỡ tự cập nhật từ upstream.

## Global Constraints

- Giữ nguyên URL API và hình dạng JSON trả về (`/api/nhat-ky` vẫn trả mảng object mới nhất trước, tối đa 100).
- KHÔNG đưa bí mật vào DB: `cau-hinh.json`, file đăng nhập Zalo (`fileDangNhap`), `.phien.json` giữ nguyên là file.
- Không xóa dữ liệu thật: migration chỉ `ALTER TABLE ... SET SCHEMA`, không `DROP ... CASCADE`; schema `kenh_chat` chỉ được `DROP SCHEMA` (không CASCADE) khi đã rỗng.
- Giữ nguyên các định danh dữ liệu `revidapi-erp`, `revidapi-crm`, `revidapi-nhansu`, `revidapi-vanhanh` (là khóa dữ liệu trong bảng `erp`, không phải thương hiệu) và `coSo: "https://revidapi.com"` (địa chỉ dịch vụ AI, đã cấu hình được). Không đổi trong đợt này.
- Không chạm kịch bản cài đặt `*.sh`/`*.ps1` (chưa đọc; xem mục "Không làm").
- Test DB cần `TEST_DATABASE_URL`; test không được đụng schema `kenh_chat` thật nếu nó đã tồn tại.

## Review Focus

1. Máy đã có dữ liệu trong schema `kenh_chat`: sau migration mọi hàng còn nguyên, ở schema hiện hành, và chạy lại không lỗi.
2. Máy mới chưa có schema `kenh_chat`: migration vẫn chạy.
3. Vé chủ: số vé không trùng sau khi khởi động lại; gộp câu hỏi trong 10 phút vẫn đúng; vé quá 3 ngày bị dọn.
4. Nhật ký: ghi đồng thời nhiều dòng không làm lỗi; luôn giữ tối đa 2000 dòng.
5. Bảng thiếu (chưa chạy migration): app Kênh Chat báo lỗi tiếng Việt rõ ràng thay vì lỗi SQL khó hiểu.

## Không làm trong đợt này

- Kịch bản cài đặt `cai-dat*.sh`, `cai-dat-windows.ps1`, `dat-ten-mien.sh` (có tham chiếu upstream; cần xem riêng).
- Đổi tên các khóa dữ liệu `revidapi-*`.
- Dựng video (đợt 4), dữ liệu Social (đợt 3).
- Pool riêng của `apps/kenh-chat` (app build riêng, có `pg` riêng): dùng chung database và schema, chưa dùng chung object pool.

---

### Task 1: Migration 002 — gom schema và thêm bảng mới

**Files:**
- Create: `migrations/002-kenh-chat.sql`, `test/kenh-migration.test.mts`

**Interfaces:**
- Produces: bảng `tai_lieu, doan, cuoc, tin, nho_khach, hoc, erp, erp_dem` (định nghĩa y hệt `apps/kenh-chat/postgres.mts` hiện tại) ở schema hiện hành, cộng:
  - `nhat_ky(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, luc timestamptz NOT NULL DEFAULT now(), du_lieu jsonb NOT NULL)`
  - `ve(so bigint PRIMARY KEY, khoa text NOT NULL, hoi text NOT NULL, ten text NOT NULL DEFAULT '', luc bigint NOT NULL, xong boolean NOT NULL DEFAULT false)` và `SEQUENCE ve_so_seq START 1001`
  - `da_nhac(loai text NOT NULL, khoa text NOT NULL, luc timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(loai, khoa))` (`loai` là `chu` hoặc `nv`)

- [ ] **Step 1: Viết test thất bại** `test/kenh-migration.test.mts` (dùng `withTestDb({ migrate: false })` rồi `runMigrations()`):
  - `máy mới: tạo đủ 11 bảng` — sau migration, `to_regclass` của từng bảng trên khác null.
  - `chuyển dữ liệu từ schema kenh_chat cũ`: chỉ chạy khi `to_regnamespace('kenh_chat') IS NULL` (nếu đã có thì `t.skip`). Tạo `kenh_chat` với bảng `cuoc` đúng cột cũ và 1 hàng, chạy migration, assert hàng nằm ở `cuoc` của schema test, `to_regnamespace('kenh_chat')` là null; `finally` luôn `DROP SCHEMA IF EXISTS kenh_chat CASCADE` chỉ khi test tự tạo nó.
  - `chạy lại không lỗi` — `runMigrations()` lần hai trả `[]`.
  Run: `node --env-file=.env --test test/kenh-migration.test.mts` — Expected: FAIL (thiếu 002).
- [ ] **Step 2: Viết `migrations/002-kenh-chat.sql`.** Thứ tự: nếu `kenh_chat` tồn tại thì `DROP TABLE IF EXISTS kenh_chat.migrations` (chỉ là dấu nhập SQLite), rồi chuyển từng bảng có trong danh sách bằng `ALTER TABLE kenh_chat.<bảng> SET SCHEMA <current_schema()>` (khối `DO $$ ... format('%I', ...) ... $$`, chỉ chuyển nếu bảng đích chưa tồn tại); sau đó `CREATE TABLE IF NOT EXISTS` toàn bộ bảng ở Interfaces; cuối cùng `DROP SCHEMA kenh_chat` (không CASCADE) nếu tồn tại và rỗng.
- [ ] **Step 3: Chạy** `npm run build && node --env-file=.env --test test/kenh-migration.test.mts test/db.test.mts` — Expected: PASS. (`db.test.mts` có assert `001` chỉ một lần; điều chỉnh để nó khớp danh sách file migration thay vì ngầm chỉ có 001.)
- [ ] **Step 4: Commit** — `git add migrations test && git commit -m "feat(kenh-chat): migration 002 gom schema, thêm nhat_ky, ve, da_nhac"`

---

### Task 2: Kênh Chat mở DB không tự tạo schema, bỏ nhập SQLite cũ

**Files:**
- Modify: `apps/kenh-chat/postgres.mts` (xóa `schema`, `columns`, `importLegacy`, tạo schema, bảng `migrations`, tham số `directory` còn lại không dùng), `apps/kenh-chat/kho-tai-lieu.mts:39` (`moKho`), `apps/kenh-chat/server.mts:147` (`moKho(DATA)`)
- Delete: `apps/kenh-chat/migrate.mts`
- Modify: `package.json` (xóa script `migrate:chat`), `README.md` (xóa mục "Chuyển Kênh Chat từ SQLite sang PostgreSQL" và dòng nhắc `KENH_DATA`/`kho.db`), `apps/kenh-chat/HUONG-DAN.md` nếu có nhắc SQLite

**Interfaces:**
- Produces: `openDatabase(indexText): Promise<Db>` giữ nguyên hình dạng `Db` (`exec`, `all`, `get`, `close`, `transaction`); không còn `directory`. Pool KHÔNG đặt `search_path` riêng. Khi thiếu bảng (`to_regclass('cuoc')` là null) ném `Error("Chưa chạy migration. Khởi động bằng npm start ở thư mục gốc ChannelCue.")`.

- [ ] **Step 1: Viết test thất bại** trong `test/embedded-apps.test.mts` hoặc file mới `test/kenh-open.test.mts`: dùng `withTestDb` (đã migrate) rồi gọi `openDatabase` của `apps/kenh-chat/dist/postgres.mjs` với `DATABASE_URL` trỏ schema test (đặt `process.env.DATABASE_URL` kèm `?options=-c%20search_path%3D<schema>`); assert `insertChunks` + truy vấn một bảng chạy được; và test thứ hai với DB trống (`migrate:false`) ném `/Chưa chạy migration/`. Expected: FAIL.
- [ ] **Step 2: Sửa `postgres.mts`** như Interfaces; cập nhật nơi gọi `moKho`. Giữ `insertChunks` và các hàm không liên quan.
- [ ] **Step 3: Xóa `migrate.mts`, script `migrate:chat`, các đoạn README** như phần Files.
- [ ] **Step 4: Chạy** `npm run build && node --env-file=.env --test test/*.test.mts` — Expected: PASS.
- [ ] **Step 5: Kiểm thủ công:** `PORT=8790 npm start`, mở `/kenh-chat/`, `curl -s localhost:8790/api/health` — Expected: `apps["kenh-chat"].ok` là true.
- [ ] **Step 6: Commit** — `git commit -am "refactor(kenh-chat): dùng schema chung, bỏ nhập SQLite cũ"`

---

### Task 3: Nhật ký vào bảng `nhat_ky`

**Files:**
- Create: `apps/kenh-chat/nhat-ky.mts`, `test/nhat-ky.test.mts`
- Modify: `apps/kenh-chat/server.mts` (xóa `FILE_NK`; thay `ghiNhatKy` và route `/api/nhat-ky`)

**Interfaces:**
- Produces: `moNhatKy(db: Db): { ghi(o: Record<string, unknown>): Promise<void>; gan(n?: number): Promise<Record<string, unknown>[]> }`
  - `ghi` chèn `{ luc: <ISO>, ...o }` với `vao` cắt 300 ký tự, `ra` cắt 300 (giữ đúng quy tắc cũ), rồi xóa dòng vượt quá 2000 (theo `id`).
  - `gan(n = 100)` trả mảng object mới nhất trước.
  - `ghiNhatKy` ở `server.mts` trở thành `(o) => nhatKy.ghi(o).catch(() => {})` (nhật ký hỏng không được làm hỏng bot).

- [ ] **Step 1: Test thất bại:** `ghi` rồi `gan` trả đúng thứ tự mới nhất trước; `ghi` 2100 dòng song song (`Promise.all` theo lô 50) thì `count(*)` đúng 2000; `vao` dài 500 ký tự bị cắt còn 300. Expected: FAIL.
- [ ] **Step 2: Cài `nhat-ky.mts`; nối vào `server.mts`;** xóa mọi `fs` liên quan `nhat-ky.jsonl`.
- [ ] **Step 3: Chạy** `npm run build && node --env-file=.env --test test/nhat-ky.test.mts` — Expected: PASS.
- [ ] **Step 4: Commit** — `git commit -am "feat(kenh-chat): nhật ký trong PostgreSQL"`

---

### Task 4: Vé của chủ và danh sách đã nhắc vào DB

**Files:**
- Create: `apps/kenh-chat/ve.mts`, `apps/kenh-chat/da-nhac.mts`, `test/ve.test.mts`
- Modify: `apps/kenh-chat/tra-loi.mts` (constructor, `luuVe`, `hoiChu`, `tinCuaChu`), `apps/kenh-chat/bao-cao-chu.mts:31-36` (`lichBaoCao`), `apps/kenh-chat/server.mts:153,204` (bỏ `fileVe`, `fileNhac`)

**Interfaces:**
- Produces (`ve.mts`): `moVe(db: Db): { moi(khoa: string, hoi: string, ten: string): Promise<{ so: string }>; lay(so: string): Promise<{ so: string; khoa: string; hoi: string; ten: string; luc: number; xong: boolean } | null>; dong(so: string): Promise<void> }`
  - `moi`: có vé chưa xong của cùng `khoa` trong 600 000 ms gần nhất thì nối `\n` + `hoi` vào vé đó và trả số cũ; ngược lại tạo vé mới với `nextval('ve_so_seq')`. Mỗi lần `moi` xóa vé quá 3 ngày và chỉ giữ 200 vé mới nhất.
  - `lay` trả `null` nếu vé không tồn tại (đã dọn).
- Produces (`da-nhac.mts`): `moDaNhac(db: Db): { co(loai: 'chu' | 'nv', khoa: string): Promise<boolean>; them(loai: 'chu' | 'nv', khoa: string): Promise<void> }`; mỗi `loai` giữ tối đa 2000 khóa mới nhất.
- `BoNao` constructor nhận `ve` (kết quả `moVe`) thay `fileVe`; `lichBaoCao({ ..., daNhac })` nhận `daNhac` thay `fileNhac`. Đọc `tra-loi.mts` và `bao-cao-chu.mts` để thay đủ mọi chỗ dùng `this.ve`, `daNhac`, `daNhacNv`.

- [ ] **Step 1: Test thất bại** (`test/ve.test.mts`, `withTestDb`, tải `apps/kenh-chat/dist/ve.mjs`): `moi` hai lần cùng khoa trong 10 phút trả cùng `so` và `hoi` được nối; khoa khác trả số khác và tăng dần từ 1001; `dong` rồi `moi` cùng khoa trả số mới; vé có `luc` 4 ngày trước bị dọn khi gọi `moi`; sau khi đóng và mở lại kết nối số vé vẫn tăng, không trùng (mô phỏng khởi động lại bằng tạo lại `moVe(db)`); `da-nhac`: `them` rồi `co` là true; thêm 2005 khóa thì còn 2000. Expected: FAIL.
- [ ] **Step 2: Cài hai kho và sửa `tra-loi.mts`, `bao-cao-chu.mts`, `server.mts`.** `tinCuaChu` dùng `await ve.lay(m[1])` và `await ve.dong(...)` thay `v.xong = true; this.luuVe()`.
- [ ] **Step 3: Chạy** `npm run build && node --env-file=.env --test test/*.test.mts` — Expected: PASS.
- [ ] **Step 4: Commit** — `git commit -am "feat(kenh-chat): vé của chủ và danh sách đã nhắc trong PostgreSQL"`

---

### Task 5: Gỡ tự cập nhật từ upstream

**Files:**
- Modify: `apps/kenh-chat/server.mts` (xóa `TEN_GOI`, `BAN` nếu chỉ phục vụ cập nhật, `capNhatTuRevidAPI`, `capNhat`, `soBan`, `xemBanMoi`, `lamCapNhat` và các route/trường gọi chúng), `apps/kenh-chat/quan-tri.ts` (nút/biểu ngữ "Cập nhật"), `apps/kenh-chat/noi-dung.mts:37` (User-Agent thành `Mozilla/5.0 (ChannelCue)`), `apps/kenh-chat/HUONG-DAN.md`
- Test: `test/embedded-apps.test.mts` (thêm assert)

**Interfaces:** không có hàm mới. `GET /api/trang-thai` (hoặc route đang trả `capNhat.moi`; tìm bằng `grep -n "capNhat" apps/kenh-chat/server.mts`) vẫn trả các trường còn lại, không còn trường cập nhật.

- [ ] **Step 1: Test thất bại:** đọc `apps/kenh-chat/server.mts` đã build (`dist/server.mjs`) và assert nó không chứa chuỗi `kenh-chat.tgz` và `kenh-chat-ban.txt`; đọc `apps/kenh-chat/dist/client/quan-tri.js` và assert không chứa `cap-nhat` (hoặc đúng đường dẫn route cập nhật tìm được). Expected: FAIL.
- [ ] **Step 2: Xóa mã cập nhật** và mọi tham chiếu UI; không đụng `coSo`/`/v1/account` (dịch vụ AI).
- [ ] **Step 3: Chạy** `npm test` — Expected: typecheck, build và mọi test PASS.
- [ ] **Step 4: Commit** — `git commit -am "chore(kenh-chat): gỡ tự cập nhật từ upstream"`

---

### Task 6: Dọn tài liệu và kiểm tra toàn bộ

**Files:** Modify: `README.md`, `docs/superpowers/specs/2026-11-23-unified-database-design.md` (ghi chú thực hiện đợt 2).

- [ ] **Step 1:** `grep -rn "kho.db\|nhat-ky.jsonl\|ve-chu.json\|da-nhac.json\|KENH_DATA" README.md apps docs src` — Expected: chỉ còn tham chiếu hợp lệ (`KENH_DATA` cho file bí mật), không còn nhắc `kho.db`, `nhat-ky.jsonl`, `ve-chu.json`, `da-nhac.json` ngoài ghi chú lịch sử.
- [ ] **Step 2:** README nêu rõ: bí mật (cấu hình, phiên Zalo, phiên quản trị) vẫn là file trong `KENH_DATA`, còn lại nằm trong PostgreSQL.
- [ ] **Step 3: Chạy toàn bộ:** `npm test` — Expected: PASS, không test DB nào bị skip.
- [ ] **Step 4: Commit** — `git commit -am "docs: ghi chú đợt 2"`
