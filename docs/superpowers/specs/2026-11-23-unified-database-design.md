# Thiết kế: dùng chung một PostgreSQL, hàng đợi bền, NestJS + TypeScript

Ngày: 2026-11-23. Trạng thái: **chờ duyệt**.

## Mục đích

ChannelCue gồm Social (root), Kênh Chat và Dựng video. Chủ dự án muốn một code base cùng stack:
PostgreSQL, NestJS, TypeScript. Mọi thứ cần lưu nằm trong **một** database. Hàng đợi nằm trong
database, không nằm trong RAM. Mục tiêu sau cùng: fork được project này thành sản phẩm giống
ChannelCue trước đó, nên code phải gọn và dễ kiểm tra.

## Hiện trạng (đã đọc code)

- Đã chung một PostgreSQL (`DATABASE_URL`), nhưng Social ghi bảng `cc_*` (schema public), Kênh Chat
  ghi schema `kenh_chat`. Hai pool, hai bộ migration (`src/postgres.ts`, `apps/kenh-chat/postgres.mts`).
- Social: cả trạng thái là một object nạp vào RAM, lưu vào `cc_state` theo (section, slot) bằng JSONB.
  `saveDb()` ghi lại sau 120 ms. Nhiều module đọc/ghi trực tiếp `getDb().jobs`, `.posts`, `.accounts`...
- Hàng đợi: `src/tasks.ts` (enqueue, trạng thái queued/running/blocked/done/failed/dead/cancelled,
  ưu tiên, khóa theo tài khoản `lockAccount`) giữ trong RAM. `jobs.ts` dùng `Set` các job đang chạy.
  `publisher.ts` có cờ `busy`. Tắt app giữa chừng thì mất trạng thái "đang chạy".
- Kênh Chat còn ghi file: cấu hình (`cau-hinh.json`), phiên đăng nhập Zalo, hạn mức trả lời, nhật ký,
  danh sách đã nhắc. Dựng video lưu lịch và kho dữ liệu bằng file, chạy server riêng.
- NestJS chỉ có 1 controller bắt mọi route rồi đẩy sang router tự viết `src/app.ts` (~1000 dòng).
- TypeScript: `noCheck: true`, chỉ 3 file được kiểm `strict`.

## Mục tiêu

1. Một pool, một bộ migration SQL có version, một schema cho toàn bộ dữ liệu.
2. Hàng đợi và khóa tài khoản nằm trong DB, sống sót khi khởi động lại.
3. Kênh Chat và Dựng video là module NestJS dùng chung `DatabaseModule`.
4. Không còn file JSON làm nơi lưu trạng thái (media và hồ sơ Chrome vẫn là file).
5. Bật `strict` dần, mỗi đợt kèm test.

## Không làm (non-goals)

- Không đổi giao diện, không đổi URL API (giữ nguyên các API cũ).
- Không đổi sang framework frontend.
- Không đổi nhà cung cấp Zalo/Facebook, không viết lại logic nghiệp vụ.
- Không gỡ tính năng tự cập nhật từ upstream và không đổi thương hiệu trong dự án này
  (việc đó thuộc bước fork, làm riêng).

## Điều làm hỏng kết quả dù nó "chạy" (anti-goals)

- Mất dữ liệu cũ khi chuyển sang bảng thật.
- Bài hẹn giờ đăng hai lần hoặc không đăng sau khi khởi động lại.
- Hai tiến trình cùng lấy một việc.

## Ràng buộc

- Node.js 26 (đã ghim trong `engines`), PostgreSQL 18 (compose), NestJS 12.
- Tiến trình Social đang giữ advisory lock `(13478, 8788)` để chỉ có một backend trên một database;
  giữ nguyên cho tới khi hàng đợi bền xong.
- Tên file và biến tiếng Việt giữ nguyên.

## Các cách đã cân nhắc

- **A. Làm một lượt:** đổi toàn bộ trong một đợt. Ra đích nhanh, nhưng khoảng 20 nghìn dòng đổi cùng lúc,
  khó kiểm tra, dễ mất dữ liệu.
