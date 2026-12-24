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

## Kết quả đo 2026-12-23

Máy: i5-12400F (12 luồng), 32 GB, Windows 11, Node 26.13.0. Mã: nhánh `feat/local-hybrid-rag` trên gốc 1de2113. Tập giả lập `test/fixtures/rag-eval.json`, phần `eval` (78 câu). Ngưỡng chỉnh trên phần `tune` ở kho 20 đoạn. Đoạn nhiễu ở kho lớn là câu ghi chép giả giống nhau.

| Bộ | Model (revision) | Ngưỡng cosine / rerank |
| --- | --- | --- |
| small | Xenova/multilingual-e5-small@761b726dd3 int8 + cross-encoder/mmarco-mMiniLMv2-L12-H384-v1@1427fd6529 quint8 | 0,851 / -6,39 |
| std | intfloat/multilingual-e5-small@614241f622 + mmarco như trên | 0,849 / -6,39 |
| bge | e5 int8 + onnx-community/bge-reranker-v2-m3-ONNX@6f5ff65298 int8 | 0,851 / -11,02 |

Kho 10.000 đoạn:

| Chế độ | Đúng top 3 | Diễn đạt khác | MRR@3 | Trả nhầm khi thiếu đáp án | p95 |
| --- | --- | --- | --- | --- | --- |
| FTS | 70,0% | 31,6% | 0,653 | 38,9% | 9 ms |
| hybrid small | 83,3% | 47,4% | 0,808 | 55,6% | 34 ms |
| hybrid std | 83,3% | 47,4% | 0,817 | 55,6% | 57 ms |
| hybrid + rerank small | 83,3% | 52,6% | 0,764 | 55,6% | 361 ms |
| hybrid + rerank std | 86,7% | 57,9% | 0,767 | 55,6% | 335 ms |
| hybrid + rerank bge | 83,3% | 52,6% | 0,797 | 55,6% | 614 ms |

RAM tăng tối đa 1,2 GB. Lập chỉ mục 10.000 đoạn: int8 70 s, std 114 s. 50.000 đoạn (small): 651 s, p95 hybrid 113 ms, DB 120 MB.

| Tiêu chí | Kết luận |
| --- | --- |
| Hybrid tăng ≥ 10 điểm ở nhóm diễn đạt khác, không giảm mã hàng | Đạt (+15,8; mã hàng 100%) |
| Rerank tăng MRR@3 ≥ 0,03 | Không đạt ở cả ba bộ |
| Không tăng tỷ lệ trả nhầm | Không đạt (38,9% → 55,6%) |
| 0 lần tự gửi sai | Không đạt: FTS đã có 12 đoạn mạnh sai, hybrid giữ nguyên |
| p95 và RAM | Đạt |

Kết luận: giữ FTS mặc định. Nếu thử thì dùng `shadow`, int8 là đủ (về rerank xem mục chỉnh ngưỡng bên dưới, thay cho khuyến nghị tắt rerank trước đó). Đoạn chỉ khớp ngữ nghĩa là `strong: false` nên bot Kênh Chat không dùng; lợi ích hiện chỉ tới nháp Social Inbox, còn chế độ `hybrid` lại tắt mở rộng từ khoá của bot.

Chạy được với `node --permission` không cấp mạng; quyền này không kiểm soát mã native của ONNX Runtime.

Chưa rõ nguyên nhân: 2 lần `rag-eval.mts` chạy từ Git Bash chạy xong JavaScript nhưng tiến trình không thoát (còn 1 luồng, tới khi shell cha bị dừng). 56 lượt chạy lại và 7 lượt đo sau đó không tái hiện. Cần thử tắt ứng dụng nhiều lần trước khi bật `hybrid` trên desktop.

### Chỉnh ngưỡng (bộ small)

Ngưỡng chọn trên phần `tune`, kho 10.000 đoạn: cosine 0,856, rerank -5,05 (`rag-eval.mts --calibrate --scale 10000`). Luật chọn: giữ diễn đạt khác ≥ FTS + 10 điểm và top 3 không kém FTS, rồi lấy trả nhầm thấp nhất. Ngưỡng cosine chỉ lọc nhánh vector; muốn trả nhầm thấp hơn FTS phải nhờ ngưỡng rerank.

Kết quả trên `eval`, kho 10.000 đoạn:

| | FTS | hybrid + rerank, ngưỡng cũ | ngưỡng mới |
| --- | --- | --- | --- |
| Đúng top 3 | 70,0% | 83,3% | 76,7% |
| Diễn đạt khác | 31,6% | 52,6% | 47,4% |
| Không dấu | 100% | 90% | 80% |
| Trả nhầm khi thiếu đáp án | 38,9% | 55,6% | 16,7% |
| Đoạn mạnh sai | 12 | 11 | 7 |
| MRR@3 | 0,653 | 0,764 | 0,708 |

- Phải bật rerank (mặc định). p95 khoảng 105 ms.
- Câu không dấu từng bị ngưỡng rerank loại mất đoạn đúng (100% → 80%): cùng một đoạn, bỏ dấu thì điểm rerank tụt khoảng 8 và cosine thường dưới ngưỡng. Đã sửa, xem bên dưới.
- Ngưỡng rerank nằm sát một bậc nhảy, tập chỉ có 18 câu không đáp án: tune 5,6% nhưng eval 16,7%. Phải chỉnh lại trên câu hỏi thật.
- Bộ std và bge chưa chỉnh lại.

Sau khi cho câu không dấu chỉ dùng FTS kèm lọc mã hàng (không qua vector, rerank), ngưỡng giữ nguyên, `eval` kho 10.000 đoạn: đúng top 3 80,0%, diễn đạt khác 47,4%, không dấu 100%, trả nhầm 16,7%, đoạn mạnh sai 6, MRR@3 0,750, p95 78 ms. Không nhóm câu nào thấp hơn FTS. Câu tiếng Anh cũng không có dấu nên đi cùng đường này (chưa đo).
