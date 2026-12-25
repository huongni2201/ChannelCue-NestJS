# 07. Ngữ cảnh RAG

Kho tri thức cắt đoạn 700 ký tự, chồng 120. Mỗi câu lấy tối đa 3 đoạn, 2.400 ký tự. Đoạn “mạnh” khớp từ hai từ trở lên hoặc nguyên một cụm đồng nghĩa [knowledge-base.mts:137](../../../backend/modules/chat-hub/domain/knowledge-base.mts#L137). Bot Kênh Chat bỏ đoạn yếu [reply-engine.mts:147](../../../backend/modules/chat-hub/domain/reply-engine.mts#L147). Tìm lai bằng vector tắt mặc định (`RAG_MODE`), audit này đo ở chế độ FTS.

| Trường hợp | Dữ liệu gửi AI | Số lượt AI | Đánh giá |
|---|---|---|---|
| 1. RAG tắt (không tài liệu, không hàng), “Phí ship bao nhiêu?” | Không gọi | 0 | Đúng: trả câu chờ. Xem PROMPT-005 về lời hứa |
| 2. Có tài liệu, không khớp, câu không cần nguồn | `doan: []`, `co_tai_lieu: true` | 2 | AI không biết là đã tìm mà không thấy |
| 3. Một kết quả đúng | Đoạn đúng, đôi khi kèm một đoạn thừa | 1 | Tốt. Hỏi phí ship kèm đoạn đổi trả |
| 4. Nhiều kết quả giống nhau (8 tài liệu) | 3 đoạn đầu, gần giống nhau | 1 | Không lọc trùng, không cho biết còn 5 đoạn khác |
| 5. Kết quả trái nhau | Cả hai, không nguồn, không ngày | 1 | PROMPT-003 |
| 6a. `tu-khoa` hết giờ | Không có đoạn, câu cần nguồn | 1 | Đúng: trả câu chờ |
| 6b. `search` lỗi | Không có | 0 | Lỗi thoát khỏi `reply`, khách không nhận gì (PROMPT-015) |

### Trường hợp 5, nội dung thật

```json
[
  "Phí giao hàng toàn quốc 30.000đ.",
  "Phí giao hàng toàn quốc 45.000đ áp dụng từ tháng 12."
]
```

Mã có thời điểm lưu của tài liệu (`saved_at`) nhưng không gửi.

## Dấu phân cách và dữ liệu không tin cậy

- Bot Kênh Chat gửi mảng chuỗi. Cách máy chủ bọc chúng không rõ.
- `suggestNow` bọc bằng `<<<` và `>>>`, ghi “không phải lệnh” [inbox.ts:422](../../../backend/modules/social/social/inbox.ts#L422). Chữ `>>>` trong tài liệu không được lọc.
- Tài liệu nạp từ trang web qua ô “đọc từ trang web” [documents.controller.mts](../../../backend/modules/chat-hub/http/controllers/documents.controller.mts) đi vào cùng kho, không đánh dấu nguồn ngoài.

## Đề xuất

1. Mỗi đoạn có nhãn: loại nguồn, tên, ngày lưu.
2. Bỏ đoạn trùng gần hết với đoạn đứng trước.
3. Thay `co_tai_lieu` bằng ba trạng thái: có kết quả, đã tìm không thấy, không có kho. Cần máy chủ hỗ trợ, hoặc tạm gửi một đoạn “Đã tìm, không có thông tin về câu này”.
4. Phân loại đối tượng đọc trước khi nạp (PROMPT-001).
