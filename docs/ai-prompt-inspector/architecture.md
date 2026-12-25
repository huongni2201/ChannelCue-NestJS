# Kiến trúc

```mermaid
flowchart TD
  IN[Tin khách / tác vụ AI] --> WT[withTrace: AsyncLocalStorage]
  WT --> B[Hàm dựng prompt production]
  B --> RC[recordCall: request cuối + segments]
  RC --> P[Provider]
  P --> RC
  RC --> BUF[Bản ghi trong RAM]
  BUF -->|setImmediate, hàng đợi ≤ 200| RD[Gắn phiên bản, chẩn đoán, che, cắt]
  RD --> DB[(SQLite ai_*)]
  DB --> API["/api/ai-inspector"]
  API --> UI[Ngăn Kiểm tra AI, trang AI Inspector]
```

## Phần

| Nơi | Việc |
|---|---|
| `backend/infrastructure/ai-trace/` | Ghi nhận, che, ước token, lưu, hạn lưu, chẩn đoán, đăng ký prompt. Module nghiệp vụ chỉ import `index.ts` |
| `backend/modules/ai-inspector/` | HTTP API, phiên bản, playground, kiểm thử, gợi ý |
| `shared/ai-inspector.ts` | Hợp đồng kiểu giữa hai phía |
| `frontend/src/features/ai-inspector/` | Giao diện |

Module sở hữu prompt tự đăng ký `PromptOwner` (`registerPromptOwner`) khi khởi động và gỡ khi dừng:
`chat-hub.persona` (chat-hub `bootstrap.mts`), `social.chatbot-persona` và `social.outreach-prompt` (social `ai/prompt-owners.ts`).
AI Inspector đọc/ghi/xem trước qua đối tượng này nên không có đường dựng prompt thứ hai.

## Điểm chụp

| `captureBoundary` | Nơi | Là gì |
|---|---|---|
| `revidapi-kenh-chat-body` | chat-hub `reply-model.mts` | body HTTP gửi RevidAPI (chưa có prompt hệ thống) |
| `openai-chat-body` | `ai-staff.mts`, `post-scheduler.mts` | body `/v1/chat/completions` |
| `gemini-api-body` | video-studio `service.mts` | body gửi Gemini API |
| `webchat-composer`, `agy-stdin` | social `ai/webchat/run.ts` | chuỗi gõ vào trang chat / đưa vào `agy` |
| `media-prompt` | `webchat/run.ts`, `webchat/video.ts` | prompt tạo ảnh/video |

## Luật của bộ ghi

- Không hàm ghi nhận nào ném lỗi ra người gọi; hàm của nghiệp vụ chạy đúng một lần, giá trị và lỗi đi qua nguyên vẹn.
- Chụp bản sao, không giữ tham chiếu. Mức `off` thì không gọi hàm dựng request/segments.
- Ghi đĩa sau luồng nghiệp vụ; hàng đợi đầy thì bỏ trace, ghi cảnh báo.
- Bật Inspector không đổi payload gửi provider (`test/ai-inspector-pipeline.test.mts` so OFF/METADATA/REDACTED cho đường trả lời Kênh Chat).
