# Playground và So sánh

Playground giữ một bản nháp riêng trong trình duyệt, lấy từ cấu hình hiện tại hoặc từ một trace (nội dung đã che). Không sửa trace, bot, hội thoại, bộ nhớ, CRM; không gửi tin; không tạo đơn.

| Chế độ | Gọi AI | Phản hồi |
|---|---|---|
| Preview | Không | Không có |
| Mock Run | Không | Câu bạn nhập, hoặc câu mặc định gắn nhãn `[MOCK]` |
| Live AI Test | Có, có thể tốn phí | Của nhà cung cấp |

Live tắt mặc định: bật ở Cài đặt, rồi xác nhận từng lượt. Lượt live ghi trace nguồn `playground`.

Sửa được: tin thử, persona, hồ sơ, lịch sử và số tin, đoạn tài liệu (bật/tắt, thêm giả), bộ nhớ giả, model, max tokens, temperature (đường hiện có không hỗ trợ, sẽ ghi chú), kết quả công cụ giả (không đưa vào prompt vì đường này không có công cụ). Playground **không tự tra kho**; "Xem trước Prompt" ở trang cấu hình thì có tra tài liệu và Kho.

## So sánh

Hai bên A/B, chọn từ trace, phiên bản, văn bản dán vào, hoặc kết quả Playground. Xem diff theo chữ, theo đoạn, JSON; chênh token, chi phí, thời gian; đổi chỗ; sao chép. Nêu điều kiện khác nhau, không chấm chất lượng.
