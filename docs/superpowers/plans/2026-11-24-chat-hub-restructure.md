# Tái cấu trúc `apps/chat-hub` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Đổi tên định danh nội bộ của `apps/chat-hub` sang tiếng Anh, tách `server.mts` thành router + module route, đưa 5 kênh chat về một interface `Channel` + registry — hành vi và mọi dữ liệu bên ngoài giữ nguyên.

**Architecture:** `server.mts` còn khởi tạo + `listen`; `bootstrap.mts` là nơi duy nhất dựng và nối service; `http/` có `Router` + module route theo miền; `channels/` có interface + registry + một file mỗi kênh; `lib/` chứa hàm thuần dùng chung; `domain/` chứa các lớp nghiệp vụ đã đổi tên.

**Tech Stack:** Node 26, TypeScript 5.9 (`noCheck` cho server — giữ nguyên), `pg`, `node:test`.

**Spec:** `docs/superpowers/specs/2026-11-24-chat-hub-restructure-design.md`

## Global Constraints

- **Không đổi** (spec "Không phải mục tiêu"): tên bảng/cột DB; URL API (`/api/dang-nhap`…), `/webhook/*`, `/web/*`, `/bang/*`, `/.well-known/kenh-chat`; khóa trong `cau-hinh.json` (`matKhau`, `tenMien`, `hoiNhanh`…) và field JSON API trả giao diện; chuỗi hiển thị cho người dùng; khóa dữ liệu `revidapi-*`; `coSo: "https://revidapi.com"`.
- Điểm vào giữ nguyên: `dist/server.mjs`, `admin.html`, `dist/client/quan-tri.js`, `dist/client/web-widget.js`; `server.mts` vẫn `export { server }` và không `listen` khi có `REVID_GOP`.
- Code di chuyển giữ nguyên kiểm tra bảo mật: chống SSRF (`ipNoiBo`/`anToan`), `timingSafeEqual` mật khẩu/chữ ký webhook, giới hạn 10 lần sai/15 phút, giới hạn 15 tin web/phút/IP, che bí mật `••••xxxx`, ghi cấu hình atomic + chmod 0600.
- Mỗi task kết thúc với `npm test` xanh từ thư mục gốc (`TEST_DATABASE_URL` phải đặt; không đặt thì test DB bị skip và task **chưa xong**) và một commit riêng.
- Quy ước tên: file `kebab-case.mts`, class `PascalCase`, hàm/biến `camelCase`, hằng `UPPER_SNAKE`; dịch theo nghĩa (bảng đối chiếu ở Task 2).
- Cấm: sửa logic, thêm tính năng, thêm pattern không có hai nơi dùng.

## Review Focus

1. Webhook sai chữ ký (Facebook, Zalo OA, WooCommerce, Google Sheet) vẫn bị từ chối 403; WooCommerce "ping" không phải JSON vẫn trả 200 `ok` → Task 1.
2. Tài khoản nhân viên chỉ vào được `/api/trang-thai`, `/api/hop-thu*`, `/api/erp/(doi|ghi|dem|toi)`; còn lại 403 → Task 1.
3. Sai mật khẩu 10 lần rồi thì lần 11 trả 429 → Task 1.
4. Request qua tunnel/proxy (có header `x-forwarded-for`) vào `/` khi `CHO_QUAN_TRI_HTTPS` tắt: không lộ trang quản trị (404, hoặc chỉ thẻ meta Zalo) → Task 1.
5. Cấu hình gửi ra giao diện che `khoa`, token, secret; ô còn nguyên `••••xxxx` khi lưu thì giữ giá trị cũ → Task 4 (`publicConfig`/`keepIfMasked`).
6. Cài đặt: bộ cài copy cả thư mục con, không chỉ `*.mts` phẳng → Task 8.

---

### Task 1: Test đặc trưng cho server (lưới an toàn)

**Files:**
- Create: `test/chat-hub-server-characterization.test.mts`

**Interfaces:**
- Produces: `startKenhServer(schema: string): Promise<{ base: string; close(): Promise<void> }>` (hàm trợ giúp trong chính file test) — đặt env `REVID_GOP=1`, `KHONG_DUONG_HAM=1`, `KENH_DATA=<thư mục tạm>`, `MAT_KHAU=test-pass`, bỏ `REVIDAPI_KEY`, `TU_VAN_HANH`, `KENH_BANG_DIR`; chạy trong `voiSchema`; `await import('../apps/chat-hub/dist/server.mjs?x=' + Date.now())`; `server.listen(0, '127.0.0.1')`.

