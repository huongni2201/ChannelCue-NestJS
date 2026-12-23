# Nâng cấp RAG chạy local cho ChannelCue

Trạng thái đề xuất. Mục tiêu là tìm đúng tài liệu tiếng Việt khi khách diễn đạt khác, giữ độ chính xác với mã hàng và chính sách, chạy được trên Windows chỉ có CPU. Bật từng bước sau khi đo trên máy đích.

## Phạm vi và quyết định

- Toàn bộ bước lập chỉ mục, embedding, tìm kiếm và xếp hạng lại chạy trên máy, kể cả khi mất mạng. Cài gói model từ thư mục local, không tự tải. Tắt gọi AI mở rộng từ khóa trong chế độ này. Việc nhập URL, kết nối kênh và sinh câu trả lời là luồng riêng. Muốn chat hoàn toàn offline phải cấu hình thêm mô hình sinh local và chặn fallback cloud.
- Chat Hub sở hữu kho chung. Giữ SQLite FTS5, từ đồng nghĩa, nguồn sản phẩm riêng và hợp đồng trả về cho Social. Dùng một worker CPU trong tiến trình backend, không cần dịch vụ vector. Chỉ luồng sở hữu DB đọc ghi SQLite vì kết nối hiện tại khóa độc quyền.
- Thử ONNX Runtime trên CPU với multilingual-e5-small cho embedding và bge-reranker-v2-m3 làm đối chứng reranking. Đây là ứng viên cần đo. Ưu tiên bản lượng tử hóa đã kiểm chứng, so với bản chuẩn trên tiếng Việt. Nếu reranker quá nặng, thử cross-encoder đa ngôn ngữ nhỏ hơn hoặc chỉ bật hybrid. Kiểm tra giấy phép phân phối, tokenizer, tiền tố query/passage, pooling, chiều vector và tương thích runtime trước khi chốt gói.
- Giữ cách chia đoạn hiện tại cho lần đo đầu. Kiểm tra riêng lỗi cắt cuối câu trước bước nhảy 580 ký tự có thể bỏ sót văn bản. Nếu sửa, đo lại FTS với cùng tập chunk trước khi so với hybrid.

## 1. Đo mốc ban đầu

- [ ] Tiếp nối [kế hoạch RAG trước](2026-12-22-rag-and-safe-auto-reply.md). Đối chiếu tiêu chí cũ trên 15% câu trượt do diễn đạt khác. Chưa có số đo xác nhận. Kiểm tra [score-search](../../../backend/modules/chat-hub/score-search.mts) chạy độc lập với DB thử đã migrate và đóng DB khi xong.
- [ ] Tạo ít nhất 150 câu giả lập có nhãn nguồn và đoạn đúng, gồm diễn đạt khác, không dấu, lỗi gõ, mã SKU gần giống, giá, phủ định, chính sách mâu thuẫn và ít nhất 30 câu không có đáp án. Tách tập chỉnh ngưỡng và tập đánh giá theo nhóm ý định. Không dùng lại câu đã chọn từ đồng nghĩa để kết luận.
- [ ] Đo cùng dữ liệu cho FTS hiện tại, vector riêng, hybrid và hybrid có reranker. Ghi tỷ lệ tìm đúng trong top 3, MRR@3, tỷ lệ trả nhầm khi thiếu đáp án, số lượt tự gửi sai, p50/p95, RAM đỉnh, dung lượng DB và tốc độ lập chỉ mục. Tách khởi động lạnh và chạy nóng trên kho 1k, 10k, 50k đoạn. Ghi cấu hình máy, phiên bản model và mã nguồn.

## 2. Lưu vector và cập nhật dữ liệu

