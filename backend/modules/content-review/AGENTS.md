# Hội đồng AI — đánh giá bài trước khi vào Chờ duyệt

Luồng: ý đã chọn → phiên (kế hoạch V1) → vòng góp ý → chủ kênh chốt kế hoạch → Người làm viết → vòng góp ý → chốt nội dung → bài `review`. Kế hoạch gốc: [personal-ai-review](../../../docs/superpowers/plans/2026-12-28-personal-ai-review.md).

## Tệp

- `engine.ts` điều phối: thứ tự lượt, điều kiện dừng và mọi thao tác của chủ kênh (`applyAction`). `prompts.ts` dựng lời gửi và đọc JSON trả về, không gọi AI.
- `store.ts` giữ ba bảng `review_*`. `post-handoff.ts` nối ý tưởng và bài viết qua `social/public-api.ts`.
- `live.ts` là đường gọi thật; `codex-cli.ts`, `claude-cli.ts`, `cli-process.ts`, `connections.ts` giữ điều kiện và tiến trình CLI. `engine.ts` chỉ nhận `ask` được truyền vào nên test dùng AI giả.

## Luật không được nới

- App không tự duyệt, lên lịch hay đăng. AI không chốt bước ở bất kỳ chế độ nào.
- Không tự gửi lại, không đổi sang nhà cung cấp, API hay tài khoản khác khi lỗi. Lượt đã gửi tính vào giới hạn kể cả khi lỗi; chưa gửi được (`NotSentError`) thì không tính.
- Kiểm điều kiện trước mỗi lượt. Trang trạng thái không gửi prompt. Claude chỉ dành cho chủ máy, không đưa vào bản cài phát cho người khác.
- Tiến trình CLI chạy trong thư mục tạm trống, không công cụ, đã lọc biến môi trường tính phí. Thấy sự kiện dùng công cụ thì dừng và bỏ kết quả. Không ghi email hay kết quả CLI thô vào log.
- Chốt lại chỉ ghi vào bài còn chờ duyệt hoặc bị từ chối, và không ghi đè bản chủ kênh đã sửa tay ở màn duyệt (so với `reviewContent` trên bài).
- Phiên đổi hoặc bị dừng trong lúc kiểm kết nối thì không gửi lượt nào.
- `codex-cli.ts` tách khỏi `social/ai/codex.ts` vì thêm chặn phí và hủy giữa chừng. Ghế Gemini luôn dùng model Gemini mặc định, không theo model chọn riêng cho từng việc.
- Mọi quyết định kiểm `revision`; kết quả về muộn chỉ lưu để tham khảo. Riêng `stop` không kiểm, để bấm được khi vòng đang đổi phiên.
- Che SĐT trước khi gửi AI, bọc dữ liệu bằng `dataBlock`, kèm `NO_INVENT_RULE`. Hai bên góp ý không thấy ý của nhau.
- Tranh luận phải có điểm dừng: bản Người làm sửa chỉ được kiểm lại theo ý cũ (`reviewTask`), lượt kiểm chỉ được chặn hoặc ghi chú, cả hai bên cùng kiểm. Chế độ tự sửa lặp tối đa `MAX_FIXES` lần rồi giao chủ kênh phân xử; hỏi trước thì mỗi lần bấm sửa một lần. Chỉ báo “đồng thuận” khi cả hai bên góp ý đều có kết quả và không còn ý.

- Mỗi ghế phản biện giữ ý ở lượt đọc được gần nhất trên bản đang xét (`actionable` và `openFindings` ở giao diện phải giống nhau). Chỉ tự sửa khi cả hai ghế phản biện đã đọc bản đó trong vòng này; Người làm không tính.

## Kiểm chứng

Build rồi chạy `node --import ./test/helpers/env.mts --test test/content-review-*.test.mts test/review-cli.test.mts`. Không test nào gọi AI thật. Thử CLI thật là việc của chủ máy, theo mục “Trước khi dùng thật” của kế hoạch.
