# Kế hoạch khắc phục

> **Bản cũ, chỉ để tra cứu.** Viết ngày 24/12/2026 cho HEAD `5c1cd76`. Đến 30/12/2026 cả 16 lỗi đã được xử lý trong mã, xem [bảng trạng thái](PROJECT_AUDIT.md#trạng-thái-ngày-30122026). Đường dẫn và số dòng bên dưới có thể không còn đúng.

**Phạm vi sau kiểm chứng gồm 16 lỗi.** Giữ ID cũ. P2-15 chuyển xuống P3. P2-14 là phép đo, P2-18 là bước xác nhận phát hành. A-17 và A-18 là công việc hỗ trợ.

Đây là đề xuất. Chưa áp dụng thay đổi. Mỗi ID dẫn chiếu [bằng chứng và vị trí mã](FINDINGS.md). XS là một phép tính, S là thay đổi cục bộ, M cần phối hợp nhiều bước hoặc nhiều lớp. Các phụ thuộc dưới đây là thứ tự khuyến nghị. Với mỗi lỗi, viết test thất bại trước, sửa và chạy lại trên DB tạm hoặc dịch vụ giả.

## Giai đoạn 1 · Chặn các lỗi P1

### P1-01 · Vẫn đăng theo lịch cũ khi sửa giữa lượt (M)

Phạm vi `backend/modules/chat-hub/domain/post-scheduler.mts`. Có thể làm độc lập. Kiểm tra phiên bản, hạn và đích trong mỗi lần nhận gửi. Tách kết quả lần cũ khỏi bản đang sửa.

Nghiệm thu khi đạt kịch bản sau. Khi A chờ, thử chuyển về nháp, dời lịch, bỏ B và hủy hẳn. Chỉ A được gọi. Mọi thay đổi của người dùng được giữ nguyên.

### P1-02 · Úp bài lặp giữa hai giờ gần nhau (M)

Phạm vi `backend/modules/social/social/marketing.ts`. Có thể làm độc lập. Lưu từng lượt theo lịch, ngày và giờ. Nhận lượt cùng thao tác xếp hàng bền.

Nghiệm thu khi đạt kịch bản sau. Dùng đồng hồ giả từ 08:00 tới 08:25 với hai mốc cách 5 phút, kể cả restart chỉ gửi hai lần.

### P1-03 · Đã xóa lịch vẫn có thể bình luận (M)

Phạm vi `backend/modules/social/social/marketing-bumps.ts`. Có thể làm độc lập. Đưa ID và phiên bản vào hàng đợi. Đọc lại trạng thái và đối chiếu tài khoản khi nhận việc.

Nghiệm thu khi đạt kịch bản sau. Giữ khóa A, xếp lịch rồi xóa hoặc đổi sang B, thả khóa và xác nhận không gửi.

### P1-04 · Kịch bản vừa sửa bị AI ghi đè (M)

Phạm vi `frontend/src/features/video-studio/create/generation-workflows.ts`. Có thể làm độc lập. Gắn yêu cầu với dự án và phiên bản nháp. Cho xem kết quả riêng khi có xung đột.

Nghiệm thu khi đạt kịch bản sau. Hoãn Promise, sửa nội dung hoặc chuyển dự án, trả kết quả và kiểm tra nháp không đổi.

### P1-05 · Một tin lỗi làm chậm cả lô đã nhận (S)

Phạm vi `backend/modules/chat-hub/domain/incoming.mts`. Có thể làm độc lập. Bắt lỗi từng sự kiện, ghi nhận và thử lại có giới hạn, giữ thứ tự trong cùng hội thoại.

Nghiệm thu khi đạt kịch bản sau. Cho tin đầu lỗi trước onSaved, tin thuộc hội thoại khác vẫn vào hộp thư, chỉ hàng lỗi còn lại.

### P1-06 · Render có thể làm dừng máy chủ chung (S)

Phạm vi `backend/modules/video-studio/service.mts`. Có thể làm độc lập. Dùng một hàm kết thúc chạy đúng một lần cho error, close và lỗi khởi tạo.

Nghiệm thu khi đạt kịch bản sau. Giả lập error rồi close, việc lỗi một lần, việc sau chạy một lần và HTTP còn hoạt động.

## Giai đoạn 2 · Toàn vẹn dữ liệu và vòng đời

### P2-07 · ERP không chốt bài đã có đủ ID (S)

Phạm vi `backend/modules/chat-hub/domain/post-scheduler.mts`. Sau P1-01. Đối soát trạng thái cuối độc lập với số kết quả thay đổi.

Nghiệm thu khi đạt kịch bản sau. Nạp bài tới hạn đủ ID, chạy hai nhịp, da-dang và không gọi publish.

### P2-08 · Gia hạn Threads ghi đè thay đổi tài khoản (S)

Phạm vi `backend/modules/chat-hub/domain/post-scheduler.mts`. Có thể làm độc lập. Đọc cấu hình mới, chỉ cập nhật tài khoản còn tồn tại và chưa đổi token.

Nghiệm thu khi đạt kịch bản sau. Hoãn refresh, gỡ tài khoản rồi hoàn tất, tài khoản không trở lại.

### P2-09 · Hạn mức úp bài không độc lập với lịch (M)

Phạm vi `backend/modules/social/social/marketing-bumps.ts`. Sau P1-02 và P1-03. Lưu bộ đếm ngày riêng, giữ chỗ nguyên tử và đối soát khi hoàn thành.

Nghiệm thu khi đạt kịch bản sau. Đặt trần 1, chạy song song hai tài khoản giả rồi xóa lịch thành công, tổng vẫn là 1.

### P2-12 · Có thể khởi động render mới khi đang thoát (M)

Phạm vi `backend/modules/video-studio/video-studio.module.mts`. Sau P1-06. Đặt cờ dừng trước kill, chờ tiến trình kết thúc và xử lý rõ việc chờ.

Nghiệm thu khi đạt kịch bản sau. A chạy B chờ, dừng rồi phát close, không spawn B.

### P2-13 · Lỗi giữa lô vẫn để lại việc render (M)

Phạm vi `backend/modules/video-studio/controllers/render.controller.mts`. Có thể làm độc lập. Chuẩn bị đủ file rồi mới công bố cả lô, dọn file của lần thất bại.

Nghiệm thu khi đạt kịch bản sau. Cho lần ghi thứ hai lỗi rồi retry, mỗi biến thể có đúng một việc.

### P2-15 · Hạ xuống P3 · Hủy render chờ để lại file mô tả (S)

Phạm vi `backend/modules/video-studio/controllers/core.controller.mts`. Sau P2-13. Dọn file riêng của việc khi hủy thành công, chịu được hủy lặp.

Nghiệm thu khi đạt kịch bản sau. A chạy B chờ, hủy B hai lần, chỉ spec của B biến mất.

## Giai đoạn 3 · Tích hợp và trải nghiệm

### P2-17 · Lỗi công cụ kiểm tra video (M)

Độc lập. Trong orchestration/results.mts và test/video-jobs.test.mts, phân biệt lỗi công cụ với lỗi media. Nghiệm thu khi giữ nguyên video hợp lệ nếu công cụ chết, vẫn loại HTML giả và không gửi thêm yêu cầu AI.

### P2-10 · Hai job có thể dùng chung tài khoản (M)

Phạm vi `backend/modules/social/queue/jobs.ts`. Có thể làm độc lập. Đăng ký bộ lấy tài khoản theo refOf và dùng chung đường nhận việc cho chạy tay.

Nghiệm thu khi đạt kịch bản sau. Khóa A, xếp J(A,B) và K(C), chỉ K được chạy, kể cả khi gọi tay.

### P2-11 · Desktop thoát khi một module phụ lỗi (M)

Phạm vi `desktop/main.cjs`. Có thể làm độc lập. Phân biệt lõi sẵn sàng với trạng thái từng module, kiểm tra PID khi tự khởi động và báo phần lỗi.

Nghiệm thu khi đạt kịch bản sau. Giả lập Social sẵn sàng, Studio lỗi. Cả hai kiểu khởi động đều cho dùng Social, sai PID vẫn bị từ chối.

### P3-16 · Số việc phía trước có thể âm (XS)

Phạm vi `backend/modules/video-studio/controllers/render.controller.mts`. Có thể làm độc lập. Tính số đang chạy cộng số chờ trước khi thêm.

Nghiệm thu khi đạt kịch bản sau. Xếp ba việc khi ban đầu rỗng, lần lượt nhận 0, 1, 2.

## Giai đoạn 4 · Hiệu năng

### P2-14 · Đo độ trễ khi cắt ảnh, chưa tính lỗi

Phạm vi `backend/modules/video-studio/controllers/storyboard.controller.mts`. Đo p95 HTTP khi không cắt và khi cắt các ảnh 3×3, 4×4, 5×5 đại diện. Chọn ngưỡng chấp nhận trước khi đánh giá. Nếu cần, chạy bất đồng bộ có giới hạn đồng thời, timeout và dọn file.

Nếu thay đổi, giả lập công cụ treo, health vẫn phản hồi trước khi timeout và tiến trình được dọn.

## Giai đoạn 5 · Kiến trúc và bảo trì

A-17 · P2 · M. Sau P1-06, P2-12 và P2-15, xem xét gom thao tác kết thúc render trong service.mts và core.controller.mts. Chỉ tách khi test chứng minh các đường thoát cùng giải phóng tài nguyên đúng một lần. Giữ nguyên hợp đồng HTTP.

## Giai đoạn 6 · Kiểm thử và phát hành

### P2-18 · Chỉ kiểm tra phát hành, không yêu cầu sửa mã

Dùng cùng một bản nguồn để build và đóng gói. Chạy kiểm tra sẵn có trong `test/release-package.mts`. Chỉ mở lại lỗi đóng gói nếu HTML stage hoặc win-unpacked lệch bản build tương ứng.

A-18 · P1 · M. Sau các bản sửa, thêm kịch bản trên vào test/, chạy npm test và npm run test:e2e. Build bộ cài mới với npm run desktop:dist trong bản sao sạch, chạy npm run verify:release và npm run test:desktop:e2e với profile tạm. Chỉ đề xuất phát hành khi không còn P1, đã kiểm chứng khôi phục dữ liệu, không còn tiến trình con khi thoát và đã quyết định xử lý từng P2.
