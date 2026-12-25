# AI Prompt Inspector — kế hoạch triển khai

Nguồn yêu cầu: brief "Implement AI Prompt Inspector" (3 phase). Nhánh làm: `feat/ai-prompt-inspector` trong worktree `.claude/worktrees/ai-inspector`. Không commit, không push, không deploy.

## Global Constraints

- TypeScript strict, không `as any`, không tắt kiểm tra. Đầu vào HTTP là `unknown`, kiểm bằng zod (đã cài).
- Không thêm dependency. Frontend và backend chỉ nói chuyện qua HTTP; `shared/` không phụ thuộc runtime.
- Không tạo pipeline AI thứ hai: preview, playground và test dùng đúng hàm dựng prompt của production.
- Bật Inspector không được đổi payload gửi provider (model, messages, role, nội dung, thứ tự, tools, tham số, format). Lỗi Inspector không được làm hỏng chatbot. Ghi trace không chặn phản hồi.
- Capture mặc định `metadata`. Làm sạch trước khi ghi đĩa; làm sạch lỗi thì chỉ lưu metadata, không bao giờ lưu payload thô.
- Không gọi AI thật, không gửi tin thật, không tạo đơn thật khi phát triển và test. Dữ liệu giả.
- Không hiển thị số liệu giả: thiếu thì `null`/“Unknown”, không phải 0.
- Giao diện tiếng Việt, dùng `frontend/src/shared/ui` và token hiện có (chỉ có light mode).
- Đọc `AGENTS.md` gốc và của module đang sửa; `test/AGENTS.md` trước khi viết test.
- Không commit, không push. Không đụng file ngoài phạm vi task.

## Kiến trúc hiện tại

Không có bảng trace. Các đường gọi model:

| Đường | Nơi gọi | Điểm quan sát cuối |
|---|---|---|
| RevidAPI `/v1/kenh-chat/tra-loi`, `/tu-khoa` | `chat-hub/domain/reply-model.mts` `callReplyApi` | body HTTP. **Prompt hệ thống được ghép trên máy chủ RevidAPI, không có trong repo** |
| RevidAPI `/v1/chat/completions` | `chat-hub/domain/ai-staff.mts`, `post-scheduler.mts`, `market.mts` | body HTTP |
| `agy` CLI qua stdin | `social/ai/agy.ts`, điều phối ở `social/ai/webchat/run.ts` | chuỗi prompt cuối |
| ChatGPT/Gemini/Muse trên trình duyệt | `social/ai/webchat/run.ts` (`askWebChat*`, `makeWebMedia`) | chuỗi gõ vào ô soạn |
| Gemini API / web chat | `video-studio/service.mts` `askAiJson` | body HTTP hoặc chuỗi |

Tool calling chỉ có ở trợ lý Social (`social/ai/agent.ts`, giao thức JSON bằng chữ, tối đa 16 bước). RAG: `chat-hub/domain/knowledge-base.mts` + `ReplyEngine.searchDocuments`. Dữ liệu ngoài: bảng Kho (`erp.findProducts`, đồng bộ Sheets/CSV qua `erp-sync`). Lịch sử/bộ nhớ: `ReplyEngine.loadHistory`/`rememberCustomer`. Không có đăng nhập; tunnel chỉ mở webhook và `/chat-hub` công khai, nên `/api/ai-inspector/*` chỉ cục bộ. Repo này không có tích hợp Botcake trong mã backend.

## Kiến trúc mới

```mermaid
flowchart TD
  IN[Tin khách / tác vụ AI] --> WT[withTrace: AsyncLocalStorage]
  WT --> S[Nguồn: persona, hồ sơ, RAG, Kho, lịch sử, bộ nhớ, tool]
  S --> B[Hàm dựng prompt production]
  B --> RC[recordCall: request cuối + segments]
  RC --> P[Provider]
  P --> RC
  RC --> BUF[Bản ghi trong RAM]
  BUF -->|setImmediate, hàng đợi có giới hạn| RD[Làm sạch + chẩn đoán]
  RD --> DB[(SQLite: ai_traces, ai_model_calls, ai_prompt_segments)]
  DB --> API["/api/ai-inspector (AiInspectorModule)"]
  API --> UI[Drawer Chat Hub, trang AI Inspector, Playground]
```

- `backend/infrastructure/ai-trace/`: ghi nhận, làm sạch, ước lượng token, lưu, retention, chẩn đoán. Module nghiệp vụ chỉ import `index.ts`.
- `backend/modules/ai-inspector/`: HTTP API, phiên bản prompt, playground, regression. Đăng ký trong `app.module.ts` **trước** `SocialModule`.
- `shared/ai-inspector.ts`: hợp đồng kiểu (đã viết, là nguồn chuẩn).

### API ghi nhận (`backend/infrastructure/ai-trace/index.ts`)

