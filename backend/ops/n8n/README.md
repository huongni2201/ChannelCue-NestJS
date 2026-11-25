# Google Sheet ↔ Lịch đăng bài (n8n)

Hai workflow n8n nối Google Sheet với backend chat-hub. Backend giữ dữ liệu gốc và tự đăng đúng giờ qua Buffer; n8n chỉ chuyển dữ liệu và chép file Drive sang Cloudflare R2.

> **Trạng thái:** hai file JSON là khung chưa chạy thử trên n8n thật (tác giả không có n8n/Google/R2 để thử). Import xong phải mở từng node để chọn credentials, spreadsheet, tab, rồi chạy thử theo "Kiểm tra từ đầu đến cuối" bên dưới. Tên tham số node có thể lệch giữa các bản n8n.

## 1. Cloudflare R2

1. Tạo bucket `channelcue-media`, gắn **tên miền riêng** `media.<tên miền của bạn>` (không dùng địa chỉ `r2.dev`).
2. Cloudflare → Security: **tắt Bot Fight Mode** và mọi WAF challenge cho tên miền media (Buffer tải file như một bot).
3. Tạo API token R2 (ghi vào bucket) cho n8n.
4. Mở thử `https://media.<tên miền>/<file>.mp4` bằng cửa sổ ẩn danh: phải tải thẳng, không đăng nhập, không chuyển hướng.

## 2. Backend

Cấu hình qua `POST /api/post-channels` (đăng nhập chủ; chưa có giao diện cho phần này):

```json
{ "loai": "buffer", "key": "<khoá API Buffer>" }
{ "sheetSync": { "webhook": "http://<n8n>/webhook/channelcue-sheet", "mediaBase": "https://media.<tên miền>/" } }
```

- Lệnh đầu lưu khoá và các kênh TikTok của Buffer (`bf:<id>`). Lệnh sau bật đẩy thay đổi sang n8n (30 giây một lần).
- `sheetSecret` (trong `data/cau-hinh.json`, sinh sẵn) là mã dùng chung với n8n.
- Lần đầu bật webhook, toàn bộ bài "Lịch đăng bài" được đẩy sang Sheet một lần.

## 3. n8n

Biến môi trường của n8n: `BACKEND_URL` (gốc của backend, không có `/` cuối; workflow tự thêm `/chat-hub/api/sheet-sync/posts`). Backend chỉ nghe `127.0.0.1:8788` và chặn Host lạ: n8n chạy thẳng trên cùng máy thì dùng `http://127.0.0.1:8788`; n8n ở máy khác hoặc trong Docker thì dùng địa chỉ tunnel (vd `https://<tunnel>`), vì chỉ đường `/chat-hub/…` được phép qua tunnel, `SHEET_SECRET` (= `sheetSecret`). Credentials: Google Sheets, Google Drive, S3 (endpoint `https://<account>.r2.cloudflarestorage.com`, region `auto`).

Cách nhanh: điền `BACKEND_URL` và `SHEET_SECRET` vào `.env` ở gốc repo (mẫu trong `.env.example`), rồi chạy từ gốc repo `docker compose --env-file .env -f backend/ops/n8n/docker-compose.yml up -d` (compose đã đặt sẵn các biến dưới đây). Tự cài n8n thì tự đặt:

- `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`: từ n8n 2.0 mặc định chặn `$env`, khi đó W2 luôn trả lỗi (backend gửi lại mãi) và W1 không gọi được backend.
- `N8N_DEFAULT_BINARY_DATA_MODE=filesystem`: video tải từ Drive không bị giữ trong RAM.

- **Workflow W2** `backend-to-sheet.json`: import, chọn spreadsheet, bật. Địa chỉ webhook production khớp `sheetSync.webhook`. Có kênh đăng loại nào thì **phải có tab tên đó**; thiếu tab thì W2 lỗi, backend giữ nguyên con trỏ và gửi lại cả lô mỗi 30 giây, Sheet ngừng cập nhật.
- **Workflow W1** `sheet-to-backend.json`: import một bản **cho mỗi tab**; mỗi bản sửa `PLATFORM` trong node "Tách file Drive" và chọn đúng spreadsheet và tab ở các node "Sheet thay đổi", "Đọc cả tab", "Ghi id", "Ghi lại dòng"; sửa `MEDIA_BASE` trong node "Gom theo dòng" cho khớp `mediaBase`. Node "Quét lại mỗi 15 phút" đọc lại cả tab để gửi lại dòng bị lỡ (backend tắt, Drive lỗi); dòng không đổi được bỏ qua nhờ `Mã đồng bộ`. "Ghi lại dòng" khớp theo cột `ID`, nên chèn/xoá dòng trong lúc tải video không ghi nhầm dòng. Backend không trả lời (sập, tunnel lỗi) thì dòng vẫn được ghi `Media R2` (khỏi up lại), `Kết quả` báo lỗi, `Mã đồng bộ` để trống, và lần quét sau gửi lại.

