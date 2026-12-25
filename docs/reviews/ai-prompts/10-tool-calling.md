# 10. Gọi công cụ và đầu ra có cấu trúc

Không luồng nào dùng tool calling của nhà cung cấp. Trợ lý tự định nghĩa JSON trong prompt. Bot Kênh Chat không có công cụ.

| Luồng | AI đề xuất | Backend kiểm tra | Backend thực thi | AI báo lại |
|---|---|---|---|---|
| Bot: tạo đơn | Không. Mã nhận bằng biểu thức | Câu chốt, SĐT, sản phẩm [erp.mts:103](../../../backend/modules/chat-hub/domain/erp.mts#L103) | Đơn chờ duyệt | **Thiếu**: AI không nhận kết quả |
| Bot: ghi nhớ | `[[NHO:…]]` | Độ dài khoá, giá trị rỗng | Ghi bộ nhớ | Không cần |
| Trợ lý | `{"tool","args"}` | Tên công cụ, hạn mức, chế độ chăm sóc [agent.ts:65](../../../backend/modules/social/ai/agent.ts#L65) | Công cụ hoặc hàng chờ duyệt | Có, qua vai `user` |
| Nhân viên AI | `taoMoi` | Loại bản ghi, quyền phòng, vòng lặp, ngân sách | Ghi ERP **trước khi duyệt** | Báo cáo nêu mục đã tạo và mục bị chặn |
| Duyệt chéo | `{"dat","lyDo"}` | `dat !== false` là đạt | Đổi trạng thái việc | Có, nhưng có thể sai (PROMPT-010) |
| Lịch đăng | `{"bai":[…]}` | Mã kênh hợp lệ, có chữ | Bài nháp, hoặc bài đã duyệt khi `tuDuyet` | Không cần |
| Video Studio | JSON | Schema Zod, hỏi lại một lần | Trả về màn hình | Không cần |
| Ý tưởng | Mảng JSON | Lọc trường và nguồn | Lưu kho ý tưởng | Không cần |

## Trợ lý tự động

- 28 công cụ, 1.954 token mỗi lượt (đo cục bộ).
- `args` chỉ là chuỗi ví dụ, không có schema. Mỗi công cụ tự kiểm.
- JSON sai: nhắc lại, tính vào 16 lượt. Không có bộ đếm lỗi liên tiếp.
- Bản ghi thử: gọi `list_channels` ba lần liền với cùng tham số, mã không chặn lặp.
- Kết quả cắt ở 4.000 ký tự giữa chuỗi JSON, có ghi “…(cắt bớt)”.
- Việc gửi hoặc đăng đi qua hàng chờ duyệt nếu chế độ khác “tự động”. Kết quả nói rõ “chưa gửi gì”. Đây là thiết kế đúng: mã giữ quyền, không phải prompt.

## Việc nên chuyển từ prompt sang mã

| Quy tắc đang là lời dặn | Việc mã nên làm |
|---|---|
| “Không tự giảm giá” trong hồ sơ | So giá trong câu trả lời với bảng hàng trước khi tự gửi |
| “Giữ nguyên chữ {ten}” | Đếm `{ten}` trong đầu ra, sai thì dùng mẫu gốc |
| “tối đa 400 ký tự” ở chào hàng | Đang cắt cứng `MAX_LEN`; nên cắt ở cuối câu |
| “khác câu cũ” khi viết lại | So hai câu và kiểm `keepsFacts` |
| “Luôn gọi list_channels trước khi đăng” | Công cụ đăng từ chối id lạ |
| “Đối chiếu từng con số” | Kiểm định dạng `dat`, lưu sau khi đạt |
| Chọn giá khi mâu thuẫn | Bỏ giá ngoài bảng hàng trước khi gửi |
| Hôm nay là ngày mấy | Hàm ngày theo giờ Việt Nam dùng chung |
