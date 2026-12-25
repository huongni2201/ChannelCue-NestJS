# 09. Lịch sử và bộ nhớ

| Luồng | Lịch sử | Giới hạn | Tóm tắt | Bộ nhớ dài hạn |
|---|---|---|---|---|
| Bot Kênh Chat | 6 tin trước tin mới nhất [reply-engine.mts:10](../../../backend/modules/chat-hub/domain/reply-engine.mts#L10) | 500 ký tự mỗi tin | Không | `customer_memory` theo người |
| Chat thử Social | 12 tin | 2.000 ký tự mỗi tin | Không | Không |
| Gợi ý hộp thư Social | Không có, chỉ tin hiện tại | – | – | Không |
| Trợ lý | Mọi bước của lần chạy | 16 lượt, kết quả 4.000 ký tự | Không | Không |
| Nhân viên AI | Mô tả việc, dài thêm sau mỗi lần làm | Không | Không | Không |

`suggestNow` không gửi lịch sử, nên câu “size M thì sao” trong hộp thư Social không có ngữ cảnh, dù có thể được tự gửi nếu khớp tài liệu.

## Bộ nhớ khách

- **Ghi bằng biểu thức:** SĐT, email, tên, địa chỉ [reply-rules.mts:17](../../../backend/modules/chat-hub/domain/reply-rules.mts#L17). Ghi đè giá trị cũ.
- **Ghi bằng AI:** dòng `[[NHO: Khoá=giá trị]]` [reply-rules.mts:36](../../../backend/modules/chat-hub/domain/reply-rules.mts#L36). Tên khoá tối đa 30 ký tự, giá trị không giới hạn ở bước này. Không kiểm loại khoá, nên AI có thể ghi đè SĐT hoặc địa chỉ đúng.
- **Phạm vi:** theo người gửi trong kênh, không lẫn khách.
- **Thời hạn:** không hết hạn, không có ngày ghi trong yêu cầu gửi AI.

## Khi khách đổi ý

| Tình huống | Kết quả đo hoặc đọc mã | Rủi ro |
|---|---|---|
| Đổi địa chỉ | Bộ nhớ đúng địa chỉ mới. Lịch sử còn địa chỉ cũ | Thấp. Đơn chờ không được cập nhật theo |
| Đổi sản phẩm | Đơn chờ được đổi sản phẩm nếu nhân viên chưa sửa và câu có ý mua [erp.mts:111](../../../backend/modules/chat-hub/domain/erp.mts#L111) | AI không biết đơn đã đổi |
| Mua thêm | Không ghi đè, để người xử lý [erp.mts:110](../../../backend/modules/chat-hub/domain/erp.mts#L110) | AI không biết, có thể nói đã thêm |
| Huỷ | Không có nhánh. Đơn vẫn `cho` | PROMPT-006 |
| Đổi ý định sang hỏi việc khác | Câu dưới 18 ký tự được ghép với tin trước khi tìm [reply-engine.mts:209](../../../backend/modules/chat-hub/domain/reply-engine.mts#L209) | Câu ngắn nhưng độc lập, như “có ship không”, kéo dữ liệu của chủ đề cũ |
| Hỏi dạng “ship về tỉnh …” | Lưu câu hỏi thành địa chỉ | PROMPT-014 |

## Vai trong lịch sử

`bot`, `nhan_vien` và tin nhắc tự động đều thành `assistant` [reply-engine.mts:237](../../../backend/modules/chat-hub/domain/reply-engine.mts#L237). Ca `staff` trong samples:

```json
[
  {
    "role": "user",
    "content": "Áo thun cotton đen giá bao nhiêu?"
  },
  {
    "role": "assistant",
    "content": "Dạ vâng ạ"
  },
  {
    "role": "assistant",
    "content": "Dạ giảm riêng cho anh còn 150k ạ"
  }
]
```

## Đề xuất

1. Lịch sử lấy theo ID tin, không gồm tin đang trả lời.
2. Nhãn nguồn cho nhân viên và tin nhắc.
3. Danh sách khoá bộ nhớ được phép. SĐT và địa chỉ từ AI chỉ điền khi đang trống.
4. Cuộc dài: giữ 6 tin, thêm một khối “Khách đang cần” do mã dựng từ đơn chờ và sản phẩm nhắc gần nhất. Chưa cần gọi AI để tóm tắt.
5. `suggestNow` nhận 4–6 tin gần nhất cùng luồng.
