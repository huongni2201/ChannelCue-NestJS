# API `/api/ai-inspector`

Kiểu: `shared/ai-inspector.ts`. Lỗi: `{ error }`. Chỉ trả lời khi `Host` là máy này và request không đi qua đường hầm (403); lệnh ghi từ Origin lạ bị cổng chung chặn. Trả `Cache-Control: no-store`.

| Method, đường dẫn | Trả về / ghi chú |
|---|---|
| GET, PUT `/settings` | `{settings, storageBytes, traceCount}` |
| GET `/traces` | `Page<TraceSummary>`; query `botId, conversationId, provider, model, search, status, from, to, hasWarnings, hasRetry, page, pageSize≤100` |
| GET `/stats` | cùng bộ lọc |
| GET `/facets` | `{bots, providers, models}` |
| GET `/messages/:messageId/traces?conversationId=` | `{items, captureLevel}` |
| GET `/traces/:id`, `/traces/:id/calls` | chi tiết / danh sách lần gọi |
| GET `/calls/:callId`, `/segments`, `/request`, `/response` | theo lần gọi |
| GET `/traces/:id/export` | tải JSON đã che |
| GET `/traces/:id/suggestions` | `{items}` |
| DELETE `/traces/:id` | `{ok}` |
| DELETE `/traces?before=<ms>&confirm=1` | `{deleted}`; thiếu `confirm=1` → 400 |
| POST `/preview` `{scope, draft?}` | `PlaygroundResult`, không gọi AI |
| GET `/playground/draft?scope=&traceId=` | `{draft, notes}` |
| POST `/playground/run` `{draft, mode, mockResponse?, confirmLive?}` | `live` cần cài đặt bật **và** `confirmLive: true`, không thì 403 |
| GET `/scopes` | `{items: PromptScope[]}` |
| GET, POST `/scopes/:scope/versions` | liệt kê / tạo nháp `{content, changeSummary, parentVersionId?}` |
| PUT, DELETE `/versions/:id` | chỉ nháp; PUT cần `expectedFingerprint`, lệch → 409 |
| POST `/versions/:id/publish`, `/restore` | `{expectedLiveFingerprint}`, lệch → 409 |
| GET, POST `/tests`; PUT, DELETE `/tests/:id` | test case; khi lưu, khoá và dữ liệu cá nhân bị che |
| POST `/tests/seed` | `{added}`: 20 mẫu dữ liệu giả, không nhân đôi |
| POST `/tests/run` `{scope, caseIds?, versionId?, mode, confirmLive?}` | `TestRun`; live tối đa 20 test |
| GET `/tests/runs` | 20 lượt gần nhất |
