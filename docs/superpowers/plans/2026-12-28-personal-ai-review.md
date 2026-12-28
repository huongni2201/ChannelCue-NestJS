# ChannelCue · Hội đồng AI cá nhân cho bài viết và video

Ngày 28/12/2026 · Kế hoạch triển khai · Chưa thay đổi ứng dụng

**Mục tiêu** — Bắt lỗi từ lúc chọn ý tưởng. Chốt hướng làm trước khi viết, chốt nội dung trước khi tạo ảnh, thu lời hoặc dựng, rồi đối chiếu thành phẩm với hai quyết định trên. Đưa kinh nghiệm đã xác nhận của kênh vào ngay vòng lập kế hoạch.

**Quyết định của chủ kênh** — Dùng riêng trong ChannelCue, chế độ C (chuyển được giữa bán tự động và tự động), tận dụng tài khoản Claude, Gemini và ChatGPT đang có, không phát sinh phí API. Không cần máy chủ mới, Telegram hay Discord. Các ngưỡng và giới hạn bên dưới là mặc định đề xuất, chỉnh được theo từng phiên.

## 1. Một phiên dùng thật sẽ diễn ra thế nào?

1. Bắt đầu từ **Ý tưởng** hoặc **Tạo video**. Chọn kênh, người xem, mục tiêu, tư liệu có sẵn và những điều phải giữ. Xem bài học của kênh trước khi đề xuất hướng làm. Với bài hoặc video cũ chưa có kế hoạch, có thể mở riêng từ **Chờ duyệt** hoặc **Video đã xuất** và nhập tiêu chí thủ công. Ghi rõ hai bước trước chưa được đánh giá.
2. Xem danh sách tài khoản có thể dùng, loại dữ liệu sẽ gửi cho từng bên, số lượt tối đa. Chọn **Hỏi trước khi sửa** hoặc **Tự sửa trong phạm vi đã chọn**. Mặc định hỏi trước. Chỉ gửi tư liệu đã chọn đến các nhà cung cấp đã bật. Ứng dụng chạy trên máy nhưng AI đám mây vẫn nhận dữ liệu.
3. Bên trái là kế hoạch, bản thảo hoặc thành phẩm, bên phải là hội thoại theo lượt. Bấm câu trích để tô sáng đoạn văn hoặc bấm mốc thời gian để tua. Có thể đặt câu hỏi, bác một đề xuất, khóa một đoạn, tạm dừng, tiếp tục, đổi chế độ hoặc dừng hẳn. Hiện tên công cụ, vai trò và tư liệu thực sự đã đọc.
4. Xem bảng **Giữ / Sửa / Cần kiểm chứng**, duyệt từng đề xuất hoặc để hệ thống sửa trong phạm vi đã cấp. Tạo V2 độc lập, đối chiếu V1 và V2 cùng tiêu chí. Cho phép chọn lại V1, khôi phục hoặc tạo nhánh khác.
5. **Chọn bản này** chỉ đưa về bản chờ duyệt hoặc lưu bản video được chọn. Quyền duyệt, lên lịch và đăng nằm ở thao tác riêng của chủ kênh. Không đưa vào hàng đợi đăng từ phiên review.
6. Cuối phiên, chọn **Nhớ cho kênh này**, **Chỉ lần này** hoặc **Bỏ qua** với từng bài học. Lần sau có thể xem lý do một bài học được áp dụng và tắt nó.

### Ba bước phải chốt trong cùng một dự án

