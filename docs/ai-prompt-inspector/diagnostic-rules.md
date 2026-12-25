# Chẩn đoán

Hàm thuần trong `infrastructure/ai-trace/diagnostics.ts`, không gọi AI. Chỉ báo khi trace có đủ dữ liệu; ở mức `metadata` phần lớn luật về nội dung không chạy được. Trích dẫn nội dung chỉ giữ ở mức `redacted`.

| Luật | Mức | Nội dung |
|---|---|---|
| `PROMPT_001` | warning | Chỉ dẫn hệ thống bị lặp |
| `PROMPT_002` | warning | Chỉ dẫn tự cấu hình bị lặp |
| `PROMPT_003` | warning | Chỉ dẫn tự cấu hình để trống |
| `PROMPT_004` | error | Còn biến mẫu chưa được thay |
| `PROMPT_005` | warning | Có "undefined"/"null" trong nội dung |
| `PROMPT_006` | error | Có "[object Object]" trong prompt |
| `PROMPT_007` | warning | Tin của khách bị gửi trùng |
| `PROMPT_008` | warning | Lịch sử hội thoại bị lặp |
| `PROMPT_009` | warning | Đoạn kiến thức bị trùng |
| `PROMPT_010` | warning | Đã tìm tài liệu nhưng không có ngữ cảnh |
| `PROMPT_011` | warning | Kiến thức tìm được nhưng không dùng |
| `PROMPT_012` | error | Chỉ dẫn quan trọng bị cắt |
| `PROMPT_013` | warning | Ngữ cảnh vượt ngân sách token |
| `PROMPT_014` | error | Công cụ chạy không thành công |
| `PROMPT_015` | warning | Có gọi lại hoặc chuyển phương án dự phòng |
| `PROMPT_016` | error | Thiếu prompt đã cấu hình |
| `PROMPT_017` | error | Lấy dữ liệu ngoài thất bại |
| `PROMPT_018` | warning | Dữ liệu đệm đã cũ |
| `PROMPT_019` | warning | Phiên bản prompt không nhất quán |
| `PROMPT_020` | warning | Có thể xung đột chỉ dẫn (Potential Conflict) |
| `PROMPT_021` | info | Định nghĩa công cụ tốn quá nhiều token |
| `PROMPT_022` | warning | Vai trò tin nhắn bất thường |
| `PROMPT_023` | error | Ghép ngữ cảnh thất bại |
| `PROMPT_024` | info | Đoạn prompt không rõ nguồn |

`PROMPT_020` là suy đoán bằng từ khoá ("Potential Conflict"), không phải kết luận.

## Gợi ý tối ưu

`modules/ai-inspector/suggestions.ts`: từ cảnh báo 001, 002, 004, 008, 009, 013, 021 và khi lịch sử chiếm hơn nửa prompt. Mỗi gợi ý có bằng chứng, token hiện tại, phần có thể tiết kiệm (chỉ tính cho đoạn trùng), cách kiểm. Không tự sửa hay phát hành gì.
