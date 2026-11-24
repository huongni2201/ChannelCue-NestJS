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

Biến môi trường của n8n: `BACKEND_URL` (vd `http://192.168.1.10:8790`), `SHEET_SECRET` (= `sheetSecret`). Credentials: Google Sheets, Google Drive, S3 (endpoint `https://<account>.r2.cloudflarestorage.com`, region `auto`).

- **Workflow W2** `backend-to-sheet.json`: import, chọn spreadsheet, bật. Địa chỉ webhook production khớp `sheetSync.webhook`.
- **Workflow W1** `sheet-to-backend.json`: import một bản **cho mỗi tab**; mỗi bản sửa `PLATFORM` trong node "Tách file Drive" và chọn đúng tab ở trigger lẫn node "Ghi lại dòng"; sửa `MEDIA_BASE` trong node "Gom theo dòng" cho khớp `mediaBase`.

## 4. Google Sheet

Một spreadsheet, mỗi tab là một nền tảng, **tên tab = `tiktok`, `facebook`, `instagram`, `threads`, `telegram`, `wordpress`**. Hàng 1 là tiêu đề:

| Cột | Ghi chú |
|---|---|
| `id` | để trống khi thêm dòng mới; backend điền |
| `kenh` | tên kênh đúng như trong Lịch đăng bài (vd tên TikTok trong Buffer); nhiều kênh cách dấu phẩy |
| `luc` | `dd/mm/yyyy hh:mm`, giờ Việt Nam. **Đặt định dạng cả cột là "Văn bản thuần" (Plain text)** để Google không tự đổi thành ngày giờ theo múi/locale khác |
| `noiDung` | nội dung cho nền tảng này |
| `media` | dán link file Google Drive (nhiều link cách dấu phẩy). Media tính **riêng cho từng tab**: xoá ảnh ở tab Facebook không ảnh hưởng video ở tab TikTok |
| `mediaR2` | n8n điền link R2 tương ứng; có thể xoá link để bỏ media |
| `trangThai` | bạn đặt: `nhap` / `duyet` / `huy`. Backend ghi: `cho`, `da-dang`, `loi` |
| `ketQua` | link bài hoặc lỗi (backend ghi) |
| `updatedAt`, `syncHash` | cột kỹ thuật, có thể ẩn; đừng sửa tay. `syncHash` là dấu vân tay nội dung lần đồng bộ trước: dòng có nội dung khớp thì workflow bỏ qua (chống vòng lặp), sửa ô nào thì dòng được gửi lại |

Quy tắc: **dòng mới: đợi ô `id` có giá trị rồi mới sửa tiếp** (đang tải video lớn mà sửa thì có thể sinh hai bài). Bài chỉ được đăng khi `trangThai = duyet` và đã tới giờ. Bài đã đăng ở nền tảng nào thì sửa nội dung/giờ/media ở tab đó không có tác dụng (chỉ `huy`). Đặt lại `duyet` sau khi lỗi để đăng lại các kênh chưa lên (kênh Buffer đã nhận bài thì không đăng lại; lỗi bên Buffer phải xử lý trong Buffer). Bài chờ Buffer quá 6 giờ sẽ được đánh dấu lỗi.

## Kiểm tra từ đầu đến cuối

1. Thêm dòng ở tab `tiktok`: link Drive video, `trangThai = duyet`, giờ +5 phút → trong ≤ 2 phút dòng có `id` và `mediaR2`.
2. Tới giờ: `trangThai` thành `cho` rồi `da-dang`, `ketQua` là link TikTok.
3. Sửa giờ bài ở backend → Sheet đổi trong ≤ 1 phút; log backend không có thêm ghi `sheet-sync` (không vòng lặp).