| Bước | Các bên kiểm tra gì? | Điều kiện chuyển bước |
| --- | --- | --- |
| 1 · Kế hoạch | Người làm chiến lược đề xuất góc tiếp cận. Người đại diện khán giả xem nội dung có thiết thực và khác bài cũ không. Người kiểm định đối chiếu mục tiêu, chỉ số, bằng chứng, tài nguyên và bài học đã duyệt. | Chốt đúng đối tượng, một mục tiêu chính, cách đo, thông điệp, định dạng và giới hạn sản xuất. Còn mâu thuẫn về mục tiêu thì chưa viết bài hay kịch bản. |
| 2 · Nội dung | Biên tập viên viết theo kế hoạch. Độc giả hoặc đạo diễn phản biện câu mở, mạch kể, hình minh họa, lời kêu gọi. Kiểm chứng viên so dữ kiện với nguồn. Với video, kiểm thêm bảng cảnh, lời đọc, thời lượng, phụ đề và tư liệu từng cảnh. | Chốt văn bản và mô tả ảnh hoặc kịch bản và bảng cảnh. Chặn tuyên bố chưa có nguồn, sai mục tiêu, cảnh thiếu tư liệu và thời lượng không khớp. Chưa gọi tạo ảnh, giọng, video hay render. |
| 3 · Thành phẩm | Đối chiếu bài hoàn chỉnh và ảnh, hoặc video đã xuất, với đúng kế hoạch và nội dung đã chốt. Chỉ rõ vị trí sai lệch, kiểm tra hình, chữ và âm thanh trong phạm vi quan sát được. | Lỗi dựng thì sửa tại đây. Lỗi lời dẫn thì quay lại nội dung. Sai đối tượng hoặc mục tiêu thì mở lại kế hoạch. Chọn bản cuối vẫn chờ chủ kênh duyệt đăng. |

**Quyền chuyển bước** — Tự phản biện, tự sửa và chốt bước là ba quyết định riêng. Cả hai chế độ đều chờ chủ kênh chốt trước khi sinh nội dung và trước khi sản xuất. Nếu vòng đầu đã đạt thì chốt ngay, không ép tạo V2. Khi chưa đạt, chỉ sửa phần bị phản biện, kiểm tra lại và giữ nguyên phần đã khóa. Hết hạn mức hoặc thiếu bằng chứng thì dừng tại bước đó.

**Bàn giao** — Bước sau nhận ID phiên bản đã chốt, tiêu chí đạt, các ràng buộc, điểm cần kiểm chứng và tư liệu liên quan. Khi sửa bản đã chốt, đánh dấu bản phụ thuộc cần duyệt lại. Giữ lịch sử và tệp cũ, không tự dựng lại hay gửi lại tác vụ. Việc xem lại lịch sử không làm mất hiệu lực phê duyệt.

### Ví dụ nghiệm thu với kênh cà phê Sương

- Kế hoạch ban đầu vừa muốn có đơn hàng vừa muốn tăng lượt xem. Hội đồng chọn một mục tiêu là nhận bình luận về cách uống cà phê của người pha tại nhà, đo số bình luận đúng chủ đề sau 24 giờ.
- Khi viết, AI phát hiện “ngon nhất Đà Lạt” thiếu nguồn. Thay bằng câu hỏi về gu cà phê và chỉ dùng tư liệu có sẵn. Kịch bản video 45 giây đưa gói Sương vào cảnh đầu. Bài viết giữ một lời mời phản hồi.
- Khi xuất, nếu đến 00:06 mới thấy sản phẩm, sửa thứ tự cảnh thay vì viết lại thông điệp. Nếu bài bị thiếu câu hỏi khi dàn trang, khôi phục từ bản thảo đã duyệt. Chưa có số liệu sau đăng thì chưa khẳng định hiệu quả.

## 2. Dùng tài khoản hiện có mà không mua thêm lượt

