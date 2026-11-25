# Đăng TikTok qua Buffer + Lịch đăng bài đồng bộ 2 chiều với Google Sheet (n8n)

## Vì sao

Đăng TikTok bằng Chrome tự động (Playwright, `apps/chat-hub/lib/browser.mts`) bị TikTok nhận ra là tự động và bóp view.
Buffer đăng qua Content Posting API chính thức của TikTok nên không bị coi là bot.
Đồng thời chủ muốn soạn lịch trên Google Sheet, ảnh/video để trên Google Drive, và Sheet với backend luôn khớp nhau.

## Mục tiêu

- TikTok đăng qua Buffer API, không qua trình duyệt.
- Google Sheet là một cửa soạn bài: mỗi tab là một nền tảng (TikTok, Facebook, Telegram, …).
- Ảnh/video lấy từ link Google Drive dán trong ô, chuyển sang Cloudflare R2 để có link ổn định.
- Đồng bộ 2 chiều mọi trường giữa "Lịch đăng bài" (backend) và Sheet; sửa sau thắng.
- n8n (tự host) lo phần Google (Sheets, Drive) và R2. Backend lo hẹn giờ và gọi Buffer.

## Không làm (lần này)

- Chuyển Facebook/Threads/Telegram/WordPress sang Buffer (để sau, kênh `bf` đã sẵn cho việc đó).
- Nhạc trend TikTok (API không cho).
- Thống kê view/like từ Buffer.
- Xoá dòng Sheet → xoá bài. Thay bằng trạng thái `huy`.

## Phản mục tiêu (làm vậy là hỏng dù chạy được)

- Đăng trùng một bài hai lần (do sync dội lại, do sửa nội dung bài đã đăng).
- Vòng lặp sync: backend ghi Sheet → n8n thấy dòng đổi → đẩy về backend → ghi Sheet …
- Đăng bài chưa được duyệt.
- Lộ khoá Buffer / R2 / Google ra Sheet hay log.

## Ràng buộc đã biết

- Buffer API mới: GraphQL, `POST https://api.buffer.com`, `Authorization: Bearer <key>`. Video = phần tử `video` trong mảng `assets`.
- Buffer không có endpoint upload: tự host file, đưa URL công khai vào `assets`; **Buffer tự tải file lúc đăng** (bài hẹn giờ có thể vài giờ/ngày sau).
  Tài liệu Buffer (guides/hosting-media) nêu đích danh Cloudflare R2: bật public cho bucket hoặc gắn tên miền riêng.
  Yêu cầu URL: HTTPS, trỏ thẳng file (không redirect/trang xem trước), không cần đăng nhập, không hết hạn (cấm presigned), sống tới lúc bài đăng.
  Link chia sẻ Google Drive bị ghi rõ là không chạy. Cloudflare bot protection có thể chặn Buffer → tắt Bot Fight Mode/WAF challenge cho tên miền media.
  Việc xác minh tên miền với TikTok (PULL_FROM_URL) không thấy trong tài liệu Buffer; vì Buffer tải file trước nên nhiều khả năng không cần → Bước 0 xác nhận.
  Backend gọi Buffer đăng ngay khi tới giờ nên file chỉ cần sống tới lúc đó; giữ file R2 ít nhất vài ngày sau khi đăng.
- Link Drive hết hạn / cần đăng nhập → không đưa thẳng cho Buffer. R2 + tên miền con của chủ (`media.<tên miền>`) cho link công khai ổn định, không tính phí tải ra.
- Bài hiện lưu trong `taiLieu` thư mục "Lịch đăng bài" (`OPS_DB = revidapi-vanhanh`), `noiDung` là JSON `{ luc, noiDung, banRieng, kenh[], anh, tt, ketQua, … }`.
  `post-scheduler.mts` mỗi nhịp đăng bài `tt === "duyet"` đã tới giờ, bỏ qua kênh đã có `ketQua[ma].id` (chống đăng trùng sẵn có).
- Đã có webhook `webhook/google-sheet` với `sheetSecret` (so sánh timingSafeEqual) — tái dùng kiểu xác thực này.

## Các cách đã cân nhắc

| Cách | Mô tả | Được | Mất |
|---|---|---|---|
| A | n8n làm hết: đọc Sheet, gọi Buffer, ghi kết quả | backend ít sửa | logic rải trong n8n, không test được, 2 nơi giữ trạng thái, n8n sập là không đăng |
| **B (chọn)** | backend giữ dữ liệu gốc + gọi Buffer; n8n chỉ đồng bộ Sheet/Drive/R2 | một nguồn sự thật, test được, khớp `post-channels` | phải viết API sync + webhook ra |
| C | bỏ n8n, backend tự gọi Sheets/Drive | không thêm hệ thống | tự viết OAuth Google, theo dõi Sheet, nhiều code |

