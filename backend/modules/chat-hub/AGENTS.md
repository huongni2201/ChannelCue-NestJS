# Chat Hub — hội thoại, CRM và ERP

Đọc [GLOSSARY.md](GLOSSARY.md) trước khi đổi tên trường, vai trò tin nhắn hay trạng thái ERP. Giữ các giá trị đã lưu tương thích với DB và client.

## Cấu hình và tích hợp

- Dùng `ConfigStore` trong `config.mts`. Cấp `getConfig` từ `bootstrap.mts` cho worker, đọc cấu hình hiện hành trước tác vụ phụ thuộc vào nó. Lấy khóa từ `apiKey`. Module ngoài dùng `public-api.mts` để hỏi thông tin Page. Chỉ trả ID và tên khi UI không cần token.
- Thêm trường cấu hình theo cả luồng mặc định → chuẩn hóa → lưu trong controller → trả cấu hình an toàn → kiểu và form ở frontend → đọc lại sau khi tải trang. Phân biệt trường vắng mặt, giá trị rỗng, yêu cầu xóa và bí mật được che. Thử lưu một mục mà vẫn giữ nguyên các mục khác.
- Kênh mới triển khai `Channel`, đăng ký tại bootstrap. Xác minh cách định danh Page, cá nhân và nhóm khi nhận và gửi. Route mới vào `http/controllers/` và danh sách controller trước fallback.
- Kênh mà nền tảng không gửi lại tin (webhook đã trả 200, Telegram đã tăng offset) phải ghi tin qua `domain/incoming.mts` **trước** khi báo đã nhận, và gọi `onSaved` (tức `onQueued`) khi tin đã vào hộp thư.

## Dữ liệu vào prompt của bot

- Bot chỉ đọc tài liệu ERP trong thư mục `CUSTOMER_FOLDER` ("Trả lời khách") hoặc `Drive/*` (người dùng tự nạp). Tài liệu do AI hay nhân viên tạo ở thư mục khác không vào kho tri thức.
- Đoạn gửi AI có nhãn: `[KHO]` (giá/tồn, giờ dữ liệu đổi), `[ĐƠN HÀNG]` (trạng thái thật, không đệm câu trả lời), `[TÀI LIỆU: tên]`, `[LINK KHÁCH GỬI]`. Chữ từ link không nằm trong lời khách.
- Khách không được trả lời đúng (AI lỗi, không báo được chủ, muốn huỷ đơn, không tạo được đơn) thì để ghi chú trong cuộc chat. Bot không tự huỷ đơn.
- Hồ sơ shop ghi vào prompt chỉ qua `infrastructure/business-profile-text.ts`: có nhãn, không cắt mục "không được nói".
- Hồ sơ đọc theo lĩnh vực đang chạy; bảng giá tour (`tourPriceBlock`, `tourPostProblem`) rỗng ngoài lĩnh vực mặc định. Bot luôn chạy ở mặc định; Page ngoài lĩnh vực mặc định (kể cả chưa gán) thì bot không trả lời và Kênh Chat không đăng (`blocked`).

## Nhắc tự động

- Tách lựa chọn hội thoại trong `dueFollowUps` khỏi gửi tin trong `runDrip`. Loại cuộc đã đóng, đang do nhân viên tiếp quản, khách vừa trả lời, mất thẻ hoặc chưa đến hạn. Với Fanpage kiểm tra cửa sổ 24 giờ theo tin cuối của khách.
- Sau mỗi khoảng chờ, đọc lại hội thoại, giờ hiện tại và luật đang bật. Đối chiếu cùng ID luật, dùng nội dung vừa xét lại. Bỏ qua nếu không còn đủ điều kiện.
- Mỗi cặp `conversation_key` và `rule_id` chỉ gửi thành công một lần. Phân biệt lỗi kênh với lỗi lưu lịch sử. Giữ giới hạn ba lần thử. Lỗi mà `maybeSent` (`backend/infrastructure/errors.ts`) coi là có thể đã tới khách thì không tự gửi lại. Lưu tin nhắc với vai trò `bot`, nguồn `drip`.
- Test bằng kênh giả và hàm `pause` điều khiển được. Trong lúc chờ lần lượt cho khách trả lời, nhân viên tiếp quản, tắt luật, sửa nội dung. Kiểm tra người nhận, nội dung, số lần gọi và dữ liệu lưu sau vòng kế tiếp.