| Kết nối dự kiến | Việc ưu tiên | Điều kiện trước khi chạy |
| --- | --- | --- |
| ChatGPT qua Codex CLI | Biên tập, hook, CTA, viết lại | Dùng đăng nhập ChatGPT của CLI với `codex exec`, không dùng API key hoặc gateway. Xác minh giới hạn và nguy cơ dùng credit sẵn có. |
| Claude qua Claude Code | Phản biện, kiểm tra dữ kiện, tìm chỗ nói quá | Chỉ dùng CLI chính chủ `claude -p` do chủ máy đăng nhập bằng gói đủ điều kiện cho công việc cá nhân. Tắt Usage credits và tự nạp. Không cung cấp đăng nhập Claude trong ChannelCue hay đọc token. |
| Gemini qua Antigravity CLI | Kiểm tra hình ảnh, trình tự cảnh, chữ trên hình | Tận dụng hàng đợi `agy`, chọn đúng Gemini và tài khoản Google cá nhân. Kiểm tra Use AI Credits đã tắt, kể cả cài đặt kế thừa từ ứng dụng. Không dựa vào Gemini CLI cũ cho gói cá nhân. |

**Tách hai rủi ro.** Dùng đúng đăng nhập gói giúp tránh hóa đơn API riêng. Một số công cụ vẫn có thể tự trừ credit ngoài hạn mức, kể cả trong một lượt dài. Tắt tự nạp chưa đủ để bảo toàn credit đã mua. Không hứa cả ba bên tự động cho đến khi xác minh được từng bên.

### Điều kiện chặn chi phí

- [ ] Tạo trang kiểm tra cục bộ với các trạng thái thiếu công cụ, chưa đăng nhập, chưa rõ cách tính phí, sẵn sàng, hết hạn mức và cần kiểm tra. Chỉ kiểm tra cấu hình và trạng thái bằng cơ chế được hỗ trợ. Không gửi prompt thử khi mở trang. Không lưu định danh tài khoản, khóa, cookie hay kết quả CLI thô vào log.
- [ ] Dùng danh sách cho phép cho môi trường tiến trình. Loại khóa API, endpoint tùy chỉnh và cấu hình đám mây tính phí. Ngăn cả đường lấy khóa từ tệp cấu hình, trình trợ giúp và plugin. Không đổi cài đặt chung của máy. Nếu không cách ly hoặc kiểm chứng được, khóa chạy tự động cho kết nối đó.
- [ ] Kiểm tra lại trước **mỗi** lần gửi, gồm phản biện, tổng hợp, viết lại và tạo tài nguyên. Nếu không loại trừ được việc trừ tiền hoặc credit ngoài gói, chuyển sang **Nhập phản hồi thủ công**. Riêng Codex có thể tự dùng credit sau giới hạn, nên không suy ra an toàn chỉ từ trạng thái đăng nhập. Không tự mua, không chuyển API, không đổi tài khoản, không tự bật nhà cung cấp khác.
- [ ] Khi bị chặn, giữ nguyên phiên và cho sao chép câu hỏi, đính kèm tệp đã chọn trong ứng dụng chính chủ rồi dán trả lời vào đúng lượt. Đánh dấu nguồn thủ công. Có thể chờ hạn mức hồi phục hoặc chủ động tiếp tục với số bên còn lại. Chỉ một bên thì ghi rõ “đánh giá một nguồn”.
- [ ] Tối đa một lệnh đang chạy cho mỗi kết nối. Mặc định 12 lượt gọi CLI dùng chung cả ba bước, tối đa 2 lần sửa mỗi bước nếu còn lượt, tính cả lần lỗi đã gửi. Giữ đủ lượt kiểm tra bản sửa trước khi bắt đầu sửa. Đây là giới hạn công việc, không phải cam kết về số token hay số tiền. Không gọi lại vô hạn khi lỗi.
- [ ] Không tự dùng dịch vụ tạo ảnh, sinh video, giọng đọc, tra cứu hoặc render trên đám mây có phí. Bản đầu chỉ viết lại qua kết nối đủ điều kiện và dựng cục bộ bằng tài nguyên đã có. Nếu cần cảnh mới, cho tải lên hoặc nhập sản phẩm tạo thủ công bằng gói hiện có. Để nguyên các tính năng khác ngoài phiên review.

### Tài liệu đối chiếu khi triển khai

