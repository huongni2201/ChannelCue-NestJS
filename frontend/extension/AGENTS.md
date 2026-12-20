# Extension Chrome

- Đối chiếu điểm vào trong `build.mts` và khai báo trong `static/manifest.json`. Giữ đúng môi trường chạy của background, content, scan, net-hook, popup và options. Kiểm tra đường dẫn script sau build.
- Chỉ thêm quyền và host cần cho tính năng. Nêu lý do cho từng thay đổi quyền. Kiểm tra nguồn thông điệp, tab đích và cấu trúc dữ liệu trước khi xử lý. Giới hạn dữ liệu trả về theo người nhận.
- Dùng phiên và tài khoản thử do người dùng cho phép. Tránh lưu cookie, token hay nội dung phiên trong log, fixture và ZIP. Thử quyền bị từ chối, tab đã đóng, dashboard chưa chạy và kết nối lại.
- Sửa `src/` hoặc `static/`, chạy `npm run build:extension` từ gốc. Kiểm tra `dist/` của extension và `frontend/assets/channelcue-extension.zip`. Đối chiếu manifest, script, popup và options trong gói. Chạy `test/extension.test.mts` theo [quy trình test](../../test/AGENTS.md).
- Khi thay đổi hành vi trình duyệt, phân biệt kết quả build với việc đã nạp tiện ích và thao tác trên Chrome. Ghi rõ bước chưa xác nhận.
