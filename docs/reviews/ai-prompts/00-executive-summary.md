# 00. Tóm tắt

Audit ngày 25/12/2026. Bản ghi được chụp khi HEAD là `e975fc7` cùng thay đổi chưa commit; đã đối chiếu lại với `18490f2`: các commit ở giữa không đổi prompt, luồng trả lời hay kho tri thức. Chỉ đọc mã và chạy thử với API giả. Không sửa mã nguồn, không gọi model thật, không gửi tin.

## Kết luận

Chữ trong prompt phần lớn ổn. Vấn đề nằm ở **dữ liệu ghép vào prompt**: tài liệu nội bộ vào kho của bot, điều cấm mất nhãn, hai giá không rõ giá nào đúng, và AI không được cho biết đơn hàng ra sao. Sửa chữ mà không sửa các chỗ này sẽ không giải quyết được.

Prompt quyết định của bot chính nằm trên máy chủ RevidAPI. Repo không có nội dung đó, nên mọi kết luận về thứ tự ưu tiên và câu trả lời cuối đều có giới hạn.

## Con số

| Mục | Số |
|---|---|
| Prompt và khối chữ gửi AI | 68 (66 trong repo, 2 trên máy chủ) |
| Viết cứng trong mã | 64 |
| Chạy trong luồng thường, chạy có điều kiện | 55, 13 |
| Phát hiện | 36: 1 P0, 13 P1, 19 P2, 3 P3 |
| Tình huống đã chạy | 25 ca yêu cầu và các ca phụ |

## Phải sửa trước

1. **PROMPT-001 (P0):** Tài liệu nội bộ (công nợ, giá vốn, đối thủ) vào dữ liệu trả lời khách.
2. **PROMPT-009, 010:** Kết quả AI bị bác vẫn được lưu, thiếu kết luận vẫn được ghi là đã duyệt.
3. **PROMPT-002, 021:** Ô “cần tránh” gửi không nhãn, hoặc bị cắt mất.
4. **PROMPT-005:** Bot hứa “báo ngay” mà không ai được báo. Đây là hành vi mặc định khi khách hỏi “Áo này bao nhiêu tiền?”.
5. **PROMPT-003:** Hai giá trái nhau gửi cùng lúc, giá cũ được ghi là “hiện tại”.
6. **PROMPT-006:** Khách huỷ đơn, đơn vẫn chờ giao, AI không biết.
7. **PROMPT-007:** Ghi nhớ nội bộ có thể vào tin khách và bài công khai.

## Điểm tốt nên giữ

- Lịch sử, bộ nhớ và câu đệm không lẫn giữa khách.
- Bot im khi nhân viên tiếp quản, kiểm tra cả trước và sau khi gọi AI.
- Câu hỏi giá có dấu mà không có nguồn thì không hỏi AI.
- Giá đổi trong bảng hàng có hiệu lực ngay lượt sau.
- Prompt bình luận nhóm và viết lại bài có đường bỏ qua và kiểm dữ kiện bằng mã.
- Trợ lý không tự vượt được hàng chờ duyệt.

## Chưa kiểm

- Câu trả lời thật của model, chất lượng trước và sau khi viết lại prompt.
- Prompt máy chủ RevidAPI và system của `agy`, ChatGPT, Gemini, Muse.
- Google Sheets thật, chế độ tìm lai bằng vector.
- Token của đúng model đang dùng. Số trong báo cáo là ước lượng cục bộ.

## Tài liệu

[01 Danh mục](01-prompt-inventory.md) · [02 Luồng dựng](02-prompt-assembly-pipeline.md) · [03 Yêu cầu cuối](03-final-ai-requests.md) · [04 Xung đột và phát hiện](04-prompt-conflicts.md) · [05 Chất lượng](05-prompt-quality.md) · [06 Biến](06-template-variables.md) · [07 RAG](07-rag-context.md) · [08 Dữ liệu ngoài](08-external-data-context.md) · [09 Lịch sử, bộ nhớ](09-history-memory.md) · [10 Công cụ](10-tool-calling.md) · [11 Token](11-token-cost-analysis.md) · [12 UI](12-ui-runtime-mapping.md) · [13 Tình huống](13-scenario-evaluation.md) · [14 Kiến trúc](14-proposed-prompt-architecture.md) · [15 Prompt viết lại](15-rewritten-prompts.md) · [16 Inspector](16-prompt-inspector-design.md) · [17 Lộ trình](17-remediation-roadmap.md) · [samples](samples/)