- OpenAI hướng dẫn [xác thực Codex](https://developers.openai.com/codex/auth/) và [chạy theo lượt](https://developers.openai.com/codex/noninteractive/). Kiểm tra [cơ chế tự dùng credit](https://help.openai.com/en/articles/12642688-chatgpt-rate-card-for-plus-pro-and-business) trước khi bật.
- Anthropic mô tả [hạn mức cho Claude Code chạy theo lượt](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan), [quy định xác thực](https://code.claude.com/docs/en/legal-and-compliance) và [cách tắt Usage credits](https://support.claude.com/en/articles/12429409-manage-usage-credits-for-paid-claude-plans). Phạm vi chỉ là chủ máy sử dụng CLI của mình.
- Google đã [chuyển người dùng cá nhân sang Antigravity](https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/). Đối chiếu [chạy theo lượt](https://antigravity.google/docs/cli/headless/) và [hạn mức, cài đặt credit](https://antigravity.google/docs/plans/).

## 3. Tranh luận có căn cứ và sửa có giới hạn

### Ai có quyền phản biện?

Chủ kênh phân vai theo từng bước cho ba AI. Mỗi câu trả lời lưu mã lượt, người trả lời, vai trò, phiên bản và mã ý kiến đang được phản hồi. Nếu một bên phát hiện sai dữ kiện, thiếu bằng chứng hoặc lệch mục tiêu, hai bên còn lại được quyền chất vấn trước khi áp dụng thay đổi. Tác giả phải trả lời từng điểm hoặc rút đề xuất. Chủ kênh có thể mời riêng một bên và yêu cầu sửa tiếp.

Tự phản biện độc lập với tự sửa. Khi chưa xử lý được bất đồng quan trọng, hệ thống giữ nguyên bản hiện tại. Mỗi lượt thêm phải nằm trong ngân sách của phiên. Trong bản HTML, các tiêu chí và câu trả lời là ví dụ có sẵn.

| Lượt | Đầu vào và kết quả | Số lần gọi tối đa đề xuất |
| --- | --- | --- |
| Nhận xét độc lập | Cùng mục tiêu, bản V1, tài liệu gốc, các phần được xem. Không thấy nhận xét của bên khác. | 3 |
| Phản biện | Chọn điểm bất đồng có ảnh hưởng lớn nhất. Một bên phản biện, bên kia trả lời bằng chứng hoặc rút đề xuất. | 2 |
| Tổng kết | Một bên luân phiên tổng hợp ý kiến công khai, ghi cả bất đồng, chọn hành động theo mục tiêu. | 1 |
| Sửa và kiểm tra | Mỗi bản sửa có tối đa một lượt soạn thay đổi và hai lượt đối chiếu độc lập trước/sau. Dựng cục bộ không tính lượt AI. | 3 mỗi bản |

Các con số trên là trần của từng loại việc, không tự cấp thêm 12 lượt khi chuyển bước. Ưu tiên dành lượt cho lập kế hoạch và viết nội dung. Nếu không đủ cho cả ba bước, thông báo trước và cho chủ kênh nhập phản hồi thủ công. Lời thoại mẫu trong HTML không tiêu thụ lượt thật.

Chủ kênh muốn tranh luận thêm thì dùng phần lượt còn lại hoặc tự tăng giới hạn. Nếu thiếu lượt cho một vòng hoàn chỉnh, dừng và trình bày phần đã làm. Không giả lập phiếu của bên vắng mặt. Nếu thiếu hai nguồn kiểm tra độc lập thì bản sửa chờ người xem xét.

**Tiêu chí** — Đúng thông tin, phù hợp tệp người xem, lời mở, mạch kể, giọng kênh và hành động mong muốn. Với video kiểm thêm hình, nhịp, phụ đề và âm thanh theo dữ liệu có thật. Mỗi nhận xét có vị trí, dẫn chứng, tác động, mức độ, đề xuất cụ thể và cách kiểm tra sau sửa. Chỉ hiển thị lập luận được viết cho người xem. Không yêu cầu suy nghĩ nội bộ của mô hình.

**Điều kiện dừng** — Không còn lỗi quan trọng và không có sửa đổi rõ lợi ích, đã hết lượt, thiếu nguồn, vượt quyền hoặc chủ kênh dừng. Không dùng điểm trung bình để bỏ qua dữ kiện sai. Nếu hai bên mâu thuẫn về dữ kiện hoặc đề xuất thay đổi tuyên bố quan trọng, giữ nguyên đoạn đó và hỏi chủ kênh. Nếu V2 không tốt hơn, không tự thay V1. Khi đạt mục tiêu, ngừng sửa.

**Quy tắc chế độ C** — Đổi từ tự động sang hỏi trước có hiệu lực ngay với thao tác chưa gửi. Kết quả đang chạy chỉ về dạng đề xuất. Đổi chiều kia chỉ áp dụng cho bước tiếp theo trong phạm vi được chọn. Khi chủ kênh bổ sung chỉ dẫn, tăng số phiên bản yêu cầu và loại kết quả muộn. Tạm dừng giữ tiến độ. Dừng hẳn thì hủy việc chưa chạy, yêu cầu dừng tiến trình của đúng phiên và không ghi tiếp kết quả.

## 4. Điểm nối trong ChannelCue

| Hiện có trong mã nguồn | Phần cần bổ sung |
| --- | --- |
| [Kho ý tưởng](../../../backend/modules/social/social/idea-generator.ts) và [lịch Page](../../../backend/modules/social/social/page-plan.ts) | Trong dự án bật hội đồng, dừng trước khi viết trong `fillCalendar` cho đến khi chốt kế hoạch. Sau đó lưu nháp chờ duyệt, trì hoãn `queuePostImages` đến khi chốt nội dung. Không giữ khóa chờ chủ kênh và không tạo nháp trùng ở lần chạy sau. |
| [Kịch bản](../../../backend/modules/video-studio/controllers/script.controller.mts), [bảng cảnh](../../../backend/modules/video-studio/controllers/storyboard.controller.mts) và [xuất video](../../../backend/modules/video-studio/controllers/render.controller.mts) | Kiểm tra kế hoạch trước khi viết kịch bản. Duyệt kịch bản và bảng cảnh trước khi tạo tài nguyên, sau đó kiểm lại phiên bản trước khi đưa việc vào hàng đợi dựng. Áp dụng cả khi gọi trực tiếp qua HTTP. |
| [Chờ duyệt](../../../frontend/src/features/approvals/index.tsx), [lập kế hoạch bài](../../../backend/modules/social/social/page-plan.ts) và [tạo ảnh nền](../../../backend/modules/social/social/post-images.ts) | Chỉ mở cho mục bài viết. Lấy cả chữ vừa sửa trên màn hình. Khi chạy tự động, đợi ảnh xong. Nếu thiếu ảnh thì ghi rõ và cho chọn đánh giá phần chữ. |
| [Lưu và duyệt bài](../../../backend/modules/social/social/posts.ts) | Thao tác nhận bản mới phải giữ trạng thái `review`. Không gọi `approvePost` vì hàm này chuyển sang `scheduled`. Nếu bài đã đổi hoặc không còn chờ duyệt thì chặn ghi và cho so sánh lại. |
| [Danh sách video](../../../frontend/src/features/video-studio/results.tsx), [kết quả xuất](../../../backend/modules/video-studio/controllers/core.controller.mts) và [hàng đợi dựng](../../../backend/modules/video-studio/service.mts) | Nút đánh giá trên từng MP4. Ghi liên kết nguồn dựng khi xuất xong. Tự mở phiên bằng sự kiện hoàn tất đã lưu, không dựa vào số lần giao diện tải lại danh sách gần đây. Đánh dấu bản do vòng sửa tạo để tránh kích hoạt vòng mới. |
| [Chỉnh sửa video](../../../backend/modules/video-studio/ai-edit.mts) và [quy tắc Video Studio](../../../backend/modules/video-studio/AGENTS.md) | Tách kiểm tra kỹ thuật có thể dùng lại từ `assertPublishable`. Không cấp cho agent review quyền chạy lệnh của trình dựng AI. Giữ nguyên tệp gốc, dùng hàng đợi render hiện có cho bản mới. |
| [Cấu hình AI](../../../backend/modules/social/ai/webchat/settings.ts), [điều phối hiện có](../../../backend/modules/social/ai/webchat/run.ts) và [Antigravity](../../../backend/modules/social/ai/agy.ts) | Hệ thống đang chọn nhà cung cấp theo tác vụ. Tạo danh sách kết nối riêng cho review để ba bên không ghi đè cấu hình chung. Dùng lại phần xếp hàng và kiểm tra ảnh của agy sau khi bổ sung kiểm soát chi phí. Không tự chuyển qua trình duyệt. |
| [Học từ bài đăng](../../../backend/modules/social/social/idea-learning.ts) và [tạo ý tưởng](../../../backend/modules/social/social/idea-generator.ts) | Giữ thống kê theo nhóm ý tưởng. Bổ sung liên kết với bản được đăng, kênh và thời điểm thu số liệu. Không suy diễn tỷ lệ giữ chân từ bình luận. |

### Kiến trúc và lưu trữ dự kiến

- Tạo `backend/modules/content-review/` cho điều phối, kiểm tra phản hồi, lưu phiên và quản lý bài học. Nối qua [AppModule](../../../backend/app.module.ts) trước Social, dùng API công khai của module sở hữu nội dung. Giữ route cục bộ theo [kiến trúc](../../architecture.md). Đăng ký khởi động và dừng qua AppLifecycle. Khi tạo module mới, cập nhật hướng dẫn module và tài liệu kiến trúc cùng lần thay đổi.
- Đặt hợp đồng thuần tại `shared/content-review.ts` và giao diện dùng chung tại `frontend/src/features/content-review/`. HTTP dự kiến có `GET /api/content-review/connections`, `POST /api/content-review/sessions`, `GET /api/content-review/sessions/:id`, `POST /api/content-review/sessions/:id/actions` và `GET /api/content-review/lessons`. Các hành động ghi gửi mã chống lặp và phiên bản đang xem. Trả xung đột nếu đã cũ.
- Thêm migration SQLite kế tiếp trong [thư mục migration](../../../backend/migrations/). Lưu dự án và từng bước (loại bước, phiên bản đầu vào, bản đã chốt, tiêu chí, lý do chặn và lịch sử), phiên (nguồn, kênh, mục tiêu, quyền, chế độ, số lượt), các phiên bản bất biến (cha, nội dung, tham chiếu tệp, thay đổi), các lượt (vai trò, nguồn AI, bằng chứng, phản biện, trạng thái), bài học và số liệu sau đăng. Mỗi lượt có ID riêng. Tệp video do Studio quản lý, không lưu byte MP4 vào SQLite. Cảnh báo khi tệp đã bị xóa. Cho xóa phiên và dữ liệu dẫn xuất mà không đụng bản gốc.
- Một phiên hoạt động cho mỗi bản nguồn. Ghi nhận lượt trước khi gọi bên ngoài, không giữ giao dịch trong khi chờ. Khi khởi động lại, việc đã có thể gửi nhưng chưa có kết quả vào `needs_check`, không tự gửi lại. Chọn bản phải kiểm tra lại nguồn, phần bị khóa, quyền và trạng thái phiên ngay trước khi lưu.
- Nhận JSON dưới dạng `unknown`, kiểm tra cấu trúc, độ dài, trích dẫn, mốc thời gian và ID tài nguyên. Chỉ chấp nhận thao tác cho phép như thay câu, sửa phụ đề hoặc đổi đoạn cảnh có nguồn. Lời thoại, bình luận và văn bản bên ngoài chỉ là dữ liệu. Không thực thi lệnh hoặc đường dẫn do AI trả về.
- CLI chạy trong thư mục tạm riêng, giới hạn thời gian, chỉ truy cập tư liệu đã duyệt, vô hiệu công cụ ngoài, không dùng quyền ghi của tác vụ dựng. Ghi nhận qua `withTrace` và `recordCall` theo [hướng dẫn backend](../../../backend/AGENTS.md). Lọc dữ liệu riêng, không lưu khóa hay nội dung khách hàng vào nhật ký. Ghi nhận số lượt và mức dùng khi có, để “chưa rõ” khi thiếu.

## 5. Video và bài học

**Xem đúng thành phẩm.** Studio lấy từ bản xuất cuối các khung hình có thời gian, thời lượng, thông tin cảnh, lời đọc và phụ đề nếu có. Ưu tiên phần mở đầu, chuyển cảnh và đoạn bị đánh dấu. Với MP4 rời, ghi rõ phần thiếu. Trình kiểm tra cục bộ phát hiện lỗi kỹ thuật như khung đen, đoạn câm hoặc sai tỷ lệ. Nếu chỉ có ảnh mẫu, giới hạn kết luận trong các ảnh đã xem. Không chấm giọng đọc từ chữ, không tuyên bố đã xem trọn video. Chỉ bật đánh giá trực tiếp âm thanh hoặc video sau khi kiểm chứng khả năng của từng kết nối bằng mẫu giả.

**Sửa tối thiểu.** Với dự án có nguồn, sao chép cấu hình dựng và phần chỉnh sửa, thử thay đúng đoạn đã chọn, dựng V2 cục bộ và kiểm tra lại thành phẩm. Với MP4 không có nguồn, chỉ cho phép thao tác đã hỗ trợ an toàn trên bản sao. Nếu không thể khôi phục lớp phụ đề, lời đọc hoặc cảnh gốc thì yêu cầu bổ sung nguồn. Không ghi đè tệp, không gửi lại tác vụ sinh video vì thiếu nguồn.

**Học theo kênh.** Mỗi bài học ghi rõ kênh, định dạng, mục tiêu, điều kiện áp dụng, ví dụ trước/sau, bằng chứng, ngày và trạng thái. Phân biệt sở thích chủ kênh đã duyệt, giả thuyết của AI và nhận định có số liệu. Chỉ tự đưa tối đa ba bài học được duyệt, đúng ngữ cảnh, vào bước lên ý tưởng, viết bài, dựng kịch bản và review lần sau. Chỉ dẫn hiện tại của chủ kênh ưu tiên cao hơn. Cho sửa, gộp, tắt hoặc quên bài học. Không dùng chung với bộ nhớ trả lời khách.

**Đánh giá sau đăng.** Gắn đúng phiên bản với kết quả đăng từng đích. Nếu nội dung lúc đăng đã thay đổi, đánh dấu khác bản và không quy công cho đề xuất cũ. Lấy số tổng hợp hiện có hoặc nhập tay theo cùng khoảng thời gian, ví dụ sau 24 giờ và 7 ngày. Dữ liệu thiếu hiển thị “chưa có”. Chỉ so sánh nội dung tương đồng cùng kênh, ghi số mẫu và ngoại lệ. Một video tốt chưa chứng minh nguyên nhân. Đề xuất thử nghiệm tiếp theo để chủ kênh duyệt.

## 6. Thứ tự triển khai và nghiệm thu

| Đợt | Việc cần hoàn thành | Điều kiện qua đợt |
| --- | --- | --- |
| 0 · Kiểm soát phí | Dựng ba kết nối, kiểm tra quyền, giới hạn, từ chối khi không rõ và cho nhập tay. | Mô phỏng thiếu đăng nhập, khóa API có sẵn, cấu hình dùng credit, hết lượt và timeout. Không gửi lệnh tính phí, không tự đổi nguồn. |
| 1 · Kế hoạch và nội dung | Tích hợp từ kho ý tưởng và trang tạo video. Lưu tiêu chí, phân vai, tranh luận, chốt kế hoạch, viết rồi duyệt bài hoặc kịch bản và bảng cảnh. | Mục tiêu chưa rõ thì chưa viết. Thiếu nguồn hoặc cảnh chưa khả thi thì số lần gọi tạo ảnh, giọng, clip và render đều bằng 0. Đổi kế hoạch thì nội dung cũ mất hiệu lực. |
| 2 · Bài viết | Lưu phiên, hội thoại, phản biện, sửa V2, so sánh, hai chế độ và lưu sở thích. | Từ một bài chờ duyệt, xem hai lập luận trái chiều, chuyển chế độ giữa phiên, chọn V1 hoặc V2. Không đổi lịch hoặc đăng. Bài tiếp theo cùng kênh nhớ sở thích đã duyệt. |
| 3 · Video | Gắn review vào bản xuất, trích bằng chứng, tua theo nhận xét, dựng lại từ nguồn và kiểm tra V2. | Dùng clip giả có lỗi tại mốc biết trước. Tua đúng mốc, sửa phần được phép, giữ bản gốc. Thử thêm MP4 thiếu nguồn và video không có âm thanh. |
| 4 · Tự đánh giá từng bước | Bật riêng từng kênh, chống lặp, giới hạn lượt, khôi phục sau khi tắt ứng dụng. | Một bản xuất chỉ mở một phiên. Bản sửa không sinh phiên mới. Dừng giữa lượt, mở lại và trả kết quả muộn không tạo thêm bản hoặc mất V1. |
| 5 · Học từ kết quả | Nối số liệu, duyệt và truy xuất bài học cho bài viết lẫn video. | Hai kênh khác nhau không lẫn bài học. Bỏ bài học thì lần sau không dùng. Thiếu số liệu không biến thành điểm 0 hoặc kết luận chắc chắn. |

**Mốc dùng được đầu tiên** là hết đợt 1. Thử từ vài ý tưởng mới đến bản thảo trước khi bật tự động toàn kênh. Không yêu cầu cả ba tài khoản hoạt động đồng thời để mở phiên thủ công.

### Kiểm thử khi bắt đầu viết mã

- [ ] Thử luồng ý tưởng → kế hoạch → nội dung → thành phẩm cho cả bài và video. Chạy lại sau khi dừng, thử bỏ qua chốt bằng HTTP, đổi kế hoạch trong lúc viết và đổi kịch bản trong lúc dựng. Xác nhận bản cũ không ghi đè, không tự đăng và không có cuộc gọi sản xuất sớm.

- [ ] Theo [hướng dẫn kiểm thử](../../../test/AGENTS.md), dùng DB tạm, CLI giả và tệp giả. Thử migration mới và nâng cấp DB cũ, bấm lặp, sửa nội dung giữa chừng, phản hồi hỏng, cạn hạn mức, hủy, lỗi ghi sau khi gửi, khởi động lại. Xác nhận số lần gọi và trạng thái sau khi đọc lại.
- [ ] Chạy `npm run typecheck`, `npm run build`, sau đó các test mới cho review và hồi quy `node --test test/agy.test.mts test/post-images.test.mts test/video-jobs.test.mts`. Chạy thêm nhóm Studio phù hợp với phần dựng thay đổi.
- [ ] Chạy `npm run build:frontend`, kiểm tra thao tác trên màn hình rộng và hẹp, điều khiển bằng bàn phím, đổi dự án, lỗi và tạm dừng. Kiểm tra diff đầu ra build. Chạy `npm test` khi ghép nhiều tầng trong bản sao cô lập nếu có thay đổi đang làm.
- [ ] Kiểm tra tương thích thật từng CLI là bước riêng, chỉ bằng dữ liệu giả khi đủ điều kiện sử dụng gói. So sánh hạn mức và credit trước/sau. Không dùng nội dung thật để dò phí, không gửi bài hoặc tin cho khách. Khi không xác minh được thì giữ nhập tay.
