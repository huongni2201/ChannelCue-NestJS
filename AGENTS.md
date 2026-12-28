# ChannelCue — hướng dẫn làm việc trong repo

Áp dụng cho toàn repo. Đọc quy tắc ở thư mục cha rồi đến thư mục con liên quan, kể cả khi chỉ review. Nếu một thay đổi đi qua nhiều tầng, kiểm tra từng tầng. Các yêu cầu dưới đây là tiêu chí cho thay đổi mới, không mặc định mã hiện tại đã đáp ứng hết.

## Chọn tài liệu theo công việc

| Khi đụng tới | Đọc thêm |
| --- | --- |
| Luồng HTTP, lưu trữ, tiến trình nền, migration | [Backend](backend/AGENTS.md) và [kiến trúc](docs/architecture.md) |
| Chat, bot, CRM, ERP hoặc cấu hình Chat Hub | [Chat Hub](backend/modules/chat-hub/AGENTS.md) |
| Tài khoản, lịch đăng, queue, phân tích mạng xã hội | [Social](backend/modules/social/AGENTS.md) |
| AI tạo nội dung, tài nguyên và render video | [Video Studio](backend/modules/video-studio/AGENTS.md) |
| Hội đồng AI đánh giá bài trước khi vào Chờ duyệt | [Content review](backend/modules/content-review/AGENTS.md) |
| Dashboard, điều hướng trong `shared/`, giao diện tính năng | [Frontend](frontend/AGENTS.md) |
| Phiên trình duyệt, việc tự động trên Facebook (quét, nhắn tin, úp bài, ghi request) | [Social](backend/modules/social/AGENTS.md) |
| Electron, bộ cài, thư mục dữ liệu người dùng | [Desktop](desktop/AGENTS.md) |
| Viết, chạy, sửa hoặc đánh giá test | [Kiểm thử](test/AGENTS.md) |

<!-- CODEGRAPH_START -->
## CodeGraph

Khi có `.codegraph/` ở gốc, dùng MCP `codegraph_explore` hoặc `codegraph explore "<tên hàm, tệp hoặc câu hỏi>"` trước khi grep, tìm tệp hoặc đọc mã để định vị và hiểu luồng. Đối chiếu với mã đang sửa và Git diff nếu chỉ mục thiếu thay đổi mới. Khi không có thư mục này, bỏ qua CodeGraph và giữ nguyên lựa chọn lập chỉ mục của người dùng.
<!-- CODEGRAPH_END -->

<!-- context7 -->
## Context7

Khi người dùng hỏi về thư viện, framework, SDK, API, CLI hoặc dịch vụ đám mây, tra Context7 kể cả với công nghệ quen thuộc. Áp dụng cho cú pháp, cấu hình, cài đặt, nâng phiên bản và lỗi đặc thù thư viện.

1. Gọi `resolve-library-id` với tên và vấn đề cụ thể, trừ khi đã có ID chính xác dạng `/org/project` do người dùng cung cấp.
2. Chọn kết quả khớp tên, mục đích, phiên bản, uy tín nguồn, số ví dụ và điểm chất lượng. Thử tên khác khi kết quả yếu.
3. Gọi `query-docs` riêng từng chủ đề. Gộp khi câu hỏi nằm ở cách các chủ đề tương tác. Dựa câu trả lời vào tài liệu nhận được.
4. Bỏ qua với review code, refactor, viết script từ đầu, lỗi logic nghiệp vụ và kiến thức lập trình chung.
<!-- context7 -->

## Quy trình thay đổi

1. Xem `git status --short`, `git diff` và `git diff --cached` cho phần liên quan. Giữ nguyên thay đổi đang làm, kể cả tệp mới chưa theo dõi. Tránh sửa bản sao trong `.claude/worktrees/`.
2. Lần theo một luồng từ nơi gọi đến nơi ghi dữ liệu hoặc gọi dịch vụ. Xác định điều kiện thành công, lỗi và điều xảy ra nếu chạy lại. Đọc kế hoạch trong `docs/superpowers/` theo tính năng, phân biệt đề xuất với hành vi đã phát hành.
3. Giữ TypeScript strict. Nhận dữ liệu chưa tin cậy dưới dạng `unknown`, kiểm tra kiểu và chuẩn hóa tại biên. Khai báo trường nghiệp vụ cụ thể. Tránh dùng `as any` hoặc tắt kiểm tra để vượt lỗi build.
4. Frontend và backend giao tiếp qua HTTP. Đặt mã thuần dùng chung ở `shared/`, giữ độc lập với React, Node và API trình duyệt. Khi thay hợp đồng, kiểm tra cả phía đọc, phía ghi và dữ liệu cũ.
5. Sửa nguồn trước khi build. Giữ bí mật, cookie, token, khóa API, dữ liệu khách và DB thật ngoài Git, fixture, ảnh chụp và log. Dùng dữ liệu giả khi tái hiện. Không đăng bài, nhắn khách hoặc gọi API tính phí thật trong quá trình test thông thường.
6. Chạy kiểm tra phù hợp theo [hướng dẫn test](test/AGENTS.md). Xem lại diff cuối, kể cả tệp do build tạo. Khi chỉ sửa tài liệu, kiểm tra liên kết, đường dẫn, tên lệnh và tính nhất quán với mã.

## Khi review và bàn giao

- Nếu chỉ được yêu cầu review, báo phát hiện trước, giữ nguyên mã. Mỗi lỗi cần vị trí, điều kiện xảy ra, tác động và cách kiểm chứng. Phân biệt lỗi tái hiện được với nguy cơ suy ra từ mã và đề xuất tổ chức lại.
- Nêu rõ phạm vi đã kiểm, lệnh và kết quả thực tế, phần chưa chạy hoặc cần dịch vụ thật. Không dùng kết quả của bản cũ để kết luận về thay đổi mới.
- Khi đổi cách tổ chức module, sửa quy tắc gần module và mục tương ứng trong tài liệu kiến trúc cùng lần thay đổi.