- [ ] Thêm migration số tiếp theo trong [backend/migrations](../../../backend/migrations). Giữ nguyên documents, document_chunks và FTS. Tạo chunk_embeddings với khóa chính (chunk_id, model_key), khóa ngoại tới document_chunks.id ON DELETE CASCADE, dimensions, vector BLOB Float32 little-endian chuẩn hóa L2 và thời điểm tạo. model_key định danh cả trọng số, tokenizer và cách xử lý đầu vào. Không trộn vector khác phiên bản.
- [ ] Lưu thế hệ kho và model đang hoạt động trong SQLite. Mỗi lần lưu, xóa hoặc reindex ở [KnowledgeBase](../../../backend/modules/chat-hub/domain/knowledge-base.mts) tăng thế hệ trong cùng transaction. Sau commit báo worker đồng bộ. Tìm các chunk thiếu vector theo model để backfill từng lô nhỏ, ưu tiên câu hỏi trực tiếp. Không chạy inference trong transaction. Khởi động lại tiếp tục từ phần thiếu.
- [ ] Trước khi ghi kiểm tra chunk còn tồn tại và model còn hợp lệ. Ghi idempotent, bỏ kết quả muộn, giới hạn retry và cách ly lỗi cố định. Khi đổi model, tạo chỉ mục song song, chuyển nguyên tử sau kiểm tra độ phủ và chất lượng. Giữ bản cũ để rollback rồi mới dọn.
- [ ] Worker giữ ma trận vector liên tục trong RAM, tìm cosine chính xác bằng tích vô hướng và giữ top K. 10.000 đoạn × 384 chiều × 4 byte khoảng 14,6 MiB riêng vector, chưa gồm model và bộ nhớ tạm. Chỉ cân nhắc ANN khi đo thấy quét tuyến tính vượt ngân sách. Khi worker chậm đồng bộ, dùng FTS và kiểm tra lại ID cùng thế hệ trước khi trả kết quả.

## 3. Hợp nhất và xếp hạng

1. Chạy FTS5 với quy tắc hiện có và embedding câu hỏi gốc có dấu song song. Nhúng tiêu đề cùng nội dung gốc của đoạn. Lấy tối đa 20 ứng viên mỗi nhánh, giữ thứ tự và bằng chứng từ khóa riêng.
2. Gộp theo chunk_id bằng Reciprocal Rank Fusion. Điểm là tổng 1/(60 + thứ hạng) với thứ hạng từ 1, nhánh vắng đóng góp 0. Ưu tiên mã sản phẩm khớp chính xác, loại mã mâu thuẫn khi xác định chắc chắn. Phá hòa bằng ID.
3. Chấm lại tối đa 8 cặp câu hỏi và đoạn bằng cross-encoder local theo lô. Loại đoạn trùng lặp, áp ngưỡng liên quan hiệu chỉnh riêng theo model và chế độ. RRF chỉ dùng để sắp thứ tự. Cho phép trả danh sách rỗng khi thiếu căn cứ. Giữ tối đa 3 đoạn và 2.400 ký tự trước khi ghép sản phẩm.
4. Thiếu model, vector lỗi, worker bận hoặc hết thời gian thì dùng FTS hiện tại. Nếu chỉ reranker lỗi, dùng hybrid khi đã có ngưỡng riêng được kiểm chứng, nếu chưa thì dùng FTS. Giới hạn hàng đợi, hủy kết quả quá hạn và giải phóng worker khi stop. Không gọi mạng để khắc phục lỗi.

## 4. An toàn khi trả lời

