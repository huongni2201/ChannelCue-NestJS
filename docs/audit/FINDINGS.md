# Kết quả kiểm chứng 18 phát hiện

> **Bản cũ, chỉ để tra cứu.** Viết ngày 24/12/2026 cho HEAD `5c1cd76`. Đến 30/12/2026 cả 16 lỗi đã được xử lý trong mã, xem [bảng trạng thái](PROJECT_AUDIT.md#trạng-thái-ngày-30122026). Đường dẫn và số dòng bên dưới có thể không còn đúng.

Ngày 24/12/2026 · [Tổng quan](PROJECT_AUDIT.md) · [Kế hoạch](REMEDIATION_PLAN.md)

**16 lỗi cần sửa, 1 rủi ro cần đo và 1 mục kiểm tra phát hành.** ID giữ theo báo cáo đầu. Mức sau kiểm chứng ghi ngay dưới tiêu đề. [Phương pháp và giới hạn](REVIEW_COVERAGE.md).

Các đường dẫn tính từ gốc repo. Tái hiện dùng dữ liệu giả, không xác nhận đã có sự cố ngoài thực tế. Mức tin cậy áp dụng cho cơ chế lỗi, tần suất thực tế chưa đo.

## P1-01 · Vẫn đăng theo lịch cũ khi sửa giữa lượt

Mức hiện tại P1 · Tái hiện có kiểm soát · M

`backend/modules/chat-hub/domain/post-scheduler.mts:54–79,89–101`

Khi kênh A đang gửi, lần lượt ghi lại qua ERP với `tt=nhap`, dời giờ sang tương lai hoặc chỉ bỏ B. Cả ba lần vẫn gọi A và B bằng nội dung cũ rồi ghi `da-dang`. Danh sách đích và điều kiện đến hạn chỉ tính một lần. Đối chứng với `tt=huy` chỉ gọi A và giữ `huy`. Ca thử dùng đường ghi ERP, chưa xác nhận nút thao tác trên bảng bên ngoài.

**Đề xuất.** Kiểm tra phiên bản, hạn và đích trong mỗi lần nhận gửi. Tách kết quả lần cũ khỏi bản đang sửa.

**Kiểm chứng và hồi quy.** Trong lúc gửi A, thử từng trường hợp chuyển về nháp, dời lịch, bỏ B và hủy hẳn. Chỉ A được gọi và mỗi thay đổi phải được giữ nguyên.

## P1-02 · Úp bài lặp giữa hai giờ gần nhau

Mức hiện tại P1 · Tái hiện có kiểm soát · M

`backend/modules/social/social/marketing.ts:26–37,54–56` → `backend/modules/social/social/marketing-shared.ts:39–43`

`lastSlot` chỉ giữ giờ gần nhất. Với lịch 08:00 và 08:05 cùng nằm trong cửa sổ 20 phút, đồng hồ giả và hàng đợi thực cho sáu lần gọi trình duyệt giả xen kẽ hai mốc. Lần thứ bảy bị chặn ở hạn mức mặc định 6 lượt/giờ của tài khoản thử. Tốc độ còn tùy hàng chờ và thời gian xử lý. Số bình luận tồn tại cũng phụ thuộc tùy chọn xóa bình luận cũ.

**Đề xuất.** Lưu từng lượt theo lịch, ngày và giờ. Nhận lượt cùng thao tác xếp hàng bền.

**Kiểm chứng và hồi quy.** Dùng đồng hồ giả từ 08:00 tới 08:25 với hai mốc cách 5 phút, kể cả restart chỉ gửi hai lần.

## P1-03 · Đã xóa lịch vẫn có thể bình luận

Mức hiện tại P1 · Tái hiện có kiểm soát · M

`backend/modules/social/social/marketing-bumps.ts:42–74` → `backend/modules/social/social/marketing.ts:36` → `backend/modules/social/social/publisher.ts:190–203`

Giữ A bận rồi xếp lịch tự động. Khi giải phóng A, xóa hoặc tắt lịch vẫn dẫn đến gọi A. Đổi A sang B khiến tác vụ giữ khóa A lại gọi B. Xóa chỉ lọc mảng, còn sửa thay đổi trực tiếp đối tượng mà hàng chờ đang giữ. Giữ riêng khả năng chủ động chạy tay lịch đang tắt.

**Đề xuất.** Đưa ID và phiên bản vào hàng đợi. Đọc lại trạng thái và đối chiếu tài khoản khi nhận việc.

**Kiểm chứng và hồi quy.** Giữ khóa A, xếp lịch rồi xóa hoặc đổi sang B, thả khóa và xác nhận không gửi.

## P1-04 · Kịch bản vừa sửa bị AI ghi đè

Mức hiện tại P1 · Tái hiện có kiểm soát · M

`frontend/src/features/video-studio/create/generation-workflows.ts:47–62` → `frontend/src/features/video-studio/create/source-script.tsx:18–34`

Trong lúc HTTP giả chờ, sửa `scriptBody` thành `manual`. Kết quả thành công ghi đè thành `ai` qua `patchDraft`, trường chủ đề khác vẫn còn. Đối chứng khi yêu cầu thất bại giữ `manual`. Đã kiểm workflow và hàm cập nhật từ hook, chưa thử chuyển dự án trên giao diện.

**Đề xuất.** Gắn yêu cầu với dự án và phiên bản nháp. Cho xem kết quả riêng khi có xung đột.

**Kiểm chứng và hồi quy.** Hoãn Promise, sửa nội dung hoặc chuyển dự án, trả kết quả và kiểm tra nháp không đổi.

## P1-05 · Một tin lỗi làm chậm cả lô đã nhận

Mức hiện tại P1 · Tái hiện có kiểm soát · S

`backend/modules/chat-hub/domain/incoming.mts:26–39` → `backend/modules/chat-hub/http/controllers/webhooks.controller.mts:26–28` → `backend/modules/chat-hub/bootstrap.mts:139`

Facebook nhận hai tin của hai liên hệ. Khi xử lý A ném lỗi trước `onQueued`, chỉ A được thử, hai hàng vẫn còn trong SQLite. Chạy lại `pending()` với handler hoạt động xử lý cả A và B, còn 0 hàng. Webhook đã trả 200 trước khi xử lý. Lỗi gây chậm, chưa có bằng chứng mất vĩnh viễn.

**Đề xuất.** Bắt lỗi từng sự kiện, ghi nhận và thử lại có giới hạn, giữ thứ tự trong cùng hội thoại.

**Kiểm chứng và hồi quy.** Cho tin đầu lỗi trước onSaved, tin thuộc hội thoại khác vẫn vào hộp thư, chỉ hàng lỗi còn lại.

## P1-06 · Render có thể làm dừng máy chủ chung

Mức hiện tại P1 · Tái hiện có kiểm soát · S

`backend/modules/video-studio/service.mts:281–299` → `backend/server.ts:40–46`

Thử tạo tiến trình Node với thư mục làm việc không tồn tại. Controller đã trả 200, sự kiện `error` thiếu listener đi vào `uncaughtException`, hàm thoát giả ghi nhận mã 1. Điều kiện hiếm, phạm vi ảnh hưởng gồm cả máy chủ. Tiến trình khởi động được rồi thoát mã khác 0 đã có nhánh `close` xử lý.

**Đề xuất.** Dùng một hàm kết thúc chạy đúng một lần cho error, close và lỗi khởi tạo.

**Kiểm chứng và hồi quy.** Giả lập error rồi close, việc lỗi một lần, việc sau chạy một lần và HTTP còn hoạt động.

## P2-07 · ERP không chốt bài đã có đủ ID

Mức hiện tại P2 · Tái hiện có kiểm soát · S

`backend/modules/chat-hub/domain/post-scheduler.mts:89–101`

Chèn lỗi ghi cuối sau khi lưu đủ hai ID. Sau hai nhịp nữa, `duePosts` vẫn chọn bài `duyet`, `changedKeys` rỗng nên không chốt. Tổng cộng chỉ gọi A và B một lần mỗi kênh. Lỗi ở trạng thái, chưa thấy đăng trùng.

**Đề xuất.** Đối soát trạng thái cuối độc lập với số kết quả thay đổi.

**Kiểm chứng và hồi quy.** Nạp bài tới hạn đủ ID, chạy hai nhịp, da-dang và không gọi publish.

## P2-08 · Gia hạn Threads ghi đè thay đổi tài khoản

Mức hiện tại P2 · Tái hiện có kiểm soát · S

`backend/modules/chat-hub/domain/post-scheduler.mts:33–41` → `backend/modules/chat-hub/config.mts:100–105`

Hoãn phản hồi gia hạn Threads, gỡ tài khoản qua `remove`, danh sách giảm về 0. Trả phản hồi thành công làm danh sách trở lại 1 vì `patchConfig` ghi toàn bộ `dangBai` cũ. Cần đối chiếu tài khoản hiện tại trước khi cập nhật.

**Đề xuất.** Đọc cấu hình mới, chỉ cập nhật tài khoản còn tồn tại và chưa đổi token.

**Kiểm chứng và hồi quy.** Hoãn refresh, gỡ tài khoản rồi hoàn tất, tài khoản không trở lại.

## P2-09 · Hạn mức úp bài không độc lập với lịch

Mức hiện tại P2 · Tái hiện có kiểm soát · M

`backend/modules/social/social/marketing-bumps.ts:12–14,53–55,63–73`

Với trần chung 1 và hai tài khoản giả, chạy song song cho hai lần gọi và bộ đếm 2. Chạy lần lượt rồi xóa lịch A trước khi chạy B cho hai lần gọi nhưng bộ đếm 1. Lịch sử bị xóa cùng lịch và không có bước giữ chỗ khi thao tác đang chạy.

**Đề xuất.** Lưu bộ đếm ngày riêng, giữ chỗ nguyên tử và đối soát khi hoàn thành.

**Kiểm chứng và hồi quy.** Đặt trần 1, chạy song song hai tài khoản giả rồi xóa lịch thành công, tổng vẫn là 1.

## P2-10 · Hai job có thể dùng chung tài khoản

Mức hiện tại P2 · Tái hiện có kiểm soát · M

`backend/modules/social/queue/jobs.ts:82–96,143,217–221` → `backend/modules/social/queue/task-queue.ts:148–154` → `backend/modules/social/http/routes/jobs.ts:43`

Giữ khóa SQLite của A. Hai `job.run` khác ID cùng nhận danh sách khóa rỗng và đều tới hàm `runOp` giả trước khi thả chốt. Tác vụ đối chứng có `accountId=A` bị chặn đúng. `job.run` chỉ có `refOf`, cờ `running` chỉ bảo vệ cùng job. Chạy tay cũng gọi thẳng `runJob`. Chưa kết luận có bài đăng thật bị lặp.

**Đề xuất.** Đăng ký bộ lấy tài khoản theo refOf và dùng chung đường nhận việc cho chạy tay.

**Kiểm chứng và hồi quy.** Khóa A, xếp J(A,B) và K(C), chỉ K được chạy, kể cả khi gọi tay.

## P2-11 · Desktop thoát khi một module phụ lỗi

Mức hiện tại P2 · Tái hiện có kiểm soát · M

`desktop/main.cjs:53–64,215–220` → `backend/modules/social/app.ts:22–24`

Giả lập lõi sẵn sàng, Studio lỗi khiến `dashboardHealth` trả `ok=false`. Với đúng PID, nhánh tự mở backend đợi 60 giây theo đồng hồ giả, báo lỗi, dừng backend và thoát. Cùng trạng thái đó ở máy chủ có sẵn lại mở cửa sổ. Khi tất cả module sẵn sàng, PID đúng cho mở và PID sai bị chặn. Cần giữ kiểm tra PID và trạng thái lõi.

**Đề xuất.** Phân biệt lõi sẵn sàng với trạng thái từng module, kiểm tra PID khi tự khởi động và báo phần lỗi.

**Kiểm chứng và hồi quy.** Giả lập Social sẵn sàng, Studio lỗi. Cả hai kiểu khởi động đều cho dùng Social, sai PID vẫn bị từ chối.

## P2-12 · Có thể khởi động render mới khi đang thoát

Mức hiện tại P2 · Tái hiện có kiểm soát · M

`backend/modules/video-studio/video-studio.module.mts:28–31` → `backend/modules/video-studio/service.mts:289–299`

Gọi `stop()` rồi phát `close` của A trong khi còn việc chờ. `runNext` chuyển việc tiếp theo sang `dang-chay` vì không kiểm tra cờ dừng. Đã tái hiện khởi động việc ngoài ý muốn, chưa chứng minh tiến trình con sống sau khi ứng dụng thoát.

**Đề xuất.** Đặt cờ dừng trước kill, chờ tiến trình kết thúc và xử lý rõ việc chờ.

**Kiểm chứng và hồi quy.** A chạy B chờ, dừng rồi phát close, không spawn B.

## P2-13 · Lỗi giữa lô vẫn để lại việc render

Mức hiện tại P2 · Tái hiện có kiểm soát · M

`backend/modules/video-studio/controllers/render.controller.mts:67–87`

Cho lần ghi file thứ hai của lô hai biến thể thất bại. Controller trả 500 nhưng vẫn còn một việc trong queue. Thử lại cùng hai biến thể tạo tổng ba việc và việc cũ chạy đầu. Nguyên nhân là mỗi vòng vừa ghi file vừa đưa việc vào queue.

**Đề xuất.** Chuẩn bị đủ file rồi mới công bố cả lô, dọn file của lần thất bại.

**Kiểm chứng và hồi quy.** Cho lần ghi thứ hai lỗi rồi retry, mỗi biến thể có đúng một việc.

## P2-14 · Cắt ảnh đồng bộ cần đo độ trễ

Rủi ro hiệu năng · Chưa xếp mức lỗi

`backend/modules/video-studio/controllers/storyboard.controller.mts:220,325` → `backend/modules/video-studio/service.mts:271–273`

`execFileSync` chạy trên luồng phục vụ HTTP, không đặt timeout. Với FFmpeg giả chặn 80 ms, timer đặt 0 ms chạy sau khoảng 89 ms. Đây là phép thử cơ chế chặn có chủ ý. Chưa có số đo tải thực hoặc ngưỡng trễ bị vi phạm để kết luận sự cố hiệu năng.

**Đề xuất.** Đo độ trễ HTTP khi cắt ảnh đại diện và khi không cắt. Nếu vượt ngưỡng chấp nhận, xem xét chạy bất đồng bộ có giới hạn đồng thời, timeout và dọn file.

**Kiểm chứng và hồi quy.** Giả lập công cụ treo, health vẫn phản hồi trước khi timeout và tiến trình được dọn.

## P2-15 · Hủy render chờ để lại file mô tả

Mức hiện tại P3 · Tái hiện có kiểm soát · S

`backend/modules/video-studio/controllers/core.controller.mts:85–91` → `backend/modules/video-studio/controllers/render.controller.mts:102–106` → `backend/modules/video-studio/render-storyboard.mts:175`

Khi A đang chạy, hủy B còn chờ cho trạng thái `da-dung` nhưng `.spec` của B còn trong hệ thống tệp giả. Worker dọn file sau khi chạy thành công. Dọn `public/jobs` không bao gồm thư mục dự án chứa `.spec`. Hạ mức vì mới xác nhận tệp sót, chưa có số đo tăng dung lượng đáng kể.

**Đề xuất.** Dọn file riêng của việc khi hủy thành công, chịu được hủy lặp.

**Kiểm chứng và hồi quy.** A chạy B chờ, hủy B hai lần, chỉ spec của B biến mất.

## P2-17 · Công cụ kiểm tra bị lỗi nhưng video bị coi là hỏng

Mức hiện tại P2 · Tái hiện có kiểm soát · M

`backend/modules/video-studio/orchestration/results.mts:18–32,69–76` → `test/video-jobs.test.mts:259–268`

Cờ `VIDEO_ORCHESTRATION=1`. Cùng mẫu MP4 im lặng giải mã tốt, SHA-256 bắt đầu `ccfda5412a00`. Trong sandbox, CLI trả 3221225477 và `probeVideo` trả `null`. Ngoài sandbox, hàm đọc đúng 1 giây, 160×90. Với lưu trữ giả, mã lỗi số dẫn đến `bad_file` và xóa tệp tạm. Quá hạn hoặc thiếu chương trình trả `unrunnable` và giữ tệp. Chỉ xác nhận nhầm lẫn khi công cụ chết với mã số, chưa đo tần suất trên máy khách.

**Đề xuất và hồi quy.** Phân biệt lỗi công cụ với dữ liệu bị từ chối, giữ tệp chưa xác định ở trạng thái chờ kiểm tra. Mô phỏng CLI khởi động được nhưng công cụ chết khi đọc video hợp lệ, kiểm tra còn nguyên byte và không gọi lại AI. Tệp HTML giả vẫn phải bị loại.

## P2-18 · Loại khỏi danh sách lỗi mã nguồn

Kiểm tra trước phát hành · Không tính lỗi

`test/release-package.mts:8–15` → `frontend/build/index.html`

HTML trong stage và win-unpacked cùng tiền tố SHA-256 `E63FBA1CAB9E`. HTML trong cây làm việc đổi từ `B4546072E3AE` sang `DA4A5565C2F3` trong lúc kiểm tra. Không có bằng chứng các bản được tạo từ cùng lần build. So sánh byte sẽ thất bại với các bản khác nhau, đúng mục đích kiểm tra. Lỗi cấp phát bộ nhớ ở lần verify trước chưa được quy cho nguồn nào. Loại khỏi danh sách lỗi sản phẩm.

**Kiểm tra khi phát hành.** Build và đóng gói từ cùng một bản nguồn cố định, chạy lại `npm run verify:release` và so sánh ba tệp. Chỉ mở lỗi đóng gói khi có sai khác tái lập trong cùng quy trình.

## P3-16 · Số việc phía trước có thể âm

Mức hiện tại P3 · Tái hiện có kiểm soát · XS

`backend/modules/video-studio/controllers/render.controller.mts:106–108` → `backend/modules/video-studio/service.mts:282–286` → `frontend/src/features/video-studio/create/use-export.ts:120–123`

Xếp ba việc khi ban đầu rỗng, giữ việc đầu đang chạy. API trả `truoc` lần lượt −1, 0, 1 do lấy `queue.length - 1` sau khi `runNext` đã lấy việc đầu. UI coi −1 là giá trị đúng và bỏ qua 0. Số đúng là 0, 1, 2.

**Đề xuất.** Tính số đang chạy cộng số chờ trước khi thêm.

**Kiểm chứng và hồi quy.** Xếp ba việc khi ban đầu rỗng, lần lượt nhận 0, 1, 2.
