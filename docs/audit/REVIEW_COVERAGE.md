# Phạm vi và bằng chứng

> **Bản cũ, chỉ để tra cứu.** Viết ngày 24/12/2026 cho HEAD `5c1cd76`. Đến 30/12/2026 cả 16 lỗi đã được xử lý trong mã, xem [bảng trạng thái](PROJECT_AUDIT.md#trạng-thái-ngày-30122026). Đường dẫn và số dòng bên dưới có thể không còn đúng.

Ngày 24/12/2026 · [Tổng quan](PROJECT_AUDIT.md) · [Phát hiện](FINDINGS.md)

## Kiểm chứng lại 18 mục · 24/12/2026

HEAD `5c1cd76` với thay đổi cục bộ. Đã dùng CodeGraph rồi đối chiếu tệp dưới đường dẫn nguồn ở gốc, loại bản sao .cc-review-7341 khỏi phân tích. Khi bắt đầu có 64 tệp tracked thay đổi, sau đó là 68. Ghi nhận thay đổi đồng thời ở Javis, điều hướng, test và HTML build. Không dùng bundle hoặc dist cũ để suy ra hành vi nguồn. Không sửa mã nguồn hay test. Chỉ cập nhật bốn tài liệu kiểm toán.

|Phạm vi|Phương pháp và đối chứng|
|---|---|
|P1-01, P1-05, P2-07, P2-08|Node 26, các hàm hiện hành, SQLite trong bộ nhớ, bảng ERP và migration 003, 009, giao dịch BEGIN IMMEDIATE. Nạp TypeScript trong bộ nhớ, chuyển cú pháp tham số constructor của repository sang dạng tương đương. Giả kênh gửi, API Threads, luồng phản hồi. Đối chiếu nháp với hủy hẳn, lỗi ghi cuối với hai lượt chạy lại, tin bị giữ với lần phát lại.|
|P1-02, P1-03, P2-09|Đồng hồ giả, hàm tick, lưu lịch, xếp hàng, xử lý và kiểm tra hạn mức từ nguồn. Giả kho dữ liệu và trình duyệt. Giữ một tài khoản bận, thay đổi lịch rồi nhả. Thử hạn mức 1 cả tuần tự và song song.|
|P2-10|SQLite trong bộ nhớ với bảng nhiệm vụ và khóa từ 001, bộ điều hợp DB thử, chặn runOp giả. So sánh hai job cùng A với tác vụ khai báo A khi khóa đã có hiệu lực.|
|P1-04|Chạy workflow và hàm cập nhật nháp bằng Promise điều khiển được, thử thành công và lỗi. `node --test test/studio-generation-workflows.test.mts` đạt 8/8, không bỏ qua.|
|P1-06, P2-12, P2-13, P2-15, P3-16|Node chạy hàm từ controller, service và lifecycle trong bộ nhớ. Giả ngữ cảnh HTTP, hàng đợi, hệ thống tệp, tín hiệu tiến trình và hàm thoát. Thử riêng lỗi spawn thật với thư mục làm việc không tồn tại. Không dừng máy chủ thật.|
|P2-11|Chạy dashboardHealth và nhánh quyết định khởi động của Desktop với đồng hồ, máy chủ và thao tác Electron giả. Thử PID đúng, sai và máy chủ đã mở.|
|P2-14|Chỉ mô phỏng độ trễ đồng bộ, chưa benchmark FFmpeg trên dữ liệu đại diện.|
|P2-17|Chạy probeVideo từ nguồn với CLI thực ở hai môi trường. FFmpeg tạo và giải mã mẫu đen 1 giây, không âm thanh, 2.270 byte trong thư mục tạm. Đối chiếu cùng tiền tố SHA-256. Mô phỏng riêng saveResultFile với tệp trong bộ nhớ để kiểm tra nhánh xóa, giữ, timeout và lỗi khởi động.|
|P2-18|Dùng Get-FileHash cho HTML gốc, stage và win-unpacked rồi đối chiếu test/release-package.mts. Không đóng gói lại hay ghi đè đầu ra có sẵn.|

Các thử nghiệm bổ sung dùng lệnh Node trực tiếp và mã nguồn nạp vào bộ nhớ. Không thêm test hồi quy vào repo. Không sử dụng tài khoản thật, không đăng bài hoặc gọi nhà cung cấp AI. Chưa chạy lại toàn bộ npm test, E2E hoặc Electron trong lượt này. Không diễn giải số lần gọi hàm giả thành số hành động xảy ra ngoài thực tế.

## Lượt review đầu · Bản mã và cách kiểm

Windows, Node v26.13.0, HEAD 5c1cd76, 49 tệp thay đổi chưa stage và bốn nguồn mới gồm bump.tsx, rotate.tsx, rotation-editor.tsx, shared/ai-video-provider.ts. Đã xem git status --short, git diff theo phạm vi, git diff --cached trống. Dùng CodeGraph trước khi định vị mã, đối chiếu trực tiếp nguồn và thay đổi cục bộ. Đọc hướng dẫn theo tầng và đối chiếu docs/architecture.md, tài liệu Botcake, agy và danh mục kế hoạch Sheet. Các đề xuất trong kế hoạch không phải bằng chứng tính năng đã phát hành.

Bản sao dùng git ls-files -co --exclude-standard trước khi tạo báo cáo, không lấy DB và .env bị bỏ qua. Dùng node_modules cấp cha và chép riêng zca-js để khớp paths trong tsconfig.json. Thử nghiệm đầu ở thư mục tạm không tạo được junction, bản lồng ban đầu thiếu đường dẫn kiểu zca-js. Sau khi bổ sung phụ thuộc trong bản sao, typecheck và build qua. Không sửa nguồn gốc. Thư mục .cc-review-7341/ còn trong Git dưới dạng chưa theo dõi, khoảng 10,4 MB gồm bản sao, build và log. Cơ chế duyệt tự động từ chối xóa đệ quy theo yêu cầu giữ tệp. Không đưa bản sao vào commit hoặc gói phát hành.

## Bản đồ kiểm tra

|Luồng|Bằng chứng và giới hạn|
|---|---|
|Dashboard React, Vite → HTTP → NestJS|shared/nav.ts và registry.tsx, các form marketing, workflow kịch bản, export và smoke trên Chrome. Chưa kiểm hết mọi tab, bàn phím, độ tương phản hoặc trình đọc màn hình.|
|server.ts → app.module.ts → lifecycle|Máy chủ 127.0.0.1, denyForwardedRequest và cors trước route, trạng thái từng module. Đã đọc cấu hình sandbox, contextIsolation và nodeIntegration của Electron, ký webhook Facebook và cách lưu cấu hình. Chưa rà đủ mọi log, quyền hoặc bí mật.|
|Social → scheduler → worker|Đọc đường nhận việc SQLite, job.run, post.publish, queue trình duyệt, lịch úp, rotation, approval và một phần provider agy. Chưa chạy mạng xã hội, kiểm hết từng kênh, phân tích hoặc luồng Google Sheet thật.|
|Chat Hub → incoming_events → reply engine|Facebook, Telegram, cấu hình, CRM, ERP, dữ liệu demo và lịch đăng nhiều kênh. Test ERP và batch mô phỏng. Chưa xác minh toàn bộ bot, tìm kiếm và đồng bộ kênh thực.|
|Video Studio → provider → file → render|Kịch bản, storyboard, hàng đợi AI có cờ bật, controller render, worker và dừng. Không gọi AI trả phí hoặc dựng dự án người dùng.|
|SQLite, lưu trữ và phục hồi|Suite có test migration DB cũ, chạy song song, backup khi khóa, phát hiện sửa bản sao và rollback. Chưa chạy trên DB người dùng, chưa đo plan từng truy vấn.|
|Desktop → tiến trình con → backup CLI|Đọc main.cjs, lifecycle, kiểm tra hiện vật stage và win-unpacked. Chưa đóng gói mới, chạy bộ cài hoặc kiểm thử nâng cấp.|
|Chất lượng mã|Quét TODO, FIXME, HACK trong nguồn TS/TSX/MTS backend, frontend/src và shared không thấy kết quả. Có kiểu any tại incoming.mts và marketing-bumps.ts. Chưa xác minh toàn bộ dead code, phụ thuộc vòng hay tính cần thiết của từng package.|

Đây là review theo luồng xuyên các tầng, không phải kiểm từng dòng của 627 tệp trong năm cây nguồn và test. Không có số đo coverage dòng. Các công cụ phụ, tour-data và tài nguyên nhị phân chưa được review sâu.

## Lệnh và kết quả

|Kiểm tra|Kết quả|
|---|---|
|npm ls --depth=0|Mã thoát 0 ở gốc. Không đánh giá toàn bộ chuỗi phụ thuộc.|
|npm run typecheck|Qua tại gốc.|
|npm test trong bản sao|Typecheck, npm run build và npm run build:web qua. Trong sandbox, 720 đạt, 9 lỗi, 0 bỏ qua. Một timeout agy, một ffprobe và bảy video-jobs.|
|ffprobe.exe -version của Remotion|Trong sandbox mã -1073741819, ngoài sandbox n7.1 mã 0.|
|node --test test/ffprobe.test.mts test/agy.test.mts test/video-jobs.test.mts|Ngoài sandbox trên cùng bản build, 33/33 đạt.|
|node --test test/*.test.mts|Ngoài sandbox, 729 đạt, 0 lỗi, 0 bỏ qua trong 22,07 giây. Không cộng lượt 33 hoặc lượt thử có bộ lọc chỉ báo 111 tệp.|
|npm run test:e2e|Đạt dashboard mobile, trạng thái và phản hồi muộn, kết nối QR, CRM và sản phẩm. Test server E2E 1/1 đạt.|
|npm run verify:release|Chạy với hiện vật có sẵn, dừng vì Array buffer allocation failed. Get-FileHash xác nhận sai khác HTML, xem P2-18. Chưa xác minh bộ cài.|
|Lint, desktop:dist, test:desktop:e2e|Không có script lint ở gốc. Không build đè stage và dist có sẵn. Chưa chạy Electron với gói mới khớp bản mã.|

## Thử nghiệm bổ sung và giới hạn tải

- Dùng Node chạy scheduler ERP và incoming từ nguồn hiện tại trong bộ nhớ với ERP và handler giả. Quan sát A và B cùng bị gọi sau sửa, trạng thái không chốt khi đủ ID, và chỉ handler đầu của lô chạy khi gặp lỗi.
- Dùng Node chạy hàm tick của marketing.ts với đồng hồ giả và queue tức thời. Quan sát bốn lần gọi cho hai mốc, không mở Facebook.
- Import generateScript với Promise điều khiển được. Thay manual trong khi chờ rồi nhận ai. Đây là kiểm tra workflow, chưa thao tác UI thật cho ca này.
- Chưa đo tải 10× và 100×. Với số lịch và số giờ mỗi lịch cùng phân bố, số lượt so sánh trong tick tăng theo số lịch. bumpsToday quét lịch sử tối đa 200 mục mỗi lịch. Chặn đồng bộ khi xử lý ảnh còn ảnh hưởng các module chung event loop. Nên đo p95 health, thời gian chờ, RAM và dung lượng tạm trên ba bộ fixture có cùng phân bố, tách số đo khỏi dự báo.