```ts
withTrace(meta: {botId; source; executionType; channel?; conversationId?; incomingMessageId?; promptVersionId?}, fn)  // lồng nhau thì dùng trace ngoài
recordCall({botId?, source?, purpose, provider, model, captureBoundary, request: () => unknown, parameters?, segments?: () => SegmentInput[], describe?: (result) => CallOutcome}, run)
  // ngoài withTrace thì tự tạo trace; attempt/retry tự suy từ lần gọi lỗi trước cùng purpose
addRetrieval(record) / addExternal(record) / setMemory(record) / addTool(record)
span(name, label, fn)            // timeline, chạy song song được
linkMessage('incoming'|'outgoing', id, text?)
setOutcome(outcome, postProcessed?)
addNote(text)
captureEnabled(): boolean
flushTraces(): Promise<void>      // cho test và lúc tắt
startAiTrace() / stopAiTrace()    // nạp settings, đánh dấu 'interrupted', hẹn cleanup
```

Luật: không hàm nào ném lỗi do Inspector; `off` thì không gọi `request()`/`segments()`; `fn`/`run` chạy đúng một lần, giá trị trả về và lỗi đi qua nguyên vẹn; không giữ tham chiếu có thể bị sửa (clone lúc capture).

## Data model (migration `010-ai-inspector.sql`)

| Bảng | Nội dung |
|---|---|
| `ai_traces` | cột lọc (bot, source, conversation, message id, status, outcome, provider, model, thời gian, token, cost, đếm call/retry/tool/cảnh báo, bytes, expires) + cột JSON (timeline, retrieval, external, memory, tools, notes) |
| `ai_model_calls` | FK cascade theo trace; request/response JSON đã làm sạch |
| `ai_prompt_segments` | FK cascade theo trace, theo call |
| `ai_diagnostics` | FK cascade theo trace |
| `ai_prompt_versions` | scope, version (UNIQUE cùng scope), content, status draft/published, parent, fingerprint |
| `ai_test_cases`, `ai_test_runs` | định nghĩa/kết quả JSON |
| `ai_inspector_settings` | một hàng JSON |

Index theo `outgoing_message_id`, `(conversation_id, started_at)`, `(bot_id, started_at)`, `started_at`, `expires_at`. Trigger: xoá hàng `conversations` thì xoá trace của cuộc đó. Xoá trace không đụng `messages`. Không tạo trace cho tin cũ.

## HTTP API (lỗi `{ error }`, kiểu lấy từ `shared/ai-inspector.ts`)

Tiền tố `/api/ai-inspector`.

| Method, đường dẫn | Trả về |
|---|---|
| GET/PUT `/settings` | `{settings: InspectorSettings, storageBytes, traceCount}` |
| GET `/traces` (lọc `TraceFilter` qua query) | `Page<TraceSummary>` |
| GET `/stats` (cùng bộ lọc) | `TraceStats` |
| GET `/facets` | `{bots, providers, models}` |
| GET `/messages/:messageId/traces?conversationId=` | `{items: TraceSummary[], captureLevel}` |
| GET `/traces/:id` | `TraceDetail` |
| GET `/traces/:id/calls` | `{items: ModelCallSummary[]}` |
| GET `/calls/:callId` | `ModelCallDetail` |
| GET `/calls/:callId/segments` | `{items: PromptSegment[]}` |
| GET `/calls/:callId/request` | `{request, parameters, captureBoundary}` |
| GET `/calls/:callId/response` | `{response: ModelCallResponse \| null, postProcessed, finalMessage}` |
| GET `/traces/:id/export` | JSON đã làm sạch, `Content-Disposition: attachment` |
| GET `/traces/:id/suggestions` | `{items: Suggestion[]}` |
| DELETE `/traces/:id` | `{ok: true}` |
| DELETE `/traces?before=<ms>&confirm=1` | `{deleted}`; thiếu `confirm=1` → 400 |
| POST `/preview` body `{scope, draft?: Partial<PlaygroundDraft>}` | `PlaygroundResult` (mode `preview`, không gọi AI) |
| GET `/scopes` | `{items: PromptScope[]}` |
| GET/POST `/scopes/:scope/versions` | `{items: PromptVersion[]}` / tạo draft `{content, changeSummary, parentVersionId?}` |
| PUT `/versions/:id` `{content, changeSummary, expectedFingerprint}` | chỉ draft; lệch → 409 |
| DELETE `/versions/:id` | chỉ draft |
| POST `/versions/:id/publish` `{expectedLiveFingerprint}` | ghi vào cấu hình thật; lệch → 409 |
| POST `/versions/:id/restore` `{expectedLiveFingerprint}` | tạo phiên bản published mới từ bản cũ (rollback) |
| GET `/playground/draft?traceId=&scope=` | `{draft: PlaygroundDraft, notes}` |
| POST `/playground/run` `{draft, mode, mockResponse?, confirmLive?}` | `PlaygroundResult`; `live` cần `liveTestEnabled` **và** `confirmLive: true`, không thì 403 |
| GET/POST `/tests`, PUT/DELETE `/tests/:id` | `{items: TestCase[]}` / `TestCase` |
| POST `/tests/seed` | `{added}` (20 mẫu dữ liệu giả, chỉ khi người dùng bấm) |
| POST `/tests/run` `{scope, caseIds?, versionId?, mode, confirmLive?}` | `TestRun` |
| GET `/tests/runs` | `{items: TestRun[]}` |