- **B. Gộp tối thiểu:** chung pool + migration, file chuyển vào bảng key-value, giữ cục JSON. Rủi ro thấp,
  nhưng vẫn còn trạng thái trong RAM, hàng đợi chưa bền.
- **C. Làm theo đợt, đích cuối như A.** Chủ dự án đã chọn C. Mỗi đợt chạy được riêng.

## Thiết kế đã chọn (C)

### Đợt 1. Nền DB chung và hàng đợi bền

- `DatabaseModule` (NestJS, global): một `pg.Pool` duy nhất, đọc `DATABASE_URL`. Cung cấp
  `query`, `tx(fn)`. `src/postgres.ts` và `apps/kenh-chat/postgres.mts` dùng chung pool này.
- Migration: thư mục `migrations/NNN-ten.sql`, bảng `schema_migrations(version, applied_at)`, chạy
  trong transaction khi khởi động, có advisory lock để hai tiến trình không chạy cùng lúc.
- Bảng `cc_tasks`: `id, kind, payload jsonb, priority, status, account_id, run_at, attempts, max_attempts,
  locked_by, locked_until, last_error, created_by, created_at, updated_at`. Chỉ mục theo
  `(status, run_at, priority)`.
- Lấy việc bằng `SELECT ... FOR UPDATE SKIP LOCKED`. Khóa có hạn (`locked_until`); việc kẹt khi tắt
  đột ngột được trả về `queued` lúc khởi động và khi hết hạn khóa.
- Khóa tài khoản (`lockAccount`/`withAccountLock`) chuyển sang DB: bảng `cc_account_locks`
  hoặc advisory lock theo tài khoản (builder chọn, mục "Để người làm quyết").
- `src/tasks.ts` giữ nguyên chữ ký hàm công khai (`enqueue`, `getTask`, `listTasks`, `stats`,
  `registerTicker`...) nhưng đọc/ghi `cc_tasks`. Các hàm này chuyển từ đồng bộ sang async, nên vài nơi
  gọi phải thêm `await` (`src/app.ts` các route `/api/tasks*`, `src/jobs.ts`, `src/boot.ts`).
  Phát hiện bài/job tới hạn vẫn đọc từ cục JSON cho tới đợt 3; đợt 1 chỉ xếp việc vào `cc_tasks`.
- Lịch đăng bài (`publisher`) và job định kỳ (`jobs`): nơi quyết "tới hạn" chuyển sang truy vấn DB;
  `Set`/cờ `busy` trong RAM bị bỏ.
- Test: lấy việc song song từ hai tiến trình không trùng; khởi động lại giữa chừng thì việc không mất
  và không chạy hai lần.

Lý do chọn tự viết bảng thay vì `pg-boss`: `tasks.ts` đã có mô hình riêng (ưu tiên, trạng thái
`blocked`/`dead`, khóa theo tài khoản) mà `pg-boss` không có sẵn, nên phải bọc lại và vẫn tự giữ
khóa tài khoản. Đây là lựa chọn của tôi, chưa được chủ dự án xác nhận riêng.

### Đợt 2. Kênh Chat vào NestJS và vào DB

- `KenhChatModule` thay `apps/kenh-chat/server.mts` chạy riêng; gắn vào cùng tiến trình Nest.
- Schema `kenh_chat` giữ bảng hiện có, nhưng đi qua migration chung (một bảng `schema_migrations`).
- File cấu hình, phiên Zalo, hạn mức, nhật ký, danh sách đã nhắc chuyển thành bảng. Có bước nhập từ
  file cũ một lần, chạy lại không nhân đôi.
- Giữ nguyên URL `/kenh-chat/...` và `/webhook/...`.

### Đợt 3. Bảng thật cho dữ liệu Social

- Tách `cc_state` thành bảng: `cc_accounts`, `cc_jobs`, `cc_posts`, `cc_campaigns`, `cc_inbox`,
  `cc_logs`, `cc_settings`... (danh sách cuối chốt khi đọc từng section).
