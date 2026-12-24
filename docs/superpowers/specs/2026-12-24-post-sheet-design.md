# Soạn lịch đăng Facebook từ Google Sheet

Ngày 2026-12-24. Chủ đã duyệt cách 1 (script gửi từng khúc, không n8n). Mục "Đổi so với bản đã duyệt" cần chủ xác nhận khi đọc kế hoạch.

## Vì sao

Chủ đi xa vẫn muốn đăng bài và cho người khác thêm nội dung. Lịch đăng trong app vẫn dùng như cũ; Sheet là cửa soạn thứ hai. Video thường nặng hơn 35MB.

## Mục tiêu

- Người khác điền giờ, nội dung, link Drive, nơi đăng. Chỉ chủ duyệt được.
- Ảnh và video giữ riêng tư trên Drive, tối đa 1GB mỗi tệp, đứt mạng thì gửi tiếp.
- App đăng đúng giờ qua Lịch đăng hiện có và ghi kết quả về Sheet, trễ khoảng 5 phút.

## Không làm

Kênh ngoài Facebook, Reel và Story từ Sheet, tự xoá video cũ trên máy, đăng lại bài lỗi từ Sheet, n8n.

## Phản mục tiêu

- Một dòng sinh hai bài, hoặc một bài đăng hai lần.
- Bài lên Trang khi chủ chưa duyệt đúng nội dung đó.
- Người soạn đọc được khoá của app hoặc dùng được quyền Drive của chủ.
- Đăng bài thiếu ảnh hoặc video.

## Các cách đã so

| Cách | Được | Mất |
|---|---|---|
| **Script gửi từng khúc (chủ chọn)** | Tệp riêng tư, máy chỉ cần chạy app | Nhiều code hơn, phải bật Drive API trong script |
| App tải theo link công khai | Ít code | Lộ tệp, tệp lớn hay bị Google chặn |
| Google Drive trên máy tính | Không lo dung lượng | Drive ngừng đồng bộ thì bài kẹt, khó sửa từ xa |

## Đổi so với bản đã duyệt

1. **Script là dự án riêng, không gắn trong Sheet.** Google cho mọi người có quyền sửa Sheet xem và sửa script gắn trong Sheet đó. Họ sẽ lấy được khoá của app và quyền Drive của chủ. Script riêng tự tạo Sheet và thư mục Drive; chủ chỉ chia sẻ hai thứ đó.
2. **Sửa dòng sau khi duyệt thì phải duyệt lại.** Bản trước cho bài đổi theo ngay, nên người khác có thể đổi nội dung sau khi chủ đã duyệt.
3. **Tách hai cột.** `Trạng thái` do chủ chọn (`nhap`, `duyet`, `huy`). `Kết quả` do app ghi (`Đang tải 40%`, `Đã hẹn…`, `Đã đăng…`, `Lỗi: …`).

## Cách chạy

Mỗi 5 phút script chạy một lượt, có khoá để hai lượt không chồng nhau:

1. Gán ID cho dòng mới, kiểm dòng nào sửa sau khi duyệt.
2. Gửi danh sách dòng về app. App trả kết quả từng dòng và cho biết còn thiếu tệp nào, từ byte nào.
3. Đọc từng khúc 20MB từ Drive, gửi về app cho tới khi đủ tệp hoặc hết 4,5 phút.
4. Gửi danh sách lần nữa để app tạo bài khi đã đủ tệp, rồi ghi `Kết quả`.

App giữ bảng nối ID dòng → bài đăng. Chỉ khi dòng đổi trạng thái hoặc nội dung thì app mới sửa bài, nên việc chủ sửa trong app không bị Sheet ghi đè mỗi 5 phút.

## Bảng cột (tab `Bài đăng`)

| Cột | Ai sửa |
|---|---|
| ID | script (khoá) |
| Giờ đăng (`dd/mm/yyyy hh:mm`, giờ Việt Nam) | mọi người |
| Nội dung | mọi người |
| Ảnh/Video (mỗi link một dòng, tối đa 10) | mọi người |
| Nơi đăng (mỗi nơi một dòng) | mọi người |
| Trạng thái | chủ (khoá) |
| Kết quả | script (khoá) |
| Mã duyệt (ẩn) | script (khoá) |

Tab `Nơi đăng` liệt kê tên hợp lệ: `Trang cá nhân · …`, `Trang · …`, `Nhóm · …`.

## Ràng buộc

- Google: 50MB mỗi lần gửi, 6 phút mỗi lượt, 90 phút trigger mỗi ngày với tài khoản thường. Nên có trần tổng dung lượng video mỗi ngày: ở 40MB mỗi phút thì khoảng 2,5GB.
- Máy chạy app phải bật. App tắt thì dòng ghi "App chưa trả lời".
- Nhận PNG, JPG, WEBP, MP4, MOV. Ảnh HEIC của iPhone báo lỗi, nhắc đổi sang JPG.
- Quá giờ dưới 24 giờ thì đăng ngay khi đủ tệp. Quá hơn 24 giờ thì báo lỗi, tránh gõ nhầm năm mà bài lên ngay.
- Địa chỉ công khai lấy từ `BACKEND_URL`. Không có thì dùng địa chỉ tạm, đổi sau mỗi lần khởi động, và màn hình phải cảnh báo.

## Rủi ro còn mở

- Tốc độ gửi thật từ Drive: đo ở Task 0 của kế hoạch. Không đạt thì chuyển sang Google Drive trên máy tính.
- Facebook nhận video lớn qua trình duyệt: chỉ kiểm được bằng một bài thật, cần chủ cho phép (Task 8).
- Video lưu trên máy làm bản sao lưu nặng thêm.

## Kết quả đo (2026-12-24)

Gửi thử video 284MB từ Drive: 220MB trong 345 giây (khoảng 38MB mỗi phút), rồi Google cắt lượt ở 6 phút đúng như dự kiến. Hụt mốc 40MB mỗi phút của kế hoạch nhưng dùng được vì lượt sau gửi tiếp. Video 1GB mất khoảng 35 phút. Gửi nốt phần còn lại ở lượt sau, MD5 trên máy nhận khớp MD5 của Drive.

Đổi thêm khi làm: chủ chọn `duyet` thì script chốt nội dung ngay bằng trigger sửa ô, không đợi lượt 5 phút.
