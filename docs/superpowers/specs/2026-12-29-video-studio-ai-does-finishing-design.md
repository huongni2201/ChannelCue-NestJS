# Video Studio: AI video làm phần hoàn thiện

## Ý định

Tool không tự hậu kỳ video nữa. Giọng đọc, phụ đề, nhạc do AI làm vì cho kết quả tốt hơn. Người dùng xem và copy được đúng prompt hệ thống gửi đi.

## Mục tiêu

- Bỏ ở cả video sản phẩm và video dài: nhạc nền, âm lượng, phụ đề, giọng đọc, tiếng gốc, chuyển cảnh, logo, xuất MP4, Batch Hook. Bỏ cả đường API và mã chỉ phục vụ chúng.
- Prompt video mang lời thoại từng cảnh và yêu cầu AI tự làm giọng đọc, phụ đề, nhạc.
- Nút "Copy prompt" cạnh mỗi lượt tạo video, chép đúng prompt máy chủ sẽ gửi, kể cả khi chưa cấu hình AI video.
- Nút "Tải video" cho từng video AI trả về.

## Không làm

- Không ghép clip của video dài (người dùng đã chọn bỏ): kết quả là các clip rời.
- Không đụng tab "Thư viện video", "Video Lab", `remix.mts`, `render-storyboard.mts`.
- Không gửi logo cho AI.

## Cách làm đã cân nhắc

1. Chỉ ẩn giao diện: ít sửa, nhưng để lại mã chết. Loại.
2. Bỏ giao diện và đường API, dựng prompt ở máy chủ, thêm đường xem trước prompt. **Chọn**: prompt copy không thể lệch prompt gửi.
3. Dựng prompt ở giao diện: phải viết hai bản quy tắc. Loại.

## Antigravity dựng lại

Là Bước 5: nhận mọi clip rời của Bước 4, ghép và dựng một lần thành một video hoàn chỉnh. Khi máy bật Antigravity, nó cũng là AI thêm giọng đọc và phụ đề, nên prompt video sản phẩm vẫn yêu cầu clip không lời, không chữ để tránh trùng.

## Rủi ro

AI video hay viết sai chữ tiếng Việt trên hình.