- [ ] **Step 1: Viết test (phải xanh ngay trên code hiện tại).** Dùng `withTestDb`, `fetch` thật tới `base`. Các test:
  - `route cần đăng nhập trả 401 khi chưa đăng nhập` — bảng `[method, path]` cho mọi route `/api/*` có trong `server.mts` (lấy bằng `grep -n 'p === "/api\|p.startsWith("/api'`): assert 401 body `{ loi: "Chưa đăng nhập." }`; đường không phải `/api/` (`/khong-co`) assert 404.
  - `đăng nhập`: sai mật khẩu → 401 `{ loi: "Sai mật khẩu." }`; đúng (`test-pass`) → 200 và header `set-cookie` chứa `phien=`; với cookie đó `GET /api/trang-thai` → 200.
  - `sai 10 lần thì lần 11 trả 429` (đặt header `x-real-ip` cố định là không dùng được vì socket là 127.0.0.1 — dùng đúng cơ chế `ipThat` hiện có: gửi `x-forwarded-for: 9.9.9.9`).
  - `nhân viên chỉ dùng Hộp thư`: ghi một nhân viên vào `cau-hinh.json` của `KENH_DATA` **trước** khi import server (`nhanVien: [{ id: 'n1', ten: 'A', boPhan: 'ban-hang', mk: <scrypt hash theo định dạng "muối:hex"> }]`), đăng nhập bằng mật khẩu đó, assert `GET /api/cau-hinh` → 403 `{ loi: "Tài khoản nhân viên chỉ dùng Hộp thư." }`, `GET /api/hop-thu` → 200.
  - `webhook sai chữ ký`: `POST /webhook/facebook` và `POST /webhook/zalo-oa` không có chữ ký → 403; `POST /webhook/woocommerce` với thân `ping=1` (không phải JSON) → 200 `ok`; thân JSON không ký → 403; `POST /webhook/google-sheet` mã sai → 403.
  - `qua tunnel không lộ trang quản trị`: `GET /` với header `x-forwarded-for: 1.2.3.4` → 404 hoặc chỉ HTML có thẻ `zalo-platform-site-verification`, không chứa `quan-tri.js`.
  - `trang quản trị và widget`: `GET /` → 200 hoặc 503 nếu thiếu `admin.html` đã build (đã build thì 200); `GET /web/widget.js` → 200 hoặc 503 với body `{loi}`; `GET /web/tin?ma=sai` → 400 `{ loi: "sai mã" }`.
- [ ] **Step 2: Chạy** `npm run build && node --env-file-if-exists=.env --test test/chat-hub-server-characterization.test.mts` — Expected: PASS. Nếu có route trả mã khác dự đoán, **sửa kỳ vọng theo hành vi thật hiện tại**, không sửa server.
- [ ] **Step 3: Commit** — `git add test && git commit -m "test(kenh-chat): đóng băng hành vi route trước khi tái cấu trúc"`

---

### Task 2: Hạ tầng build thư mục con + đổi tên/di chuyển domain và lib

**Files:**
- Modify: `apps/chat-hub/tsconfig.server.json` (`include: ["*.mts", "**/*.mts"]`, `exclude: ["dist", "node_modules"]`), `apps/chat-hub/server.mts` (import mới), mọi file `apps/chat-hub/*.mts` được di chuyển, `test/nhat-ky.test.mts`, `test/ve.test.mts`, `test/chat-hub-open.test.mts`, `test/chat-hub-no-update.test.mts`
- Move + đổi tên định danh (dùng `git mv` để giữ lịch sử): theo bảng dưới

**Interfaces:**
- Produces: đường dẫn module mới và tên export mới (bảng dưới). Mọi task sau dùng tên mới.

