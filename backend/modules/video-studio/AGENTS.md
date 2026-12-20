# Video Studio — từ tài nguyên đến render

- Chọn controller trong `controllers/` theo bước xử lý. `core` quản lý tác vụ chung, `assets` xử lý tài nguyên, `script` tạo kịch bản, `storyboard` xử lý cảnh, `render` dựng đầu ra. Đăng ký trong `video-studio.module.mts` trước `VideoNotFoundController`.
- Giữ controller tập trung vào HTTP. Đặt phép chuyển đổi dùng chung phù hợp trong `create-helpers.mts`. Luồng gọi AI và render cần điểm thay thế bằng hàm giả khi test. Dùng `WebChatBridge` do AppModule cấp cho AI trình duyệt.
- Với upload và tải file, kiểm tra kích thước, loại tệp, ID dự án và đường dẫn đã chuẩn hóa nằm trong thư mục dự kiến. Giữ riêng dữ liệu từng dự án. Test file thiếu, tên không hợp lệ và hai dự án có tên tài nguyên giống nhau.
- Xác thực kết quả AI trước khi cập nhật bản nháp. Đối chiếu số cảnh, thời lượng, tỷ lệ khung hình, thứ tự và tài nguyên tham chiếu. Giữ bản nháp trước đó nếu kết quả lỗi hoặc phản hồi thuộc yêu cầu cũ.
- Dùng hàng đợi render của module. Theo dõi tiến trình con trong `processes`, dọn khi xong, lỗi hoặc hủy. Trạng thái hủy phải được giữ khi tiến trình cũ trả kết quả. Chỉ dọn tệp tạm của đúng lượt.
- Khi thay cấu trúc cảnh, kiểm tra cả workflow frontend, payload HTTP và dữ liệu đưa vào trình dựng. Chạy các test `studio-*` và `video-studio-*` liên quan. Phân biệt kiểm tra HTML, kiểm tra cấu hình và dựng video thật trong báo cáo.
