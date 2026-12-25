# 18. Trạng thái sửa (2026-12-25)

Các báo cáo 00–17 mô tả mã **trước khi sửa** (commit `18490f2`). Bảng này ghi phần đã đổi sau đó. Kiểm bằng test với AI giả; chưa thử với model thật hay dịch vụ thật.

| Phát hiện | Trạng thái | Cách xử lý | Test |
| --- | --- | --- | --- |
| 001 | Đã sửa | Bot chỉ đọc tài liệu "Trả lời khách" và `Drive/*`; gỡ bản đã lỡ nạp khi khởi động | `chat-hub-prompt-safety`, `chat-hub-domain-db` |
| 002, 020, 021 | Đã sửa | Một hàm ghi hồ sơ shop, có nhãn, không cắt điều cấm | `business-profile-text` |
| 003–006, 011–016, 018, 034, 035 | Đã sửa | Nhãn nguồn, giờ dữ liệu, câu hỏi không dấu, câu chờ không hứa hão, đơn hàng, lịch sử, đệm, địa chỉ, ghi chú khi lỗi | `chat-hub-reply-context` |
| 007, 008, 024, 033 | Đã sửa | Ghi nhớ phải được cho phép; kiểm tin trước khi gửi; bọc dữ liệu ngoài; bỏ số điện thoại | `social-prompt-safety` |
| 009, 010, 031, 032 | Đã sửa | Duyệt trước khi lưu; không kiểm được thì báo rõ; giới hạn ngữ cảnh; ngày giờ Việt Nam | `chat-hub-ai-staff` |
| 017 | Không sửa được ở đây | Prompt quyết định nằm trên máy chủ RevidAPI | — |
| 019 | Đã sửa | Mức tối thiểu 600 ở giao diện và API | chưa có test riêng |
| 022 | Đã sửa | Đổi tên khung thử Social, ghi rõ không phải bot Kênh Chat | chưa có test riêng |
| 023 | Đã sửa | Thẻ "AI chạy ngầm" ở Kênh Chat › Cách trả lời: tắt lịch tự đăng, sửa giọng kênh, việc riêng và model của nhân viên AI. Không bật lịch, không duyệt bài (bảng `/board` ngoài repo lo) | `chat-hub-ai-staff-settings`, bấm thử trên dữ liệu giả |
| 025, 026, 028, 030 | Đã sửa | Chọn nhóm công cụ; quy tắc `queued`; một giới hạn thời lượng; lịch đăng có hồ sơ, hàng hết | `prompt-content-rules` |
| 027 | Đã sửa | Một quy tắc không bịa; `rewriteLead` giữ giá và link | `prompt-content-rules` (chưa test chữ trong controller video) |
| 029 | Đã sửa | Xoá gợi ý model không chạy tới và nhánh 2 bảng | `video-prompt` |
| 036 | Chưa làm | Persona theo Page: báo cáo đề xuất chỉ làm khi có người cần | — |

## Đổi hành vi cần biết

- Ghi nhớ "Bộ não" cũ thành **chỉ nội bộ**: AI không dùng tới khi chủ đánh dấu "Được nói với khách".
- Tài liệu ERP ngoài thư mục "Trả lời khách" và `Drive/*` không còn được bot đọc.
- Không báo được chủ thì bot xin tên và số điện thoại, không còn hứa "báo ngay".
- Việc nhân viên AI bị duyệt là không đạt thì không được lưu.
- Lượt trả lời lỗi thêm ghi chú "⚠ Cần người trả lời" vào cuộc chat.

Chưa kiểm: máy chủ RevidAPI có giới hạn độ dài `vai_tro` hoặc số `doan` hay không (cả hai dài hơn trước), và chất lượng câu trả lời của model thật với nhãn mới.