| File cũ | File mới | Tên chính (cũ → mới) |
|---|---|---|
| `hop-thu.mts` | `domain/inbox.mts` | `HopThu`→`Inbox`, `ghi`→`record`, `tiepQuan`→`takeOver`, `don`→`prune`, `thongKe`→`stats`, `tongChuaDoc`→`totalUnread`, `TIEP_QUAN_PHUT`→`TAKEOVER_MINUTES` |
| `kho-tai-lieu.mts` | `domain/knowledge-base.mts` | `KhoTaiLieu`→`KnowledgeBase`, `moKho`→`openKnowledgeBase` (hoặc dùng `openDatabase` nếu chỉ bọc), `nhapThuMucCu` giữ chức năng, đổi tên `importLegacyFolder` |
| `tra-loi.mts` | `domain/reply-engine.mts` | `BoNao`→`ReplyEngine`, `laCauCut`→`isTruncatedAnswer`, `boSuyNghi`→`stripThinking` |
| `quyen.mts` | `domain/permissions.mts` | `BO_PHAN`→`DEPARTMENTS`, `quyenCua`→`permissionsOf`, `duocDoc`→`canRead`, `choXem`→`redactForView`, `locGhi`→`filterWrites` |
| `nhan-vien-ai.mts` | `domain/ai-staff.mts` | `NhanVienAi`→`AiStaff` |
| `bao-cao-chu.mts` | `domain/owner-report.mts` | `lichBaoCao`→`scheduleOwnerReport` |
| `tu-van-hanh.mts` | `domain/ops-advisor.mts` | `TuVanHanh`→`OpsAdvisor` |
| `dang-bai.mts` | `domain/post-scheduler.mts` | `lichDangBai`→`schedulePosts` |
| `cham-diem.mts` | `domain/scoring.mts` | — |
| `so-lieu.mts` | `domain/stats.mts` | — |
| `thi-truong.mts` | `domain/market.mts` | — |
| `erp.mts` | `domain/erp.mts` | `Erp` giữ; `timThuMucDrive`→`findDriveFolder` |
| `nhat-ky.mts` | `domain/journal.mts` | `moNhatKy`→`openJournal`, `ghi`→`write`, `gan`→`latest` |
| `ve.mts` | `domain/tickets.mts` | `moVe`→`openTickets` |
| `da-nhac.mts` | `domain/reminded.mts` | `moDaNhac`→`openReminded` |
| `noi-dung.mts` | `lib/web-content.mts` | `ipNoiBo`→`isInternalIp`, `anToan`→`isSafeUrl`, `tai`→`fetchLimited`, `moRongLink`→`expandLinks`, `anhDataUri`→`imageDataUri`, `taiAnh`→`downloadImage`, `tachAnh`→`extractImages` |
| `trinh-duyet.mts` | `lib/browser.mts` | `trinhDuyet`→`createBrowserPool`, `LOAI_TD`→`BROWSER_KINDS` |
| `postgres.mts` | giữ nguyên | — |

- [ ] **Step 1: Viết test hạ tầng** `test/chat-hub-layout.test.mts`: đọc `apps/chat-hub/tsconfig.server.json`, assert `include` phủ `**/*.mts`; sau `npm run build`, assert tồn tại `apps/chat-hub/dist/domain/inbox.mjs`, `dist/lib/web-content.mjs`, `dist/server.mjs`. Chạy → FAIL.
- [ ] **Step 2: Tạo `apps/chat-hub/lib/text.mts`, `lib/documents.mts`, `lib/password.mts`** bằng cách cắt khỏi `server.mts` / `kho-tai-lieu.mts` (không sửa thân hàm, chỉ đổi tên): `stripDiacritics(s: string): string` (từ `boDau`), `decodeXmlEntities(x: string): string` (`giaiXml`), `extractPdfText(buf): Promise<string>` (`bocChuPdf`), `openZip(buf)` (`moZip`), `extractDocxText(buf)`, `extractXlsxText(buf)`, `hashPassword(pw: string, salt?: string): string` (`bamMk`), `verifyPassword(pw: string, stored: string): boolean` (`dungMkNv`). Test đơn vị `test/chat-hub-lib.test.mts`: `stripDiacritics("Đường Hà Nội") === "duong ha noi"`; `verifyPassword("a", hashPassword("a"))` đúng, `verifyPassword("b", hashPassword("a"))` sai; `isSafeUrl("http://127.0.0.1/x")` và `isSafeUrl("http://10.0.0.5")` đều `false`, `isSafeUrl("ftp://x")` `false`.
- [ ] **Step 3: `git mv` + đổi tên theo bảng.** Mỗi lần đổi tên một định danh: grep mọi tham chiếu (`grep -rn "<tênCũ>" apps/chat-hub test src`) trước, sửa hết, rồi build. Cập nhật import (`.mjs`) trong mọi file và test. Tên không có trong bảng: tự dịch theo quy ước. **Không đổi** khóa dữ liệu, tên cột SQL, hay chuỗi hiển thị.
- [ ] **Step 4: Chạy** `npm test` — Expected: PASS (gồm Task 1). Build lỗi "không tìm thấy" nghĩa là sót tham chiếu. Thêm một lần `npx tsc -p apps/chat-hub/tsconfig.server.json --noCheck false --noEmit` chỉ để soi lỗi `Cannot find name`/`has no exported member` và sửa những lỗi đó (các lỗi kiểu khác bỏ qua).
- [ ] **Step 5: Commit** — `git add -A apps/chat-hub test && git commit -m "refactor(kenh-chat): thư mục domain/lib, đổi tên định danh sang tiếng Anh"`

