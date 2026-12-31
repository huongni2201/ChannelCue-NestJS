# Tạo video ngắn cho mọi chủ đề: chọn cách dùng ảnh

> Đã thay đổi: bỏ lựa chọn `imageUse`. Mọi bước AI nhận toàn bộ ảnh, mỗi cảnh một ảnh chính.

**Mục đích.** Luồng "Video sản phẩm" ban đầu làm cho quần áo. Người dùng muốn làm cả giày dép, du lịch và chủ đề khác, với một hoặc nhiều ảnh.

**Hiện trạng.** Tải được nhiều ảnh, nhưng storyboard chỉ dùng 3 ảnh đầu (2 từ clip thứ hai) và mọi prompt yêu cầu giữ một sản phẩm y hệt trong mọi khung.

## Các hướng

- A. Chỉ đổi chữ: nhanh, nhưng ảnh vẫn bị bỏ và du lịch vẫn sai.
- **B. Chọn cách dùng ảnh, gán ảnh theo cảnh (người dùng chọn).** Hợp mọi chủ đề, ít lựa chọn.
- C. Mỗi ngành một mẫu: sát hơn, nhưng ngành mới lại phải làm thêm.

## Thiết kế

- Bản nháp có `imageUse`: `item` (cùng một món, mặc định, giữ hành vi cũ) hoặc `scenes` (nhiều cảnh khác nhau). Bản nháp cũ thành `item`.
- `scenes`: AI chia cảnh trả `photo` (số thứ tự ảnh) cho từng cảnh; máy chủ đổi thành `refFileName`, trang lưu vào `refAssetIds` của cảnh. Cảnh chưa có ảnh thì chia đều theo thứ tự (`scenePhotos`).
- Bước 2: bấm để đổi ảnh của cảnh, báo ảnh chưa dùng. Bước 1: nhiều ảnh hơn số cảnh thì gợi ý tăng thời lượng.
- Ảnh storyboard của mỗi clip chỉ gửi ảnh của 4 cảnh trong clip và ghi rõ ô nào dùng ảnh nào.
- AI nhận tối đa 4 tệp mỗi lượt. Khi lên kịch bản và chia cảnh với hơn 4 ảnh, ghép ảnh thành tối đa 4 tấm lưới 3×3 có đánh số trong prompt (tối đa 32 ảnh). Clip dùng đủ 4 ảnh khác nhau thì không còn chỗ cho ảnh giữ phong cách của bảng 1.
- Prompt lời, cảnh, ảnh, video và dựng đổi theo `imageUse`.
- Vẫn cần ít nhất 1 ảnh. Video dài không đổi.

**Không làm.** Mẫu riêng theo ngành, video không ảnh, ghép thẳng ảnh thật vào storyboard.

## Việc cần làm

1. Máy chủ: `photo-sheets.mts`, `script`, `storyboard`, `storyboard-sheet`, `sheetVideoPrompt`, `buildEditPrompt`. Test: `test/video-studio-image-use.test.mts`.
2. Trang: `imageUse`, `scenePhotos`, chọn ảnh ở Bước 1 và 2, chữ trên trang. Test: `studio-*`, `video-studio-smoke.mts`.