- Script di chuyển đọc `cc_state`, ghi bảng mới trong một transaction, đối chiếu số dòng; giữ `cc_state`
  làm bản sao lưu cho tới khi chủ dự án xác nhận.
- Lớp `store.ts` (`getDb`/`saveDb`) đổi thành repository theo từng bảng; chuyển từng module, mỗi module
  một commit kèm test.

### Đợt 4. Dựng video và `strict`

- Lịch và kho dữ liệu của Dựng video vào DB; tệp video vẫn là file.
- Thay router tự viết `src/app.ts` bằng controller NestJS theo nhóm route.
- Bật `strict` cho từng thư mục theo thứ tự `src/` rồi `apps/`.

## Kiểm tra thành công

- Sau mỗi đợt: `npm run build`, `npm test`, và `/api/health` trả OK.
- Đợt 1: test hai tiến trình không lấy trùng việc, và test khởi động lại không mất việc.
- Đợt 2 và 3: số dòng sau khi chuyển bằng số dòng trước; chạy lại script không nhân đôi.

## Để người làm quyết

- Khóa tài khoản dùng bảng hay advisory lock.
- Danh sách bảng cuối cùng của đợt 3 và tên cột (đọc từng section trong `cc_state`).
- Tên file migration và cách đặt số version.

## Rủi ro chưa kiểm tra

- Chưa có dữ liệu thật để thử bước di chuyển ở đợt 3.
- Chưa đọc kỹ `dung-video` (đợt 4) và logic webhook của Kênh Chat (đợt 2).
- Chưa chạy `npm install`, build hay test của bản đã pull.

## Ghi chú thực hiện đợt 1 (2026-11-23)

- `enqueueTask(fn)` trong `src/publisher.ts` vẫn là hàng đợi RAM, dùng làm khóa "một việc trình duyệt tại một lúc".
  Closure của chiến dịch, engage, marketing và agent không lưu xuống DB được. Chúng được xử lý khi trạng thái của
  chúng chuyển sang bảng (đợt 3). Ý định đăng bài (`post.publish`) và job định kỳ (`job.run`) đã nằm trong `cc_tasks`.
- Cờ "job đang chạy" là `job.status` (lưu trong DB); khi khởi động, job kẹt ở `running` được đưa về `idle`.
- Việc còn dang dở trong cục JSON cũ (`db.tasks.items`) không được chuyển sang `cc_tasks`.
- Khóa tài khoản và việc `running` hết hạn sau 15 phút, chưa có heartbeat.
- Drain chạy tuần tự, nên một bài đăng dài (nhiều nhóm, có nghỉ 20-45 giây giữa các nơi) chặn các việc khác trong hàng đợi.

## Ghi chú thực hiện đợt 2 (2026-11-24)

- Quyết định của chủ dự án: bí mật (cấu hình có mật khẩu/token/khóa API, phiên Zalo, phiên quản trị) giữ ở file
  chmod 0600 trong `KENH_DATA`; đường nhập dữ liệu cũ bị xóa hẳn; tự cập nhật từ upstream bị gỡ.
- Migration `002-kenh-chat.sql` chuyển bảng từ schema `kenh_chat` sang schema hiện hành (giữ nguyên hàng) và thêm
  `nhat_ky`, `ve`, `da_nhac`. `apps/kenh-chat` vẫn tự mở pool riêng (build riêng, có `pg` riêng) nhưng cùng database
  và cùng schema; chưa dùng chung object pool với `src/db.ts`.
- `nhat-ky.jsonl`, `ve-chu.json`, `da-nhac.json` cũ không được nhập; máy cũ mất lịch sử nhật ký, vé chưa đóng và
  danh sách việc đã nhắc (nhắc hạn có thể gửi lại một lần).
- Giữ nguyên khóa dữ liệu `revidapi-*` (bảng `erp`) và địa chỉ dịch vụ AI `coSo`; kịch bản cài đặt `*.sh`/`*.ps1` chưa dọn.