## Dữ liệu và báo cáo

- `AUTO_OPERATIONS=1` bật vận hành. OpsAdvisor không tự tạo dữ liệu bán hàng hoặc nhân viên.
- Với tác vụ theo ngành, chuẩn hóa `businessProfile` qua `domain/business-profile.mts`. Thiếu tên hoặc ngành thì bỏ qua bước cần hồ sơ. Test một doanh nghiệp khác ngành và một cấu hình thiếu, đếm số lần gọi API giả.
- Tách thu thập dữ liệu mới khỏi chia việc cho báo cáo đã được chủ duyệt. Thiếu khóa thì bỏ qua gọi mạng. Báo cáo chưa duyệt không tự chuyển thành việc. Dùng ID theo nguồn như `tt-chia-${v.id}` và lưu dấu đã chia cùng việc mới trong một giao dịch.
- `ErpRepository` quản lý bản ghi, thứ tự đồng bộ và bản ghi đã xóa. Khi thay đổi ghi hàng loạt, thử hai báo cáo cùng lượt, chạy lại và đọc qua con trỏ đồng bộ. Xác nhận mỗi việc giữ nội dung đúng báo cáo.

## Reply Engine và phiên Zalo

- Giữ điều phối tin đến trong `domain/reply-engine.mts`. Quy tắc xử lý nội dung thuộc `reply-rules.mts`, yêu cầu AI và fallback thuộc `reply-model.mts`. Giữ điểm thay thế `ReplyEngine.callApi` để test không thực hiện cuộc gọi thật.
- Zalo cá nhân chỉ được cập nhật phiên khi số thế hệ đăng nhập còn hiện hành; khi ngắt phải làm mất hiệu lực callback QR và lịch tự nối lại trước khi dừng listener.

## Tìm tài liệu (FTS và tìm lai local)

- Mặc định là FTS. `RAG_MODE=shadow` chạy thêm hybrid chỉ để ghi thời gian và số lượng; `RAG_MODE=hybrid` dùng kết quả hybrid; `RAG_RERANK=0` tắt chấm lại; `RAG_MODEL_DIR` trỏ tới thư mục model. Rollback: bỏ `RAG_MODE` rồi khởi động lại, không xoá gì.
- Đoạn chỉ khớp ngữ nghĩa luôn `strong: false`. ReplyEngine không đưa đoạn `strong === false` vào câu tự gửi; Social Inbox không coi là có căn cứ. Nguồn mới phải đặt `strong` rõ ràng.
- Chỉ luồng chính đọc ghi SQLite; `domain/rag-worker.mts` chỉ giữ model và ma trận vector. Không chạy inference trong giao dịch.
- Log RAG chỉ ghi thời gian, số lượng, lỗi; không ghi câu hỏi, nội dung hay vector.
- Câu hỏi rộng về tour (rẻ nhất, dưới X triệu, ngày, dịp) do `domain/tour-prices.mts` lọc thẳng từ bảng giá, `KnowledgeBase.search` đặt lên đầu, `strong: true`. Đổi định dạng dòng của `tools/tour-xlsx-to-txt.mjs` thì sửa `TOUR_LINE` theo. Đổi cách cắt đoạn thì tăng `ragIndexVersion` trong `bootstrap.mts`.
- Sửa cách tìm thì đo lại: `npm run build`, `node test/rag-eval.mts --calibrate --model <thư mục>` để gợi ý ngưỡng (tập tune). Câu gõ không dấu không qua vector/rerank (model chấm quá thấp), chỉ dùng FTS kèm lọc mã hàng, `--split eval` để kết luận; thêm `--model <thư mục>` và `--scale 1000|10000|50000`.