---

### Task 3: Channel interface, registry, tách `kenh.mts`

**Files:**
- Create: `apps/chat-hub/channels/channel.mts`, `registry.mts`, `sent-tracker.mts`, `zalo-personal.mts`, `zalo-oa.mts`, `facebook-page.mts`, `telegram.mts`, `web-chat.mts`, `test/chat-hub-channels.test.mts`
- Delete: `apps/chat-hub/kenh.mts` (sau khi tách)
- Modify: `apps/chat-hub/server.mts` (dựng `KENH`/`ZALO`/`nhanVienTraLoi`… qua registry)

**Interfaces:**
- Produces (`channels/channel.mts`):
  ```ts
  export type SendKind = "text" | "image" | string;   // giữ đúng giá trị `loai` mà kenh.mts đang nhận
  export interface Channel {
    readonly id: string;                      // "zalo" | "zalo2" | "zalo3" | "zalo-oa" | "fb" | "telegram" | "web" — đúng khóa `KENH` hiện tại
    readonly status: string;                  // chuỗi hiện tại của `trangThai`
    send(threadId: string, text: string, kind?: SendKind): Promise<unknown>;   // từ `gui`
    start?(): void | Promise<void>;           // Zalo: `moLai`, Telegram: `chay`
    stop?(): void;                            // Zalo: `ngat`
  }
  export interface WebhookChannel extends Channel {
    verifySignature(body: Buffer, signature: unknown): boolean;   // từ `chuKyDung`
    handleWebhook(payload: unknown): Promise<void>;               // từ `nhan(body)`
  }
  ```
- Produces (`channels/registry.mts`): `class ChannelRegistry { register(ch: Channel): void /* trùng id → throw */; get(id: string): Channel | undefined; require(id: string): Channel /* thiếu → throw Error("kênh " + id + " không gửi được") */; all(): Channel[]; startAll(): Promise<void> }`.
- Produces (`channels/sent-tracker.mts`): `class SentTracker { add(threadId: string, text: string): void; consumeIfOwn(threadId: string, text: string): boolean }` (từ `DaGui.them`/`laCuaMinh`; giữ cửa sổ 5 phút và băm sha1).

- [ ] **Step 1: Viết test** `test/chat-hub-channels.test.mts` (import từ `apps/chat-hub/dist/channels/...`): `register trùng id → throw`; `require("khong-co")` throw đúng thông điệp trên; `startAll` gọi `start` của các kênh có `start`, bỏ qua kênh không có; `SentTracker`: `add("t","xin chào "); consumeIfOwn("t","xin chào") === true` rồi lần hai `false` (đã tiêu thụ); văn bản khác → `false`. Chạy → FAIL.
- [ ] **Step 2: Cài `channel.mts`, `registry.mts`, `sent-tracker.mts`** theo Interfaces.
- [ ] **Step 3: Tách `kenh.mts`** thành 5 file kênh, mỗi class `implements Channel` (OA và Fanpage `implements WebhookChannel`); đổi tên `ZaloCaNhan`→`ZaloPersonal`, `ZaloOA`, `Fanpage`→`FacebookPage`, `Telegram`, `Web`→`WebChat`; `trangThai`→`status`, `gui`→`send`, `nhan`→`handleWebhook` (OA/Fanpage) hoặc giữ tên riêng cho Web (`receive`) và Telegram, `chuKyDung`→`verifySignature`, `quetQR`→`scanQr`, `ngat`→`stop`, `moLai`/`chay`→`start`. Hai hàm dùng chung `nhanVienTraLoi`, `guiThatBai` chuyển vào `channels/shared.mts` (`staffReplied`, `reportSendFailure`). Giữ nguyên chuỗi lỗi/hướng dẫn tiếng Việt (`LOI_OA`, `LOI_TOKEN_OA`).
- [ ] **Step 4: Sửa `server.mts`**: thay `ZALO`, `KENH`, `boNao.guiQua` bằng `ChannelRegistry` (đăng ký 3 Zalo cá nhân, OA, Fanpage, Telegram, Web); `for (const z of ZALO) z.moLai(); telegram.chay()` → `await registry.startAll()`; webhook gọi `registry.require("fb")`… Giữ nguyên thứ tự khởi động.
- [ ] **Step 5: Chạy** `npm test` — Expected: PASS (Task 1 vẫn xanh).
- [ ] **Step 6: Commit** — `git commit -m "refactor(kenh-chat): interface Channel, registry, mỗi kênh một file"`

