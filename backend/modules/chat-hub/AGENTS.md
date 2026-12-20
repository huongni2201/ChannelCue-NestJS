# Chat Hub — hội thoại, CRM và ERP

Đọc [GLOSSARY.md](GLOSSARY.md) trước khi đổi tên trường, vai trò tin nhắn hay trạng thái ERP. Giữ các giá trị đã lưu tương thích với DB và client.

## Cấu hình và tích hợp

- Dùng `ConfigStore` trong `config.mts`. Cấp `getConfig` từ `bootstrap.mts` cho worker, đọc cấu hình hiện hành trước tác vụ phụ thuộc vào nó. Lấy khóa từ `apiKey`. Module ngoài dùng `public-api.mts` để hỏi thông tin Page. Chỉ trả ID và tên khi UI không cần token.
- Thêm trường cấu hình theo cả luồng mặc định → chuẩn hóa → lưu trong controller → trả cấu hình an toàn → kiểu và form ở frontend → đọc lại sau khi tải trang. Phân biệt trường vắng mặt, giá trị rỗng, yêu cầu xóa và bí mật được che. Thử lưu một mục mà vẫn giữ nguyên các mục khác.
- Kênh mới triển khai `Channel`, đăng ký tại bootstrap. Xác minh cách định danh Page, cá nhân và nhóm khi nhận và gửi. Route mới vào `http/controllers/` và danh sách controller trước fallback.

## Nhắc tự động

- Tách lựa chọn hội thoại trong `dueFollowUps` khỏi gửi tin trong `runDrip`. Loại cuộc đã đóng, đang do nhân viên tiếp quản, khách vừa trả lời, mất thẻ hoặc chưa đến hạn. Với Fanpage kiểm tra cửa sổ 24 giờ theo tin cuối của khách.
- Sau mỗi khoảng chờ, đọc lại hội thoại, giờ hiện tại và luật đang bật. Đối chiếu cùng ID luật, dùng nội dung vừa xét lại. Bỏ qua nếu không còn đủ điều kiện.
- Mỗi cặp `conversation_key` và `rule_id` chỉ gửi thành công một lần. Phân biệt lỗi kênh với lỗi lưu lịch sử. Giữ giới hạn ba lần thử và lưu tin nhắc với vai trò `bot`, nguồn `drip`.
- Test bằng kênh giả và hàm `pause` điều khiển được. Trong lúc chờ lần lượt cho khách trả lời, nhân viên tiếp quản, tắt luật, sửa nội dung. Kiểm tra người nhận, nội dung, số lần gọi và dữ liệu lưu sau vòng kế tiếp.

## Dữ liệu thật, demo và báo cáo

- Mã mẫu thuộc `backend/demo/`. `TU_VAN_HANH=1` chỉ bật vận hành. Chỉ chạy seed và giả lập khi chủ động bật demo trên DB tách biệt. Cờ demo tự nó không chứng minh DB đang dùng là DB thử.
- Với tác vụ theo ngành, chuẩn hóa `businessProfile` qua `domain/business-profile.mts`. Thiếu tên hoặc ngành thì bỏ qua bước cần hồ sơ. Giữ tên cửa hàng, sản phẩm và đối thủ mẫu trong demo. Test một doanh nghiệp khác ngành và một cấu hình thiếu, đếm số lần gọi API giả.
- Tách thu thập dữ liệu mới khỏi chia việc cho báo cáo đã được chủ duyệt. Thiếu khóa thì bỏ qua gọi mạng. Báo cáo chưa duyệt không tự chuyển thành việc. Dùng ID theo nguồn như `tt-chia-${v.id}` và lưu dấu đã chia cùng việc mới trong một giao dịch.
- `ErpRepository` quản lý bản ghi, thứ tự đồng bộ và bản ghi đã xóa. Khi thay đổi ghi hàng loạt, thử hai báo cáo cùng lượt, chạy lại và đọc qua con trỏ đồng bộ. Xác nhận mỗi việc giữ nội dung đúng báo cáo.

## Reply Engine và phiên Zalo

- Giữ điều phối tin đến trong `domain/reply-engine.mts`. Quy tắc xử lý nội dung thuộc `reply-rules.mts`, yêu cầu AI và fallback thuộc `reply-model.mts`. Giữ điểm thay thế `ReplyEngine.callApi` để test không thực hiện cuộc gọi thật.
- Zalo cá nhân chỉ được cập nhật phiên khi số thế hệ đăng nhập còn hiện hành; khi ngắt phải làm mất hiệu lực callback QR và lịch tự nối lại trước khi dừng listener.