- [ ] Tích hợp tại [bootstrap](../../../backend/modules/chat-hub/bootstrap.mts) để cả hai kênh dùng cùng bộ tìm kiếm. Giữ nguồn và ưu tiên sản phẩm hiện có. Trả strong rõ ràng trên từng đoạn. Kết quả chỉ khớp ngữ nghĩa luôn là strong=false trong lần phát hành đầu. Không nâng thành mạnh chỉ vì điểm rerank cao.
- [ ] [Social Inbox](../../../backend/modules/social/social/inbox.ts) hiện coi strong khác false là có căn cứ. Kiểm tra riêng nguồn sản phẩm trước khi siết điều kiện. Trong [ReplyEngine](../../../backend/modules/chat-hub/domain/reply-engine.mts), chặn tự gửi nếu chỉ có bằng chứng yếu trước khi sinh hoặc trả câu đã cache. Chuyển sang nháp hoặc báo thiếu kiến thức theo khả năng từng kênh. Không để đoạn yếu bổ sung thông tin chưa xác thực vào câu tự gửi.
- [ ] Gắn thế hệ kho, chế độ và phiên bản model vào khóa cache câu trả lời. Bỏ cache khi chuyển chế độ hoặc sửa/xóa tài liệu. Không cache câu từ bằng chứng yếu. Kiểm tra lại thế hệ khi inference kết thúc để tránh ghi câu cũ dưới khóa mới.

## 5. Đóng gói, kiểm thử và phát hành

- [ ] Gói model tùy chọn có manifest phiên bản, checksum, giấy phép và tệp tokenizer. Kiểm tra khi cài và khi đổi model. Đặt ngoài thư mục cài đặt, tách khỏi DB và dữ liệu demo. Kiểm tra desktop stage, native binary, đường dẫn có dấu và khoảng trắng, phục hồi backup trên máy thiếu model. Chỉ ghi thời gian, số lượng và mã lỗi, không ghi câu hỏi, nội dung hoặc vector.
- [ ] Dùng withTestDb và model giả để kiểm tra migration DB mới/cũ, lưu trùng tên, xóa khi đang nhúng, reindex, mất điện, đổi model, sai chiều, NaN, timeout, cache cũ, hai kênh và trường hợp không có đáp án. Chạy npm run typecheck, npm run build rồi node --test test/chat-hub-rag.test.mts test/chat-hub-domain-db.test.mts test/chat-hub-reply-engine.test.mts test/inbox-knowledge.test.mts. Thêm test mới vào lượt chạy.
- [ ] Chạy npm test trong bản cô lập. Kiểm thử riêng với model thật và mạng bị chặn, gồm khởi động lạnh, truy vấn đồng thời backfill, tắt và mở lại. Chạy npm run desktop:dist, npm run verify:release và npm run test:desktop:e2e với profile thử. Cập nhật hướng dẫn module và kiến trúc khi triển khai.
- [ ] Triển khai theo thứ tự FTS mặc định → chạy song song chỉ đo → hybrid cho nháp → bật rerank nếu có lợi → cân nhắc tự gửi trong đợt riêng. Chỉ đo song song trên dữ liệu thử hoặc máy đã bật tính năng. Rollback bằng chuyển về FTS, dừng worker và vô hiệu cache, không xóa tài liệu.

### Tiêu chí nghiệm thu đề xuất

| Hạng mục | Điều kiện trên tập đánh giá riêng |
| --- | --- |
| Hybrid | Tỷ lệ đúng top 3 nhóm diễn đạt khác tăng ít nhất 10 điểm phần trăm so với FTS, không giảm nhóm mã hàng |
| Reranking | MRR@3 tăng ít nhất 0,03 so với hybrid, không làm giảm tỷ lệ đúng top 3 |
| An toàn | Không tăng tỷ lệ trả nhầm câu thiếu đáp án, 0 lần tự gửi sai trong bộ thử, 0 kết quả từ tài liệu đã xóa |
| Máy CPU mục tiêu, 10k đoạn | p95 chạy nóng dưới 500 ms cho hybrid, dưới 1.500 ms có rerank, RAM tăng tối đa 2 GiB. Tính riêng truy xuất, không tính sinh câu trả lời |
| Offline | Không có yêu cầu mạng từ pipeline RAG. Thiếu cả hai model vẫn tìm được bằng FTS |

Các ngưỡng là mục tiêu thử nghiệm. Nếu một tầng không đạt, giữ chế độ gần nhất đã đạt và ghi nguyên nhân trước khi bật mặc định.
