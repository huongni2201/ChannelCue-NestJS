# 05. Chất lượng từng prompt

Thang 1–5 là nhận định của người đánh giá dựa trên chữ của prompt, không phải số đo chất lượng câu trả lời. Cột: Rõ (Clarity), Nhất (Consistency), Đúng (Correctness), Bảo trì (Maintainability), Đầu ra (Output Quality: định dạng và ràng buộc có kiểm được không).

| Prompt | Rõ | Nhất | Đúng | Bảo trì | Đầu ra | Hành động | Lý do |
|---|---|---|---|---|---|---|---|
| P01 Persona mặc định | 4 | 4 | 4 | 4 | 3 | KEEP | Ngắn, đúng việc |
| P02 Hồ sơ của bot | 1 | 2 | 1 | 2 | 2 | REWRITE, MERGE với P22 | Mất nhãn, cắt mất điều cấm |
| P03 Nhãn Kho | 4 | 2 | 1 | 4 | 4 | REWRITE | Thời điểm “cập nhật” sai |
| P04 Nội dung link | 3 | 2 | 3 | 3 | 2 | MOVE sang `doan` | Trộn vào lời khách |
| P05, P06 Máy chủ | – | – | – | 1 | – | Không đánh giá được | Không có nội dung |
| P07 INSTRUCTIONS | 4 | 4 | 4 | 3 | 5 | KEEP | JSON rõ, mã kiểm quyền sau đó |
| P08 aiNhiemVu | – | – | – | 1 | – | REMOVE hoặc CONFIGURABLE | Không có UI |
| P09 Ngữ cảnh phòng ban | 4 | 4 | 3 | 2 | 3 | IMPLEMENT IN CODE (giới hạn, che số) | Không trần, ngày UTC |
| P10, P11 Duyệt | 3 | 3 | 2 | 3 | 2 | REWRITE, IMPLEMENT IN CODE | Thiếu trường vẫn đạt |
| P12, P13 Thị trường | 4 | 4 | 4 | 3 | 3 | KEEP | Có câu không bịa |
| P14 Mục tiêu vận hành | 3 | 3 | 2 | 2 | 3 | REWRITE | Nhắc dữ liệu có thể không có |
| P15, P16 Lịch đăng | 3 | 3 | 2 | 3 | 4 | REWRITE | Thiếu hồ sơ, tồn kho |
| P17, P18 Giọng kênh | 4 | 3 | 4 | 2 | 3 | MERGE với P32, CONFIGURABLE | Hai bảng quy tắc nền tảng khác nhau |
| P19 Trợ lý | 4 | 3 | 3 | 3 | 4 | REWRITE phần hồ sơ | Điều cấm mất nhãn |
| P20 Công cụ | 4 | 4 | 4 | 4 | 4 | KEEP nội dung, chọn theo việc | Tốn token |
| P21 Nhắc sai định dạng | 4 | 4 | 4 | 4 | 4 | KEEP | |
| P22 context | 4 | 2 | 3 | 4 | – | REWRITE | Ghi nhớ không có đối tượng |
| P23 Viết bài | 4 | 4 | 4 | 4 | 3 | KEEP | Cấm bịa, có nhãn tài liệu tham khảo |
| P24 Chat thử | 3 | 2 | 2 | 3 | 3 | MERGE với P26 | Thử một bot không tồn tại |
| P25 Nhắn lại khách | 3 | 3 | 2 | 3 | 1 | REWRITE, IMPLEMENT IN CODE | Không kiểm trước khi gửi |
| P26 Gợi ý hộp thư | 4 | 3 | 3 | 4 | 3 | REWRITE nhẹ | Tin khách không có dấu phân cách |
| P27 Ý tưởng | 4 | 4 | 3 | 4 | 5 | KEEP, bỏ ghi nhớ nội bộ | |
| P28 Bài từ ý tưởng | 4 | 4 | 3 | 4 | 3 | KEEP, bỏ ghi nhớ nội bộ | |
| P29 Nghiên cứu | 4 | 4 | 4 | 4 | 3 | KEEP | |
| P30 Làm lại video | 3 | 3 | 3 | 3 | 4 | REWRITE nhẹ | Hai vai đạo diễn chồng nhau |
| P31 Làm lại bài đối thủ | 3 | 3 | 1 | 4 | 3 | REWRITE | Không hồ sơ, không cấm bịa |
| P32 Chuyển nền tảng | 4 | 4 | 3 | 4 | 5 | KEEP, thêm câu không thêm dữ kiện | |
| P33 Radar | 4 | 3 | 3 | 4 | 5 | KEEP, bọc bình luận | Bình luận không có dấu phân cách |
| P34 Viết lại câu trả lời | 3 | 3 | 2 | 4 | 2 | REWRITE, IMPLEMENT IN CODE | Không giữ giá |
| P35, P36 Chào hàng | 4 | 4 | 3 | 4 | 3 | REWRITE nhẹ | Bỏ số điện thoại |
| P37 Bình luận nhóm | 5 | 5 | 4 | 5 | 5 | KEEP | Prompt tốt nhất trong repo: mục rõ, có đường bỏ qua `SKIP` |
| P38 Vỏ bình luận | 4 | 3 | 4 | 4 | 4 | KEEP, bỏ câu ghi chú nội bộ | |
| P39 Viết lại bài | 5 | 4 | 4 | 5 | 5 | KEEP | Có kiểm dữ kiện bằng mã |
| P40, P41 Thử đồ | 5 | 4 | 4 | 4 | 4 | KEEP | |
| P42, P43 Tạo ảnh | 4 | 4 | 4 | 2 | 4 | MERGE | Cùng câu ở hai tệp |
| P44, P48 Video trợ lý, hàng đợi | 4 | 3 | 4 | 2 | 4 | MERGE với P46 | Ba cách viết yêu cầu video |
| P45 Tiền tố đạo diễn | 4 | 4 | 4 | 4 | – | KEEP | |
| P46 Đầu prompt video | 4 | 4 | 4 | 4 | 4 | KEEP | |
| P47 MODEL_HINTS | 3 | 3 | 2 | 2 | – | REMOVE khoá không dùng | |
| P49, P50 Vỏ `agy` | 4 | 4 | 4 | 4 | 4 | KEEP | |
| P51 Gộp vai | 2 | 2 | 3 | 3 | 2 | REWRITE | Mất ranh giới |
| P52, P53 Đuôi JSON | 4 | 4 | 4 | 4 | 4 | KEEP P53, bỏ lặp ở P52 | |
| P54 Kịch bản sản phẩm | 4 | 4 | 3 | 3 | 4 | REWRITE nhẹ | Chỉ cấm sai màu, kiểu dáng |
| P55, P56 Kịch bản dài, thường | 4 | 4 | 2 | 3 | 4 | REWRITE | Thiếu câu cấm bịa |
| P57 User kịch bản | 4 | 4 | 4 | 4 | 4 | KEEP | |
| P58, P59 Nhiều góc | 4 | 3 | 4 | 4 | 5 | KEEP, bỏ câu trùng | Góc “Review thật” dễ gợi trải nghiệm giả, tuy có câu cấm |
| P60–P62 Storyboard | 4 | 3 | 4 | 3 | 5 | KEEP | |
| P63–P66 Ảnh, video cảnh | 4 | 3 | 4 | 3 | 4 | KEEP, bỏ lặp thời lượng | |
| P67 Hook | 4 | 4 | 2 | 3 | 4 | REWRITE | Thiếu câu cấm bịa |
| P68 Nghiên cứu xu hướng | 4 | 4 | 4 | 3 | 4 | KEEP | Có quy tắc link thật |

## Nhận xét chung

1. Prompt có ràng buộc được mã kiểm lại (P37, P39, P07, P27) mạnh hơn hẳn prompt chỉ dựa vào câu dặn (P25, P34).
2. Cùng một khối dữ liệu được viết ba cách: `context()`, `askReplyModel`, `systemPrompt`.
3. Quy tắc nền tảng có ở `TONE_GUIDE` [post-scheduler.mts:12](../../../backend/modules/chat-hub/domain/post-scheduler.mts#L12) và `PLATFORM_RULES` [post-adapt.ts:6](../../../backend/modules/social/social/post-adapt.ts#L6) với số liệu khác nhau: bài Facebook 60–120 chữ ở một nơi, 120–250 chữ ở nơi kia.
4. Quy tắc không bịa có ít nhất sáu cách viết và vắng ở năm prompt.
