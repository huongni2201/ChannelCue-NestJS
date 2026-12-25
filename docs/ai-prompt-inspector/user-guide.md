# Hướng dẫn dùng

## Bật thu thập

Trợ lý AI → **AI Inspector** → **Cài đặt**. Mức mặc định METADATA chỉ lưu số liệu. Muốn xem nội dung, chọn **REDACTED** (nội dung đã che thông tin nhạy cảm) rồi **Lưu cài đặt**. Chỉ tin mới có dữ liệu.

## Xem một câu trả lời

Hộp thư → mở cuộc trò chuyện → nút **Kiểm tra AI** dưới tin của bot. Các mục: Tổng quan, Chẩn đoán, Prompt, Messages, Request, Kiến thức, Dữ liệu ngoài, Bộ nhớ, Công cụ, Response, Token. "Unknown" nghĩa là không biết, không phải 0. Token ghi "ước lượng" khi nhà cung cấp không trả số.

Tab **Lịch sử** liệt kê mọi lượt, có lọc và thống kê.

## Xem trước Prompt

Ở trang cấu hình trả lời của bot, sửa chỉ dẫn (chưa cần Lưu) → **Xem trước Prompt** → nhập tin giả → **Dựng prompt**. Không gọi AI, không gửi gì. Đây là bản dựng thử, không phải request đã gửi.

## Thử và so sánh

Từ một trace bấm **Thử trong Playground**, sửa, rồi **Preview** hoặc **Mock Run**. "Đặt làm bên A/B" để so sánh. **Live AI Test** gọi AI thật và có thể tốn tiền: chỉ bật khi cần.

## Sửa prompt an toàn

**Phiên bản** → chọn prompt → **Soạn nháp mới** → Lưu nháp → thử trong Playground, chạy **Kiểm thử** → **Phát hành**. Phát hành có hiệu lực ngay cho tin mới. Muốn quay lại: **Khôi phục** bản cũ.

## Xoá dữ liệu

Trace tự xoá sau 7 ngày (đổi được). Xoá tay ở Cài đặt (theo mốc thời gian) hoặc nút **Xoá** trên từng dòng trong Lịch sử; cả hai phải bấm hai lần. Xoá trace không xoá tin nhắn. Xoá cuộc trò chuyện thì trace của cuộc đó mất theo.

Trang AI Inspector chỉ mở được ngay trên máy chạy ChannelCue.