---

### Task 4: ConfigStore

**Files:**
- Create: `apps/chat-hub/config.mts`, `test/chat-hub-config.test.mts`
- Modify: `apps/chat-hub/server.mts` (bỏ `CH`, `ghiCauHinh`, `layCauHinh`, `MAC_DINH`, các khối sinh bí mật)

**Interfaces:**
- Produces:
  ```ts
  export const DEFAULT_CONFIG: Record<string, unknown>;      // = MAC_DINH hiện tại, giữ nguyên khóa
  export class ConfigStore {
    constructor(file: string, env: NodeJS.ProcessEnv);        // nạp file + mặc định, áp REVIDAPI_KEY/MAT_KHAU/WEBHOOK_GOC, sinh matKhau/woocommerce.biMat/sheetBiMat/maChu nếu thiếu, rồi patch({})
    get(): Record<string, any>;                               // = layCauHinh
    patch(partial: Record<string, unknown>): void;            // = ghiCauHinh: ghi file tạm + rename, mode 0o600
  }
  export function publicConfig(cfg: Record<string, any>): Record<string, any>;   // = cauHinhCongKhai
  export function keepIfMasked<T>(incoming: T, current: T): T;                  // = giu
  ```

- [ ] **Step 1: Viết test**: tạo `ConfigStore` trên thư mục tạm → file có mode `0o600` (bỏ qua assert mode trên Windows), `matKhau` được sinh khi thiếu và ổn định ở lần nạp sau; `MAT_KHAU` env đè lên; `patch({ tenMien: "a.com" })` rồi tạo store mới đọc lại ra `a.com` và không để lại file `.tmp`; `publicConfig({ khoa: "abcdefgh", matKhau: "x", telegram: { token: "123456789" } })` → `matKhau` undefined, `khoa === "••••efgh"`, `telegram.token === "••••6789"`; `keepIfMasked("••••1234", "goc") === "goc"`, `keepIfMasked("moi","goc") === "moi"`. Chạy → FAIL.
- [ ] **Step 2: Cài `config.mts`** bằng cách chuyển nguyên các khối từ `server.mts` (`MAC_DINH` → `DEFAULT_CONFIG`, tải/ghi, `cauHinhCongKhai`, `che`, `giu`). Không đổi giá trị mặc định hay tên khóa.
- [ ] **Step 3: Sửa `server.mts`** dùng `const config = new ConfigStore(FILE_CH, process.env)`; thay `CH.` bằng `config.get().`; `layCauHinh`/`ghiCauHinh` truyền cho service bằng `() => config.get()` và `(p) => config.patch(p)` (tên tham số service giữ như đang có).
- [ ] **Step 4: Chạy** `npm test` — PASS. **Step 5: Commit** — `refactor(kenh-chat): ConfigStore`.

---

### Task 5: HTTP lõi — Router, RequestContext, auth

**Files:**
- Create: `apps/chat-hub/http/router.mts`, `http/context.mts`, `http/auth.mts`, `test/chat-hub-router.test.mts`

**Interfaces:**
- Produces (`http/context.mts`):
  ```ts
  export type Role = "owner" | "staff";
  export interface Session { vai: "chu" | "nv"; id?: string; ten?: string; boPhan?: string }   // hình dạng hiện tại của daDangNhap, giữ khóa
  export class RequestContext {
    readonly req: http.IncomingMessage; readonly res: http.ServerResponse; readonly url: URL; readonly path: string;
    session: Session | null; readonly viaTunnel: boolean; readonly realIp: string;
    json(status: number, body: unknown): void;               // = json()
    readBody(maxBytes?: number): Promise<Buffer>;            // = docThan, mặc định 5e6, vượt → reject Error("quá lớn")
  }
  ```