Chủ chọn B, có n8n, media lên R2.

## Thiết kế

### 1. Kênh Buffer trong backend (`apps/chat-hub/domain/post-channels.mts`)

- Thêm `listedKind("buffer", { prefix: "bf", connectAs: ["buffer"], … })`.
- Cấu hình: `dangBai.bufferKey` (khoá API, che khi trả về UI như các secret khác) và `dangBai.buffer = [{ id, ten, service }]` (id = channel id bên Buffer, service = "tiktok", …).
- Nối kênh: nhập khoá → query danh sách channel của Buffer → lưu các channel (lọc `service`). Lỗi trả chuỗi tiếng Việt như các kênh khác.
- `publish(t, b)`: mutation tạo post, `channelId = t.id`, text = nội dung, `assets` = video/ảnh từ `b.media` (URL R2), đăng ngay (lịch do backend giữ). Trả `{ id }` hoặc `{ loi }`.
- TikTok đăng bất đồng bộ: `ketQua[ma] = { id: <buffer post id>, tt: "cho" }`. Nhịp scheduler sau hỏi Buffer trạng thái post `cho`, cập nhật thành link TikTok hoặc `loi`.
- Mở rộng `PostBody` thêm `media?: string[]` (giữ `anh` cho bài cũ: `media ?? (anh ? [anh] : [])`).
- *Quyết định của tôi:* bỏ `tiktok` khỏi danh sách loại được **nối mới** ở `BROWSER_KINDS`/connect (kênh cũ vẫn chạy để không gãy), UI ghi "TikTok: nối qua Buffer".

### 2. Bản đồ Sheet ↔ bài

- Một spreadsheet, mỗi tab một nền tảng; tên tab = `loai` của kênh (`tiktok`, `facebook`, `telegram`, `threads`, `wordpress`, `instagram`).
- **Một dòng = (một bài, một nền tảng).** Bài trên dashboard chọn kênh FB + TikTok → hiện ở 2 tab.
- Cột (hàng 1 là tiêu đề, n8n đọc theo tên cột):

| Cột | Ý nghĩa | Ai ghi |
|---|---|---|
| `id` | id bài trong backend | backend (qua n8n); dòng mới để trống |
| `kenh` | tên kênh trong nền tảng đó (vd tên TikTok trên Buffer); nhiều kênh cách dấu phẩy | cả hai |
| `luc` | `dd/mm/yyyy hh:mm`, giờ Việt Nam | cả hai |
| `noiDung` | nội dung cho nền tảng này | cả hai |
| `media` | link file Google Drive, nhiều link cách dấu phẩy | chủ |
| `mediaR2` | link R2 tương ứng (ẩn được) | n8n |
| `trangThai` | `nhap` / `duyet` / `huy` / `da-dang` / `loi` / `cho` | cả hai; `da-dang`/`loi`/`cho` chỉ backend |
| `ketQua` | link bài hoặc lỗi | backend |
| `updatedAt` | ISO thời điểm sửa | n8n / backend |

- Ánh xạ sang JSON bài: `noiDung` của tab → `banRieng[ma]` cho từng kênh của nền tảng đó; nếu bài chỉ có một nền tảng thì ghi vào `noiDung` gốc. `kenh` (tên) → mã `ma` qua `postChannels.list()` lọc theo `loai`. Tên không khớp → dòng báo `loi: kênh không tồn tại`, không lưu.
- *Quyết định của tôi:* `trangThai` ở Sheet là theo nền tảng (suy từ `ketQua` của các kênh nền tảng đó); `duyet`/`huy` ghi từ Sheet áp cho cả bài (`tt`).

### 3. API đồng bộ trong backend (chat-hub)

- `POST /api/sheet-sync/posts` (open + secret header `x-sheet-secret`, so timingSafeEqual với `sheetSecret`):
  body `{ platform, row: { id?, kenh, luc, noiDung, mediaR2[], trangThai, updatedAt } }`.
  - Không `id` → tạo bài mới (`thuMuc = "Lịch đăng bài"`), trả `{ id, updatedAt }`.
  - Có `id` → nếu `row.updatedAt <= sua` của bài thì bỏ qua (bản backend mới hơn thắng), trả bản backend để n8n ghi đè dòng.
  - Bài đã có kênh `da-dang` của nền tảng này → bỏ qua sửa `noiDung`/`media`/`luc` cho nền tảng đó (chống đăng lại), chỉ nhận `huy`.
  - Kiểm tra đầu vào: `luc` hợp lệ, `noiDung` ≤ giới hạn nền tảng, `mediaR2` phải thuộc tên miền R2 đã cấu hình.
