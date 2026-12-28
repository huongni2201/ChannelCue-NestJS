# Desktop — Electron và bộ cài

- `main.cjs` quản lý ứng dụng, cửa sổ và backend con. Giữ backend trên loopback, xử lý cổng bận và chờ đúng dịch vụ sẵn sàng trước khi mở dashboard. Khi thoát, chỉ dừng tiến trình do phiên này tạo.
- Giữ `contextIsolation` và `sandbox` bật, `nodeIntegration` tắt. Nếu bổ sung giao tiếp với tiến trình chính, giới hạn chức năng, xác minh nguồn gửi và kiểm tra tham số.
- Phân biệt tài nguyên cài đặt với thư mục người dùng. Đối chiếu `CHANNELCUE_DATA_DIR`, `REVID_DATA_DIR`, `CHAT_HUB_DATA` và `VIDEO_STUDIO_DATA` khi đổi đường dẫn. Thử thư mục có dấu, khoảng trắng và dữ liệu có sẵn.
- Khi thêm dữ liệu runtime, cập nhật bộ lọc trong `stage.mjs`. Script chọn đầu ra trong `dist/backend` và `dist/shared` có nguồn tương ứng, kèm widget. Kiểm tra các tài nguyên chép riêng, giữ DB, log, khóa, phiên, video người dùng và tệp tạm ngoài bộ cài.
- Dùng `npm run desktop` cho kiểm tra phát triển và `npm run desktop:dist` khi cần xác minh bộ cài, chạy từ gốc sau khi chuẩn bị phụ thuộc desktop. Kiểm tra mở lần đầu, mở lại, dữ liệu còn nguyên và đóng ứng dụng. Nêu rõ nếu chỉ kiểm tra được bước đóng gói.

- Backup/restore chạy ngoại tuyến qua CLI đã đóng gói. Menu khay dừng backend do chính app tạo qua IPC và chỉ tiếp tục khi thoát sạch. Bản cũ giữ lại ngay cạnh đường dẫn gốc với hậu tố .cc-before-.... Không tự khôi phục khi manifest hoặc hash sai.
- Khi đóng gói, chạy `npm run verify:release` và `npm run test:desktop:e2e` trên thư mục dữ liệu thử. Bản phát hành chỉ có runtime đã chọn, không chép toàn bộ dist hay thư mục dữ liệu.
- Claude chỉ dùng cho máy chủ dự án: `stage.mjs` thay `claude-cli.js` bằng `claude-stub.js`. Đóng bản cá nhân có Claude thì đặt `CHANNELCUE_PERSONAL_BUILD=1`; bản đó không qua `verify:release`.