- Produces (`http/router.mts`):
  ```ts
  export type Access = "public" | "any-session" | "owner-only";
  export type Handler = (ctx: RequestContext) => Promise<unknown> | unknown;
  export class Router {
    add(method: string | "*", match: string | RegExp, access: Access, handler: Handler): this;   // string = khớp chính xác; thêm "…*" ở cuối = khớp tiền tố
    dispatch(ctx: RequestContext): Promise<boolean>;         // false nếu không route nào khớp
  }
  ```
  `Router.dispatch`: route `public` chạy thẳng; `any-session` thiếu phiên → `ctx.json(401, { loi: "Chưa đăng nhập." })`; `owner-only` với `session.vai === "nv"` → `ctx.json(403, { loi: "Tài khoản nhân viên chỉ dùng Hộp thư." })`. Route đăng ký theo thứ tự, khớp đầu tiên thắng.
- Produces (`http/auth.mts`): `class SessionStore { create(s: Session): string; resolve(req, staffLookup): Session | null /* = daDangNhap */; destroy(token: string): void }`, `class LoginThrottle { tooMany(ip: string): boolean; fail(ip: string): void }` (10 lần/15 phút), `realIp(req): string` (= `ipThat`, giữ nguyên comment về `x-forwarded-for` lấy phần cuối), `viaTunnel(req): boolean`.

- [ ] **Step 1: Viết test**: `Router` — khớp chính xác theo method; `"*"` khớp mọi method; tiền tố `"/api/erp/*"`; `RegExp`; thứ tự ưu tiên; `dispatch` trả `false` khi không khớp; `any-session` không phiên → 401; `owner-only` + nhân viên → 403; `public` không cần phiên. `LoginThrottle`: 10 lần `fail` thì `tooMany` true, ip khác thì false. `realIp`: socket `127.0.0.1` + `x-forwarded-for: "1.1.1.1, 2.2.2.2"` → `2.2.2.2`; socket ngoài 127.* → trả địa chỉ socket, bỏ qua header. Chạy → FAIL.
- [ ] **Step 2: Cài ba file** bằng cách chuyển `docThan`, `json`, `daDangNhap`, `PHIEN`, `SAI`, `ipThat`, `quaHam` từ `server.mts` (đổi tên). Không đổi regex cookie, thuật toán, hay ngưỡng.
- [ ] **Step 3: Chạy** `npm test` — PASS (server chưa dùng chúng nên Task 1 không đổi). **Step 4: Commit** — `refactor(kenh-chat): Router, RequestContext, session/throttle`.

---

### Task 6: Route module + bootstrap; `server.mts` còn khởi tạo

**Files:**
- Create: `apps/chat-hub/bootstrap.mts`, `apps/chat-hub/http/routes/{auth,status,settings,documents,inbox,staff,erp,channels,webhooks,web-widget,static}.mts`
- Modify: `apps/chat-hub/server.mts` (≤ ~80 dòng)

**Interfaces:**
- Consumes: `Router`, `RequestContext`, `ConfigStore`, `ChannelRegistry`, domain (Task 2–5).
- Produces:
  ```ts
  // bootstrap.mts
  export interface AppServices { config: ConfigStore; db: Database; inbox: Inbox; knowledgeBase: KnowledgeBase; replyEngine: ReplyEngine; erp: Erp; aiStaff: AiStaff; journal: Journal; channels: ChannelRegistry; sessions: SessionStore; throttle: LoginThrottle; tunnel: TunnelState; /* thêm khi cần, không bớt */ }
  export async function bootstrap(opts: { dataDir: string; appDir: string; port: number }): Promise<AppServices>;
  // mỗi routes/*.mts:
  export function registerRoutes(router: Router, svc: AppServices): void;
  ```