- **Webhook ra:** mỗi 30 giây đọc `erp.changesSince(seq)` (đường ghi duy nhất là `erp.writeMany`, mỗi bản ghi có `seq` và `nguon`), lọc bài "Lịch đăng bài", POST tới `dangBai.sheetSync.webhook` danh sách `{ platform, row }`, header secret. Chỉ lưu `seq` mới khi n8n trả 2xx → n8n sập thì nhịp sau gửi lại.
- **Chống vòng lặp:** ghi từ sheet-sync dùng `writeMany(..., "sheet-sync")`, `sua = row.updatedAt`. Nhịp gửi ra vẫn gửi bài vừa ghi từ Sheet (để các tab khác của bài cập nhật). Phía n8n: cột ẩn `syncHash` = hash nội dung (kenh, luc chuẩn hoá, noiDung, mediaR2, trangThai) do cả W1 lẫn W2 ghi; W1 bỏ dòng có hash khớp và không còn file Drive mới.
- **Id dòng mới do n8n gán** (`sheet-<chữ thường/số>`, ghi vào ô `id` ngay trước khi tải video); backend tạo bài với đúng id đó nếu chưa có, nên gửi lại/gửi song song không sinh bài thứ hai.
- **Media theo nền tảng** (`mediaRieng[ma]`, như `banRieng`); `media` chỉ là mặc định cho bài soạn ở dashboard.

### 4. n8n (2 workflow, xuất JSON vào `ops/n8n/`)

**W1 — Sheet → backend** (mỗi tab một trigger, hoặc một trigger + vòng tab):
1. Google Sheets Trigger (`rowAdded`, `rowUpdated`), chu kỳ 1 phút.
2. Bỏ dòng mà `updatedAt` vừa được chính W2 ghi (so cột `updatedAt` với giá trị cũ; W2 ghi kèm cờ).
3. Với mỗi link Drive trong `media` chưa có bản R2: Google Drive Download → S3 node (endpoint R2) upload key = `drive/<fileId>.<ext>` → URL `https://media.<tên miền>/drive/<fileId>.<ext>`.
4. Đặt `updatedAt = now`, HTTP Request `POST /api/sheet-sync/posts`.
5. Ghi lại vào dòng: `id`, `mediaR2`, `updatedAt` (và bản backend nếu backend thắng).

**W2 — backend → Sheet**:
1. Webhook node (kiểm header secret).
2. Tìm dòng theo `id` trong tab `platform` → update; không thấy → append.
3. Ghi `updatedAt` từ backend.

Thông tin đăng nhập Google, R2 chỉ nằm trong n8n credentials. Khoá Buffer chỉ nằm trong backend.

### 5. Cloudflare R2

- Bucket `channelcue-media`, gắn tên miền con `media.<tên miền>` (public read).
- Chỉ n8n có khoá ghi. Không xoá file tự động (lần này).

## Bước 0 — bản thử (trước khi code thật)

1. Up một video mp4 lên R2 qua tên miền con.
2. Gọi Buffer GraphQL tạo post TikTok với URL đó, đăng ngay.
3. Kiểm: post lên TikTok; Buffer trả trạng thái gì, mất bao lâu; lỗi nếu tên miền chưa xác minh.
4. Kiểm n8n Google Sheets Trigger `rowUpdated` thấy sửa ô trong bao lâu.

Nếu Buffer đòi tên miền đã xác minh và không làm được → dừng, bàn lại (phương án: Buffer upload API nếu có, hoặc dịch vụ khác).

## Để người làm tự quyết

- Tên chính xác mutation/field GraphQL của Buffer (đọc API reference lúc làm).
- Chỗ móc webhook ra: một điểm chung trên đường ghi `taiLieu` thư mục "Lịch đăng bài", không rải nhiều nơi.
- Giao diện nối kênh Buffer trên dashboard: theo mẫu thẻ kênh Telegram/WordPress hiện có.
- Test: kênh `bf` (giả lập HTTP như `test/chat-hub-post-channels.test.mts`), sheet-sync (sửa sau thắng, chống đăng lại, secret sai), ánh xạ tab/kênh.

## Rủi ro còn mở

- Xác minh tên miền TikTok qua Buffer (Bước 0).
- `updatedAt` phía Sheet là lúc n8n *thấy* sửa (trễ ≤ 1 phút), không phải lúc gõ. Hai bên sửa cùng một bài trong cùng phút có thể mất một bản sửa.
- Giới hạn gọi Google Sheets API khi sheet lớn (vài nghìn dòng) — chưa đo.
