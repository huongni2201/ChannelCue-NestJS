# Dữ liệu

Migration `backend/migrations/010-ai-inspector.sql`.

| Bảng | Nội dung | Xoá |
|---|---|---|
| `ai_traces` | Một lượt: bot, hội thoại, tin vào/ra, trạng thái, token, chi phí, đếm, hạn; cột JSON timeline, retrieval, external, memory, tools, notes | Hết hạn, vượt trần, xoá tay, xoá hội thoại |
| `ai_model_calls` | Từng lần gọi: provider, model, attempt, request/response đã che | Theo trace |
| `ai_prompt_segments` | Đoạn prompt theo nguồn | Theo trace |
| `ai_diagnostics` | Cảnh báo | Theo trace |
| `ai_prompt_versions` | scope, số, nội dung **nguyên văn**, trạng thái, bản cha, fingerprint | Chỉ xoá được nháp |
| `ai_test_cases` | Định nghĩa test (tối đa 500) | Xoá tay |
| `ai_test_runs` | Kết quả (giữ 100 lượt gần nhất) | Tự động |
| `ai_inspector_settings` | Một hàng JSON | — |

## Cài đặt mặc định

`captureLevel: metadata`, `retentionDays: 7`, `maxPayloadKB: 64`, `maxTraceKB: 512`, `maxTotalMB: 100`, `cleanupMinutes: 60`, `sampleRate: 1`, `liveTestEnabled: false`, `tokenBudget: 0` (không cảnh báo).
Đổi `retentionDays` áp cả cho trace cũ. Cài đặt lưu bị hỏng thì tắt thu thập.

## Vòng đời

- Trace đang chạy chỉ có mã và thời gian; khởi động lại thì đánh dấu `interrupted`.
- Trigger xoá trace khi xoá hàng `conversations`. Xoá trace không đụng `messages`.
- **Xoá bot hoặc tài khoản mạng xã hội không xoá trace ngay**; trace đó hết theo hạn lưu.