- [ ] **Step 1 (route theo miền, mỗi miền một lần chạy `npm test`):** chuyển từng nhóm route ra khỏi hàm handler trong `server.mts` vào module tương ứng, đăng ký bằng `router.add(...)` với `access` đúng: `auth.mts` (`/api/tu-noi`, `/api/dang-nhap` public; `/api/dang-xuat`); `webhooks.mts` (4 webhook, public); `web-widget.mts` (`/web/*`, public, CORS `*`); `static.mts` (`/`, `/quan-tri`, `/quan-tri.js`, `/bang*`, `/.well-known/kenh-chat`, tệp xác thực Zalo, `/bang-trang`); `status.mts`, `settings.mts` (`/api/cau-hinh`, `/api/the-mau`, `/api/kenh-dang`), `documents.mts` (`/api/tai-lieu*`, `/api/thu`), `inbox.mts` (`/api/hop-thu*`, `/api/hoc*`), `staff.mts` (`/api/nhan-vien`, `/api/khach-hang`, `/api/thong-ke`, `/api/nhat-ky`), `erp.mts` (`/api/erp/*`), `channels.mts` (`/api/zalo/qr`, `/api/zalo/ngat`). Route nhân viên được phép (`/api/trang-thai`, `/api/hop-thu*`, `/api/erp/(doi|ghi|dem|toi)`) đăng ký `any-session`; còn lại `owner-only`; logic "nhân viên chỉ thấy cuộc của mình" (`duocXem`) giữ trong handler. Giữ nguyên **thứ tự** kiểm tra gốc: CORS cho `NGUON_BANG` → `/.well-known` → webhook → `/web/*` → tệp Zalo → chặn tunnel → static → `/api/*`. Thêm CORS/chặn tunnel thành middleware chạy trước `router.dispatch` trong `server.mts`.
- [ ] **Step 2: `bootstrap.mts`** nhận phần khởi tạo hiện nằm đầu `server.mts` (mở DB, `KnowledgeBase`, `Inbox` + `setInterval prune`, `ReplyEngine`, `Erp`, nối `replyEngine.erp = erp`, `inbox.afterWrite = …` — **giữ nguyên thứ tự và các lần gán muộn**, kể cả bọc `erp.ghiNhieu` để đánh thức `aiStaff`; hẹn giờ quét Drive/Sheet 5 phút, vòng AI 15 giây, `kiemBanQuyen`, `scheduleOwnerReport`, `schedulePosts`, `OpsAdvisor` khi `TU_VAN_HANH=1`). Không tạo `setInterval` mới nào, và mọi `setInterval/setTimeout` cũ giữ `.unref()`.
- [ ] **Step 3: `server.mts`** chỉ còn: tính `GOC`/`DATA`/`CONG`/`HOST`, `await bootstrap(...)`, tạo `Router` + gọi các `registerRoutes`, `http.createServer` (tạo `RequestContext`, middleware, `router.dispatch`, 404 khi không khớp, bắt lỗi → `{ loi }` 500 như hiện tại), `export { server }`, `listen` khi không có `REVID_GOP`, xử lý `SIGINT/SIGTERM/exit` như cũ.
- [ ] **Step 4: Chạy** `npm test` sau từng nhóm route — Task 1 phải xanh liên tục; nếu một nhóm làm đỏ thì sửa nhóm đó trước khi sang nhóm kế. **Step 5: Commit** — `refactor(kenh-chat): route theo miền, bootstrap, server.mts mỏng`. (Có thể commit theo nhóm.)

---

### Task 7: Tunnel và tên miền

**Files:**
- Create: `apps/chat-hub/tunnel/cloudflared.mts`, `tunnel/custom-domain.mts`, `http/routes/domain.mts`, `test/chat-hub-domain.test.mts`
- Modify: `apps/chat-hub/bootstrap.mts`, `apps/chat-hub/server.mts`

**Interfaces:**
- Produces:
  ```ts
  export function normalizeDomain(input: unknown): string | null;   // = chuanTenMien: "" → "", hợp lệ → chữ thường, sai → null
  export interface TunnelState { origin: string; error?: string; proc?: ChildProcess }
  export function startQuickTunnel(opts: { state: TunnelState; config: ConfigStore; dataDir: string; appDir: string; port: number }): void;   // = moDuongHam
  export function stopQuickTunnel(state: TunnelState): void;                                                                                   // = tatDuongHam
  export class CustomDomainSetup { constructor(deps: { config: ConfigStore; state: TunnelState; appDir: string; port: number; dataDir: string }); readonly job: { running: boolean; domain: string; ok: boolean | null; message: string; log: string }; run(domain: string): Promise<void> /* = datTenMien */; readonly verificationCode: string /* = MA_TEN_MIEN */ }
  ```
  Đường dẫn `set-domain.sh` và `bin/cloudflared` tính từ `appDir` (không dùng `import.meta.dirname` trong thư mục con vì sẽ lệch tầng sau khi build).

- [ ] **Step 1: Test** `normalizeDomain`: `"https://Shop.Example.com/x"` → `"shop.example.com"`, `"   "` → `""`, `"not a domain"` → `null`, `"a".repeat(254) + ".com"` → `null`.
- [ ] **Step 2: Chuyển code** `moDuongHam`/`tatDuongHam`/`datTenMien`/`apDungTenMien`/`toiDuoc`/`chayLenh`/`ipMay`/`huongDanTay`/`scriptSheet` (script Google Sheet đi cùng `routes/erp.mts` thay vì tunnel) ra các file trên; route `/api/ten-mien` vào `routes/domain.mts`. Không sửa chuỗi hướng dẫn, thời gian chờ, hay lệnh gọi.
- [ ] **Step 3: Chạy** `npm test` — PASS. **Step 4: Commit** — `refactor(kenh-chat): tách tunnel và tên miền`.

