# 12. Từ giao diện tới prompt

| Cấu hình UI | API field | DB field | Runtime field | Vị trí trong prompt | Có hiệu lực | Bị ghi đè bởi |
|---|---|---|---|---|---|---|
| Bot là ai, xưng hô [reply-settings.tsx:21](../../../frontend/src/features/chat-hub/reply-settings.tsx#L21) | `persona` | cấu hình Kênh Chat | `config.persona` | Đầu `vai_tro` | Có, trừ câu đang đệm | Máy chủ: không rõ |
| Model AI | `model` | như trên | `config.model` | `model` | Có, trừ câu đang đệm | Model dự phòng khi hết giờ |
| Hỏi nhanh | `quickReplies` | như trên | `findQuickAnswer` | Không vào prompt | Có | Tin có ảnh hoặc dồn nhiều tin |
| Giờ hoạt động, câu ngoài giờ | `activeHours`, `afterHoursReply` | như trên | `replyBlocker` | Không vào prompt | Có | – |
| Câu khi AI lỗi | `onErrorReply` | như trên | `handleAiFailure` | Không vào prompt | Một phần | Lỗi 402, 403, chữ rỗng, lỗi ngoài AI |
| Hỏi chủ khi không biết | `askOwnerWhenUnsure` | như trên | `askOwner` | Không vào prompt | Có, khi đã nối chủ | – |
| Câu trong lúc chờ [reply-settings.tsx:35](../../../frontend/src/features/chat-hub/reply-settings.tsx#L35) | `waitingReply` | như trên | `respond` | Không vào prompt | Có, **kể cả khi tắt hỏi chủ** | – |
| Độ dài tối đa [reply-settings.tsx:39](../../../frontend/src/features/chat-hub/reply-settings.tsx#L39) | `maxOutputTokens` | như trên | `max_tokens` | Tham số | Không, khi dưới 600 | `Math.max(…, 600)` |
| Hồ sơ: tên, ngành, sản phẩm, giọng, cần tránh [business-profile-card.tsx:55](../../../frontend/src/features/chat-hub/business-profile-card.tsx#L55) | `businessProfile` | như trên | `profile` | Cuối `vai_tro`; `context()`; trợ lý | Có, mất nhãn ở bot và trợ lý | Cắt 1.200 ký tự |
| Hồ sơ: khách hàng, điểm khác biệt | như trên | như trên | – | Chỉ Social | **Không** với bot Kênh Chat | – |
| Giọng chatbot [chatbot.tsx:43](../../../frontend/src/features/javis/chatbot.tsx#L43) | `persona` ở `/api/brain/chatbot` | `brain.chatbot.persona` | `context()` | Mọi luồng Social | Có với Social, **không** với Kênh Chat | – |
| Tự soạn gợi ý [chatbot.tsx:42](../../../frontend/src/features/javis/chatbot.tsx#L42) | `autoSuggest` | `brain.chatbot.autoSuggest` | hàng đợi gợi ý | Không vào prompt | Có | Chế độ chăm sóc “tự động” có thể tự gửi, trái với chữ “vẫn chờ bạn bấm gửi” |
| Ghi nhớ Bộ não [brain.tsx:30](../../../frontend/src/features/javis/brain.tsx#L30) | `/api/brain/notes` | `brain.notes` | `context()` | 6 trong 9 luồng Social | Một phần | `notes: false`; không tới Kênh Chat |
| Brief trợ lý | cài đặt trợ lý | `settings.agent.brief` | `context()`, `systemPrompt` | Đầu khối | Có | – |
| Prompt chiến dịch [editor.tsx:42](../../../frontend/src/features/campaigns/editor.tsx#L42) | `aiPrompt` | `campaigns[].aiPrompt` | `commentSystemPrompt` | Đầu system | Có, thay hẳn mặc định | Rỗng thì về mặc định |
| Prompt chào hàng | `aiPrompt` | cài đặt chào hàng | `aiUserPrompt` | User | Có, thay hẳn | Rỗng thì về mặc định |
| Prompt thử đồ | `customPrompt` | bản ghi thử đồ | `buildTryOnPrompt` | Đầu | Có, thay hẳn | – |
| Không có | `prompt` của kênh đăng | cấu hình kênh | `k.prompt` | User lịch đăng | Có, ẩn | – |
| Không có | `lichTuDong` | cấu hình | `cf` | User lịch đăng | Có, ẩn | – |
| Không có | – | `nhanVien.aiNhiemVu`, `aiModel` | `own` | Cuối system | Có, ẩn | – |

## Trả lời câu hỏi

- **Có cần khởi động lại không?** Không. `getConfig()` được đọc ở mỗi lượt.
- **Có đệm không?** Có, 6 giờ, theo cuộc và người hỏi. Đổi hồ sơ, tài liệu hoặc hàng hoá thì đệm mất tác dụng. Đổi persona hoặc model thì không (PROMPT-013).
- **Xoá hết chữ thì sao?**

| Ô | Khi để rỗng |
|---|---|
| Persona Kênh Chat | Lưu chuỗi rỗng, không về mặc định |
| `waitingReply` | Dùng câu mặc định trong mã |
| `onErrorReply`, `afterHoursReply` | Im lặng, UI có ghi |
| Prompt chiến dịch, chào hàng | Về mặc định |
| Persona Social | Bỏ dòng giọng |

- **Chưa khai và để rỗng có khác nhau không?** Với persona Kênh Chat: có. Chưa khai dùng mặc định, để rỗng là rỗng. UI không cho biết.
- **Khung thử có giống tin thật không?** Khung thử Kênh Chat gọi cùng `replyEngine.reply` [documents.controller.mts:84](../../../backend/modules/chat-hub/http/controllers/documents.controller.mts#L84). Khác: không lịch sử, không bộ nhớ, không tạo đơn, không đợi tin dồn, `kenh` là `thu`, bỏ qua dừng khẩn cấp. “Chat thử” của Bộ não là luồng riêng [javis.ts:94](../../../backend/modules/social/ai/javis.ts#L94).
- **Có xem trước prompt được không?** Không ở đâu.
- **Mỗi bot một cấu hình không?** Không (PROMPT-036).

## Nội dung tự thêm mà người dùng không thấy

1. Dòng “Hồ sơ doanh nghiệp:” và năm dòng hồ sơ nối sau persona.
2. Giá và tồn kho kèm giờ “cập nhật”.
3. Chữ của trang web mà khách gửi link.
4. Bộ nhớ khách và 6 tin gần nhất.
5. Prompt máy chủ RevidAPI.
6. Với Social: brief, hồ sơ, giọng và ghi nhớ; quy tắc của từng tính năng; bình luận gần đây ở chiến dịch.
7. Với video: tiền tố đạo diễn, quy chuẩn tiếng Anh, gợi ý theo model.
8. Đuôi ép JSON, câu lệnh ảnh của `agy`, nhãn “Trợ lý:”.