## UI

- Trang hub `ai`, tab `ai-inspector` (`/ai/inspector`) với views: Lịch sử (kèm thống kê, phân tích token, cảnh báo), Playground, So sánh, Phiên bản, Kiểm thử, Cài đặt.
- Drawer phải (dựa trên `Dialog`, rộng được, có toàn màn hình) mở từ nút “Kiểm tra AI” trên tin `role: bot` trong `chat-hub/inbox/conversation-view.tsx`. Tab: Tổng quan, Prompt, Messages, Kiến thức, Dữ liệu ngoài, Bộ nhớ, Công cụ, Chẩn đoán, Request, Response, Token. Tải chi tiết khi mở tab.
- “Xem trước Prompt” cạnh nút Lưu ở `chat-hub/reply-settings.tsx`, gửi bản nháp chưa lưu.

## Privacy model

`off` không thu; `metadata` chỉ số liệu, nguồn, độ dài (không nội dung); `redacted` nội dung đã che (khoá, token, cookie, mật khẩu, SĐT, email, địa chỉ, thẻ/tài khoản, tên khách ở trường riêng, data URI). Áp cho request, response, segment, tool, RAG, dữ liệu ngoài, lỗi, export. Không có người dùng/RBAC: biên quyền là “chỉ máy này” (guard sẵn có); live test tắt mặc định và cần xác nhận; xoá hàng loạt cần `confirm=1`; `AI_INSPECTOR=off` tắt hẳn. Retention 7 ngày, trần payload/trace/tổng dung lượng, cleanup theo lô.

## Chẩn đoán

`PROMPT_001`–`PROMPT_024` như brief, mỗi rule một hàm thuần có test. Rule chỉ phát cảnh báo khi trace có dữ liệu cần thiết. Xung đột ngữ nghĩa chỉ ghi “Potential Conflict”. Không gọi LLM.

## Phân công và thứ tự

| Task | Việc | File sở hữu | Chạy |
|---|---|---|---|
| T1 | Hạ tầng trace, API Phase 1–2, chẩn đoán | `backend/infrastructure/ai-trace/`, `backend/modules/ai-inspector/`, migration 010, `app.module.ts`, `test/ai-inspector-*.test.mts` | song song T3 |
| T3 | UI Phase 1–2 | `frontend/`, `shared/nav.ts` | song song T1 |
| T2 | Gắn capture vào pipeline + hàm preview | chat-hub domain, social/ai, video-studio, `test/ai-inspector-pipeline*.test.mts` | sau T1 |
| T4 | Backend Phase 3 | `backend/modules/ai-inspector/`, public API của module sở hữu prompt | sau T2 |
| T5 | UI Phase 3 | `frontend/` | song song T4 |
| T6 | Review bảo mật + chất lượng, sửa | theo phát hiện | sau T5 |
| T7 | E2E trình duyệt với dữ liệu giả, tài liệu `docs/ai-prompt-inspector/` | test, docs | cuối |

## Testing

Unit: capture, nguồn, role, token, làm sạch, vòng đời trace, từng rule, phiên bản, diff, assertion, retention, giới hạn. Integration: tin → AI → trace → API; RAG; Kho; tool; retry/fallback; lỗi provider; lỗi ghi; migration; cleanup; publish/rollback/xung đột. Hồi quy bắt buộc: request giống hệt giữa OFF/METADATA/REDACTED; hai cuộc song song không lẫn; secret không xuất hiện trong DB/API/export; playground không gửi tin, không tạo đơn. Lệnh: `npm run typecheck`, `npm run build`, `npm run build:frontend`, `node --test test/*.test.mts`.

## Acceptance

Theo mục 6.10, 7.8, 8.6 của brief; bảng Definition of Done được điền trong báo cáo cuối sau khi kiểm thật.

## Rulings

- Worktree riêng vì phiên khác đang sửa và build trên checkout chính. Giá: khi gộp phải merge tay phần trùng.
- Không commit theo brief; gói review là diff worktree.
- Một agent review mỗi đợt thay vì mỗi task. Giá: lỗi phát hiện muộn hơn.
- Drawer hiện nút trên mọi tin bot; tin không có trace báo lý do. Tránh truy vấn theo từng tin.