---

### Task 8: Bộ cài, tài liệu, bảng đối chiếu, dọn

**Files:**
- Modify: `apps/chat-hub/install.sh`, `install-mac.sh`, `install-windows.ps1`, `apps/chat-hub/GUIDE.md`, `README.md` (nếu nhắc tên file cũ), `test/build.test.mts` nếu cần
- Create: `apps/chat-hub/GLOSSARY.md`, `test/chat-hub-install.test.mts`

- [ ] **Step 1: Viết test** `test/chat-hub-install.test.mts`: đọc 3 bộ cài dạng chuỗi và assert (a) không còn lệnh copy chỉ `*.mts` phẳng mà thiếu thư mục con — kiểm bằng việc mỗi script có nhắc `channels`, `domain`, `http`, `lib`, `tunnel` hoặc dùng cách copy đệ quy; (b) nhánh build sẵn (`dist`) copy đệ quy (`cp -R "$PKG/dist/."`, `Copy-Item ... -Recurse`) — giữ; (c) nhánh `.mjs` phẳng cũ (`cp -f "$PKG"/*.mjs`) cũng copy thư mục con. Chạy → FAIL.
- [ ] **Step 2: Sửa ba bộ cài** để copy đệ quy cả `channels domain http lib tunnel` (hoặc cả cây trừ `node_modules`, `dist`, `data`); giữ `set-domain.sh`, `tsconfig*.json`, `package*.json`, `*.html`, `*.ts`. Kiểm cú pháp: `bash -n apps/chat-hub/install.sh apps/chat-hub/install-mac.sh`; PowerShell: `[System.Management.Automation.Language.Parser]::ParseFile(...)` không lỗi. Điều kiện nhận biết `postgres.mts` ở gốc (`[ -f "$PKG/postgres.mts" ]`) vẫn đúng vì `postgres.mts` ở lại gốc.
- [ ] **Step 3: `GLOSSARY.md`**: bảng ba cột (khóa/cột/field tiếng Việt → nghĩa tiếng Anh → nơi dùng) cho tối thiểu: mọi cột bảng trong `migrations/001-hang-doi.sql`/`002-kenh-chat.sql` thuộc Kênh Chat (`tai_lieu, doan, cuoc, tin, nho_khach, hoc, erp, erp_dem, nhat_ky, ve, da_nhac`), mọi khóa cấp một của `DEFAULT_CONFIG`, và các field JSON lặp lại của `/api/hop-thu`. Cập nhật `GUIDE.md`/README nếu nhắc tên file cũ (`grep -rn "kenh.mts\|hop-thu.mts\|tra-loi.mts" --include=*.md .`).
- [ ] **Step 4: Dọn:** `grep -rn "\\.mjs\"" apps/chat-hub --include=*.mts` — không còn import tới đường dẫn cũ; `git status` không còn file `.mts` cũ ở gốc (trừ `server.mts`, `bootstrap.mts`, `config.mts`, `postgres.mts`).
- [ ] **Step 5: Chạy** `npm test` — PASS. **Step 6: Commit** — `docs(kenh-chat): bộ cài thư mục con, bảng đối chiếu khóa dữ liệu`.

---

## Self-review (đã chạy)

- **Bao phủ spec:** bố cục thư mục → Task 2–7; Strategy+Registry → Task 3; Router → Task 5–6; composition root → Task 6; ConfigStore → Task 4; tunnel → Task 7; quy ước tên + GLOSSARY → Task 2, 8; bước 0 lưới an toàn → Task 1; rủi ro cài đặt (spec bước 4) → Task 8 (đã xác định có tham chiếu phẳng trong 3 bộ cài).
- **Nhất quán kiểu:** `Channel.send/start/stop/status`, `ConfigStore.get/patch`, `Router.add/dispatch`, `TunnelState` được định nghĩa ở task trước, dùng đúng tên ở task sau.
- **Chưa kiểm chứng:** chưa chạy bất kỳ task nào; danh sách route ở Task 1 và tên hàm trong bảng Task 2 lấy từ đọc `server.mts` hiện tại — người làm kiểm lại bằng grep.
