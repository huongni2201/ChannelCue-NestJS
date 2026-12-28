# Tải video tìm được và giao Antigravity dựng lại

Ngày: 2026-12-28. Người dùng đã duyệt cách 1 trong chat và thêm yêu cầu về âm thanh, dịch.

## Mục đích

Từ một video tham khảo ở tab Nghiên cứu, bấm một nút để có video mới: cắt lại, lời đọc và phụ đề tiếng Việt.

## Cách làm đã xét

1. **Dựng lại từ chính video tải về** (đã chọn). Nhanh; chỉ dùng cho video người dùng có quyền.
2. Chỉ học mẫu rồi tạo hình mới. An toàn hơn khi đăng, nhưng thêm bước tạo hình.

Không dùng YouTube Data API (dùng chung với tải video có thể bị khoá khoá API) và không quét bằng tài khoản người dùng.

## Hành vi

- Nghiên cứu có thêm khung "3 ngày qua".
- Mỗi video có nút **Tải và dựng lại**. Form: sản phẩm, lời bán, CTA (đều không bắt buộc) và ô "Tôi có quyền dùng video này" (bắt buộc, máy chủ cũng kiểm).
- yt-dlp đọc thông tin thật trước: dài 3–180 giây, không phải phát trực tiếp, đăng trong khung ngày đang chọn. Không đạt thì báo lỗi, không tải. Tối đa 200 MB mỗi luồng. Không dùng bộ tải chung (generic) để link không dẫn được vào mạng nội bộ.
- Gemini web (tài khoản đã thêm trong app) xem và nghe video, chỉ trả JSON: tiêu đề mở đầu và các đoạn `{start, end, narration}`. Lời gốc không phải tiếng Việt thì dịch, tiếng Việt thì giữ ý, không có lời thì viết từ hình và dữ liệu người dùng nhập.
- App kiểm JSON rồi tự dựng: ffmpeg cắt từng đoạn (bỏ toàn bộ tiếng gốc, đệm nền mờ cho đủ tỉ lệ), VieNeu đọc lời trên máy, `render-storyboard` thêm phụ đề, chuyển cảnh, tiếng lướt. Bản dựng phải qua `assertPublishable`.
- Không xoá watermark hay tên tác giả.
- Bản gốc giữ ở `products/<mã việc>/`. Kết quả vào Thư viện video, không tự đăng. Lỗi hoặc dừng thì xoá thư mục tải.
- Thư viện video có nút Dừng cho việc đang chờ hoặc đang chạy.

## Vì sao không để Antigravity dựng video tải về

Đổi cùng ngày, người dùng chọn. Bản đầu cho Antigravity quyền chạy lệnh trong lúc đọc video lạ: chữ hoặc lời trong video có thể ra lệnh cho nó, và luật cấm đọc không chặn được lệnh.

Cách đã xét: (1) tắt tính năng; (2) AI chỉ viết lời, app tự dựng (đã chọn); (3) giữ nguyên, chỉ dán link từ kênh tin được. Không dùng `agy` để xem video vì muốn đọc tệp phải mở quyền đọc và nó vẫn tìm mạng được.

## Giới hạn

- AI bị video lừa thì cùng lắm viết lời sai; xem lại video trước khi đăng.
- Video được tải lên Gemini bằng tài khoản của người dùng. Nên dùng tài khoản không bật tiện ích Gmail, Drive.
- Không che phụ đề cũ trong video, không làm nhạc nền; hiệu ứng theo bộ dựng của app.
- Việc tải video lên Gemini web chưa được thử với tài khoản thật.
- yt-dlp cài ở `~/.channelcue/bin`, trong `PATH`, hoặc trỏ bằng `YTDLP_PATH`. Không đóng gói kèm app.
- Kuaishou không có bộ tải nên không có nút. Nền tảng đổi thì phải cập nhật yt-dlp.

## Các bước

1. `infrastructure/kill-tree.ts`: chuyển `killTree` ra chỗ dùng chung.
2. `ai-edit.mts`: tách hàng đợi thành `enqueueEdit` có bước chuẩn bị.
3. `remix.mts` (prompt, kiểm JSON, cắt, đọc, dựng), `watchWebVideo` và `POST /remix`; khung 3 ngày. Test bằng yt-dlp giả: `test/video-studio-remix.test.mts`.
4. Form ở Nghiên cứu, nút Dừng ở Thư viện.
5. Typecheck, build, test liên quan, chạy thử thật bằng video tự tạo.