## 4. Google Sheet

Một spreadsheet, mỗi tab là một nền tảng, **tên tab = `tiktok`, `facebook`, `instagram`, `threads`, `telegram`, `wordpress`**. Hàng 1 là tiêu đề **tiếng Việt đúng như dưới đây** (file mẫu `channelcue-sheet-template.xlsx` có sẵn, upload lên Drive rồi mở bằng Google Sheets). Workflow đổi tên cột sang khoá nội bộ ở node "Gán id" (đọc Sheet) và ở các node Google Sheets (ghi Sheet); đổi tên cột thì phải sửa ở đó, backend không bị ảnh hưởng:

| Cột | Ghi chú |
|---|---|
| `ID` | để trống khi thêm dòng mới; n8n gán ngay (dạng `sheet-…`) trước khi tải video, backend dùng đúng id đó nên một dòng không bao giờ thành hai bài |
| `Kênh` | tên kênh đúng như trong Lịch đăng bài (vd tên TikTok trong Buffer); nhiều kênh cách dấu phẩy |
| `Giờ đăng` | `dd/mm/yyyy hh:mm`, giờ Việt Nam. **Đặt định dạng cả cột là "Văn bản thuần" (Plain text)** để Google không tự đổi thành ngày giờ theo múi/locale khác |
| `Nội dung` | nội dung cho nền tảng này |
| `Media` | dán link file Google Drive (nhiều link cách dấu phẩy). Media tính **riêng cho từng tab**: xoá ảnh ở tab Facebook không ảnh hưởng video ở tab TikTok |
| `Media R2` | n8n điền link R2 tương ứng. Muốn bỏ một media thì xoá **cả** link R2 ở đây **và** link Drive ở cột `Media`, nếu không n8n sẽ up lại file đó |
| `Trạng thái` | bạn đặt: `nhap` / `duyet` / `huy` (giá trị giữ tiếng Anh không dấu). Backend ghi: `cho`, `da-dang`, `loi` |
| `Kết quả` | link bài hoặc lỗi (backend ghi) |
| `Cập nhật lúc`, `Mã đồng bộ` | cột kỹ thuật, có thể ẩn; đừng sửa tay. `Mã đồng bộ` là dấu vân tay nội dung lần đồng bộ trước: dòng có nội dung khớp thì workflow bỏ qua (chống vòng lặp), sửa ô nào thì dòng được gửi lại |

Quy tắc: bài chỉ được đăng khi `Trạng thái = duyet` và đã tới giờ. Bài đã đăng ở nền tảng nào thì sửa nội dung/giờ/media ở tab đó không có tác dụng (chỉ `huy`). Đặt lại `duyet` sau khi lỗi để đăng lại các kênh chưa lên (kênh Buffer đã nhận bài thì không đăng lại; lỗi bên Buffer phải xử lý trong Buffer). Bài chờ Buffer quá 6 giờ sẽ được đánh dấu lỗi. Xoá bài ở backend thì W2 đặt dòng đó thành `huy` (`Kết quả` "Đã xoá ở backend") trên mọi tab; dòng này không thể tạo lại bài, muốn đăng lại thì thêm dòng mới (để trống `ID`).

## Kiểm tra từ đầu đến cuối

1. Thêm dòng ở tab `tiktok`: link Drive video, `Trạng thái = duyet`, giờ +5 phút → trong ≤ 2 phút dòng có `ID` và `Media R2`.
2. Tới giờ: `Trạng thái` thành `cho` rồi `da-dang`, `Kết quả` là link TikTok.
3. Sửa giờ bài ở backend → Sheet đổi trong ≤ 1 phút; log backend không có thêm ghi `sheet-sync` (không vòng lặp).
