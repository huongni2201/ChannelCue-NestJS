# Kiểm thử và xác nhận thay đổi

Chạy từ gốc repo bằng Node theo `.nvmrc`. Đọc script trong `package.json` khi đổi cách build. Nhiều test import trực tiếp từ `dist/`, do đó cần build lại sau khi sửa nguồn backend. Khi chạy lẻ luôn kèm `--import ./test/helpers/env.mts`: thiếu nó, log và ảnh thử ghi thẳng vào `data/` thật.

## Chọn kiểm tra theo phạm vi

| Phạm vi | Lệnh hoặc bằng chứng cần có |
| --- | --- |
| Chỉ tài liệu | Kiểm tra tệp liên kết tồn tại, lệnh có trong package và đường dẫn còn đúng |
| Backend và widget | `npm run typecheck`, `npm run build`, sau đó chạy test liên quan |
| Chat Hub | Sau build chạy `node --import ./test/helpers/env.mts --test test/chat-hub-drip.test.mts test/chat-hub-regression.test.mts` cho luồng nhắc và vận hành |
| Queue | Sau build chạy `node --import ./test/helpers/env.mts --test test/task-queue.test.mts test/publisher-queue.test.mts` |
| Dashboard | `npm run build:frontend`, kiểm tra tương tác. Khi sửa tab chạy `node --import ./test/helpers/env.mts --test test/dashboard-nav.test.mts test/dashboard-routes.test.mts` sau build backend |
| Việc chạy trong trình duyệt (quét, gửi tin, ghi request) | `npm run build`, sau đó `node --import ./test/helpers/env.mts --test test/desktop-tasks.test.mts`. Thay `browserTasks.io` bằng hàm giả, không mở Facebook thật |
| Nhiều module, hợp đồng chung hoặc chuẩn bị phát hành | `npm test` chạy typecheck, build backend, web và test. Kiểm tra desktop riêng nếu có thay đổi liên quan |

`npm test` không nạp `.env` và sẽ ghi lại `frontend/build/index.html` đang được Git theo dõi. Nếu đầu ra đã có thay đổi cần giữ hoặc môi trường trỏ đến dịch vụ thật, dùng bản sao cô lập chứa đủ thay đổi đang review, kể cả tệp mới. Tránh đặt bản sao trong thư mục được đóng gói. Ghi nhận bản mã được kiểm tra và xem lại trạng thái Git sau khi chạy.

## Thiết kế test hồi quy

1. Đặt test ở `test/*.test.mts` theo tính năng. Đặt tên nêu tình huống và kết quả. Khi sửa lỗi, tái hiện trước khi sửa và xác nhận cùng test thành công sau sửa.
2. Dùng `withTestDb` từ `helpers/db.mts` cho SQLite tạm đã migrate. Test cần lớp truy vấn Kênh Chat dùng `withChatDb(async (db) => { /* kiểm tra */ })`. Trong `withTestDb`, gọi `startMainServer(config)` để chạy server trên bản sao DB hiện tại. Dọn tài nguyên riêng và khôi phục biến môi trường trong `finally`.
3. Thay mạng, AI, kênh gửi và thời gian bằng đối tượng giả có thể điều khiển. Dùng điểm chờ xác định để đổi trạng thái giữa hai bước. Tránh phụ thuộc đồng hồ thật, số ngẫu nhiên hoặc thứ tự SQL thiếu `ORDER BY`.
4. Kiểm tra hành vi quan sát được, gồm trạng thái trả về, dữ liệu sau khi đọc lại và số lần phát sinh tác động bên ngoài. Với thao tác có thể chạy lại, thử cùng yêu cầu hai lần và đối chiếu nội dung từng bản ghi.
5. Với snapshot, xem diff trước khi chấp nhận. Chỉ dùng `UPDATE_SNAPSHOT=1` khi chủ ý thay đổi giao diện và đã xem kết quả. Không cập nhật hàng loạt để bỏ qua lỗi.

Khi bàn giao, ghi lệnh, số test đạt, lỗi, bỏ qua và phạm vi test giả lập. Nếu tiến trình dừng giữa chừng, xác nhận kết quả cuối từ log hoặc chạy lại trước khi kết luận.

- Trước phát hành, chạy `npm run test:e2e` và `npm run test:desktop:e2e`. Bài thử desktop dùng profile tạm. Desktop kiểm chứng sao lưu và khôi phục với bộ cài đã giải nén, không đụng profile thật. `npm run verify:release` đối chiếu tài nguyên và SHA-256.
