# Thẻ "AI chạy ngầm" (PROMPT-023)

**Vì sao:** lịch AI tự đăng, giọng riêng từng kênh, việc và model riêng của nhân viên AI ảnh hưởng tới AI nhưng dashboard không cho thấy. Chủ shop cần thấy, sửa, tắt.

**Làm:** một thẻ ở trang Kênh Chat › Cách trả lời.
- Lịch tự đăng: đang bật hay tắt, thông số, nút Tắt.
- Giọng riêng từng kênh đang có: xem, sửa, xoá trắng.
- Sáu nhân viên AI: việc riêng và model, xem và sửa.

**Không làm:** bật lịch, duyệt bài, giao việc. Dashboard chưa có chỗ duyệt bài AI; bảng `/board` ngoài repo lo việc đó.

**Cách đã cân nhắc:** (1) thẻ xem/sửa/tắt — đã chọn; (2) làm đủ lịch, duyệt, giao việc — dự án riêng; (3) không làm — chỉ hợp khi dùng `/board`.

**Giữ nguyên:** `/api/post-channels` và `/api/erp/*` mà bảng ngoài repo đang dùng.
