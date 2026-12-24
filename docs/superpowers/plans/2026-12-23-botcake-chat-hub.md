# Tích hợp Botcake với ChannelCue Chat Hub

Trạng thái đề xuất. Chưa kết nối Page, mở tunnel hay thay đổi ứng dụng.

**Mục tiêu thử nghiệm** — Một Fanpage thử nghiệm nhận tin chữ từ khách qua Botcake. ChannelCue lưu đúng hội thoại, tra kho kiến thức hiện có và trả tối đa một câu có căn cứ. Khi nhân viên tiếp quản, bot im lặng. Khi ChannelCue ngoại tuyến, gặp lỗi hoặc quá hạn, cả Botcake và ChannelCue đều không tự gửi tin cho khách.

Ưu tiên gói Free. [Bảng giá Botcake](https://botcake.io/vi/pricing) nêu tích hợp API và hạn mức tin tự động. Cần thử riêng quyền gọi HTTP, trả lời động và xử lý lỗi trên tài khoản đích. Chi phí model tính riêng. Không dùng dữ liệu khách thật trong thử nghiệm.

## 0. Xác minh trước khi đầu tư vào tích hợp

- [ ] Dùng Page và tài khoản thử. Tạo một luồng chỉ chạy với từ khóa thử. Dùng endpoint HTTPS tạm do mình kiểm soát, trả câu cố định kèm mã thử thay đổi theo yêu cầu. Chưa nối RAG. Tắt các luồng khác có thể trả lời cùng tin.
- [ ] Kiểm tra Botcake có gửi POST kèm header bí mật hoặc chữ ký, ID Page, ID người gửi, ID tin ổn định, nội dung và chiều tin hay không. Thử hai khách và cùng một khách gửi hai tin giống nhau. Xác định ID nào do Botcake cấp, không mặc định đó là PSID của Meta.
- [ ] Thử [phản hồi động v2](https://docs.botcake.io/english/cau-hinh/response-reference-docs) với `content.messages` chứa một tin text. Xác nhận mã thử hiển thị đúng ở Messenger. Thử phản hồi im lặng, lỗi 5xx, mất kết nối, phản hồi chậm dần và một lần nhân viên tiếp quản. Đo thời hạn chờ, số lần gọi lại, ID khi gọi lại, hành vi gửi trùng. Xác nhận Messenger không nhận tin tự động khi lỗi, mất kết nối hoặc quá hạn. Kiểm tra cả chế độ mặc định nhận tin chữ ngoài từ khóa trên Page thử.
- [ ] Ghi lại mẫu JSON đã thay dữ liệu giả, trường bắt buộc, cách xác thực, giới hạn, kết quả từng ca và gói đã thử. Không lưu header thật. Nếu thiếu cơ chế xác thực, định danh tin đáng tin cậy hoặc cách ngăn trả lời kép, dừng trước khi mở cho khách.

| Kết quả thử | Quyết định |
| --- | --- |
| Botcake chờ đủ lâu, hỗ trợ trả lời động và im lặng | Chọn phản hồi đồng bộ. Botcake là bên duy nhất gửi tin. |
| Không đủ thời gian nhưng có API gửi riêng được cấp quyền | Tách thành phương án khác. Cần hàng đợi bền vững, xác nhận nhận việc sau khi lưu, kiểm tra quyền gửi và xử lý kết quả gửi chưa rõ. Duyệt lại chi phí trước khi triển khai. |
| Không đạt cả hai | Để nhân viên trả lời thủ công. Chưa triển khai tự trả lời RAG. |

Các bước sau áp dụng cho phương án đồng bộ.

## 1. Tạo đường nhận tin riêng, mặc định tắt

- [ ] Trong [Chat Hub](../../../backend/modules/chat-hub/), thêm kênh `botcake` theo `channels/channel.mts`, đăng ký tại `bootstrap.mts`. Tách hàm nhận và trả dữ liệu động khỏi `send()`. Chặn gửi chủ động ở cả backend và UI, kể cả nhắc tự động, gửi tay và trả lời qua chủ shop. Không báo gửi thành công giả.
- [ ] Dùng `ConfigStore` lưu trạng thái tắt / chỉ nhận / tự trả lời, Page được phép và bí mật riêng. Cập nhật mặc định, chuẩn hóa, controller, kiểu, bản nháp và form kết nối trong [frontend Chat Hub](../../../frontend/src/features/chat-hub/). Chỉ hiện trạng thái đã đặt khóa. Thử lưu lại, xóa, đổi khóa và tải lại mà không làm mất cấu hình Facebook.
- [ ] Đặt `POST /webhook/botcake` trong `http/controllers/webhooks.controller.mts` với quyền mở và đọc body thô. [Cổng chung](../../../backend/modules/social/app.ts) đã cho tiền tố webhook đi qua. Thêm đúng đường dẫn vào [OPEN_PATH](../../../backend/modules/chat-hub/http/nest/support.mts). Giữ nguyên bảo vệ route quản trị. Chỉ chuyển tiếp đúng path này trên subdomain riêng, chặn mọi path còn lại tại tunnel.
- [ ] Giới hạn kích thước trước khi parse, xác thực theo cơ chế đã thử, giới hạn tần suất. Từ `unknown` chuẩn hóa Page, người gửi, ID tin và văn bản. Từ chối sai khóa, sai Page, dữ liệu lỗi trước khi ghi hoặc gọi AI. Bỏ qua echo, sự kiện hệ thống, tệp và ảnh theo hợp đồng im lặng đã thử. Không ghi nội dung, định danh khách hay secret vào log.

## 2. Nối hộp thư và RAG

- [ ] Định danh hội thoại bằng kênh, Page và người gửi, mã hóa từng phần để tránh trùng khóa. Một Page chỉ có một luồng tự trả lời. Chặn bật đồng thời với kênh `fb` cho cùng Page. Không tự gộp lịch sử khi chưa đối chiếu được định danh.
- [ ] Thêm migration SQLite mới với khóa duy nhất theo nguồn, Page và ID tin trong phạm vi duy nhất đã xác minh. Nhận việc và ghi tin khách trong giao dịch ngắn, không giữ giao dịch khi gọi AI. Tách phần ghi trong `ReplyEngine.reply` để tránh ghi hai lần. Chỉ nhận thì dừng tại đây. Thử gửi đồng thời và khởi động lại. Lượt trùng không sinh AI hoặc phát thêm câu trả lời. Khi chưa rõ lần trước đã gửi chưa, chuyển kiểm tra thủ công.
- [ ] Tái sử dụng [ReplyEngine](../../../backend/modules/chat-hub/domain/reply-engine.mts), bộ nhớ và kho hiện có. Giữ thứ tự theo hội thoại, giờ làm việc, điều kiện tiếp quản và kiểm tra căn cứ. Không cho nguồn khách kích hoạt lệnh chủ shop. Thiếu căn cứ thì chuyển người xử lý. Không phụ thuộc việc hoàn tất [hybrid RAG](2026-12-23-local-hybrid-rag.md).
- [ ] [Webhook Facebook](../../../backend/modules/chat-hub/http/controllers/webhooks.controller.mts) trả 200 trước khi xử lý. Với Botcake, chờ kết quả trong thời hạn đo ở bước 0 trừ biên mạng. Thử bỏ khoảng gom 3 giây riêng cho kênh này. Tính cả thời gian chờ lượt trước. Hủy hoặc loại kết quả muộn. Kiểm tra lại cờ bật, Page và tiếp quản ngay trước khi trả.
- [ ] Kết thúc luồng Botcake mà không gửi tin khi có lỗi, quá hạn hoặc nhân viên đã nhận cuộc. Phân biệt các trường hợp này trong thống kê nội bộ. Nếu không đồng bộ được tiếp quản từ Messenger, quy định thao tác tạm dừng tại Chat Hub trước khi trả lời tay và thử quy trình này. Chưa kiểm soát được thì giữ chế độ chỉ nhận.
- [ ] Tách việc tạo câu khỏi `recordBotMessage` cho luồng này. Không lưu câu quá hạn như đã gửi, không đưa câu bị hủy vào bộ nhớ. Phân biệt đã trả HTTP với đã giao tới Messenger. Khi thiếu xác nhận giao, hiển thị rõ trạng thái chưa xác nhận.

## 3. Kiểm thử và mở dần

- [ ] Viết `test/chat-hub-botcake.test.mts` với `withTestDb`, AI giả, đồng hồ điều khiển được và mẫu giả bước 0. Kiểm tra DB mới/cũ, đúng khách giữa hai Page, tin trùng, hai tin liên tiếp, mất kết nối, lỗi lưu, tiếp quản trong lúc AI chạy, tắt giữa lượt và khởi động lại. Đếm bản ghi khách, bot, lượt AI và phản hồi có nội dung.
- [ ] Kiểm tra qua middleware với header chuyển tiếp. POST hợp lệ đi qua, GET, sai khóa, body quá lớn và API quản trị bị chặn. Kiểm tra webhook Facebook cũ vẫn trả sớm và không đổi hành vi kênh khác.
- [ ] Chạy từ gốc repo theo [hướng dẫn test](../../../test/AGENTS.md) sau khi có mã và test mới.

~~~powershell
npm run typecheck
npm run build
node --test test/chat-hub-botcake.test.mts test/chat-hub-config.test.mts test/chat-hub-reply-engine.test.mts test/chat-hub-drip.test.mts test/chat-hub-regression.test.mts
npm run build:frontend
~~~

- [ ] Trên Page thử, chạy chỉ nhận rồi bật tự trả lời cho nhóm thử. Đề xuất 30 lượt có cả câu dễ, thiếu dữ liệu và gửi dồn. Chỉ mở rộng khi không nhầm khách, không gửi kép, không trả lời sau tiếp quản, p95 thời gian phản hồi dưới 80% hạn chờ và thử tắt máy rồi bật lại mà không phát sinh tin trả lời tự động cho lượt bị gián đoạn. Nếu Botcake không chuyển lại tin khi máy tắt, đối soát hộp thư thủ công, không hứa đồng bộ đầy đủ.
- [ ] Theo dõi số lượt nhận, trùng, quá hạn, chuyển người, lỗi xác thực, độ trễ và chi phí AI. Khi có lỗi gửi nhầm hoặc gửi kép, tắt luồng động tại Botcake, chuyển sang nhân viên, tắt kênh trong Chat Hub và ngắt route tunnel. Giữ lịch sử để đối soát, không phát lại tin cũ.
