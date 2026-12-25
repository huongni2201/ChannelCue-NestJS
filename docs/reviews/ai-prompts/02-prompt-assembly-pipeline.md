# 02. Luồng dựng prompt

## A. Bot Kênh Chat (Fanpage, Zalo, Telegram, web)

```mermaid
sequenceDiagram
    participant K as Kênh
    participant Q as incoming_events
    participant R as ReplyEngine.reply
    participant I as Inbox và Erp
    participant T as KnowledgeBase
    participant M as askReplyModel
    participant V as RevidAPI
    K->>Q: Ghi tin rồi mới báo đã nhận (kênh có hàng đợi)
    Q->>R: text, images, contactId
    R->>I: recordMessage (ghi tin, CRM, có thể tạo đơn chờ)
    R->>R: replyBlocker, collectBurst
    alt Khớp hỏi nhanh hoặc còn đệm 6 giờ
        R-->>K: Câu có sẵn, không gọi AI
    else
        R->>T: search(câu hỏi)
        opt Không có đoạn mạnh và kho có tài liệu
            R->>V: POST tu-khoa {cau}
            V-->>R: Từ khoá đồng nghĩa
            R->>T: search(câu hỏi, từ khoá)
        end
        R->>I: findProducts, đặt lên đầu, tối đa 4 đoạn
        alt Không có đoạn nào và câu cần nguồn
            R-->>K: Câu chờ cố định
        else
            R->>I: rememberCustomer, loadHistory (6 tin)
            R->>M: config, câu, đoạn, bộ nhớ, lịch sử
            M->>V: POST tra-loi {cau, anh, doan, vai_tro, lich_su, ghi_nho, ...}
            Note over V: Máy chủ dựng prompt cuối.<br/>Nội dung không có trong repo.
            V-->>M: Câu trả lời
            M->>R: stripThinking, splitMemoryNote
            R->>I: Kiểm tra lại tiếp quản, ghi tin bot
            R-->>K: Gửi
        end
    end
```

| # | Bước | Vào → ra | Thêm hoặc bỏ khi nào | Giới hạn, mặc định | Lỗi và giá trị rỗng |
|---|---|---|---|---|---|
| 1 | [reply-engine.mts:104](../../../backend/modules/chat-hub/domain/reply-engine.mts#L104) `reply` | Tin thô → chữ đã trim, tối đa 2 ảnh | Bỏ tin rỗng, tin trùng ID | | Trả `null` |
| 2 | [reply-engine.mts:113](../../../backend/modules/chat-hub/domain/reply-engine.mts#L113) `recordMessage` | Tin → hộp thư, CRM, đơn chờ | Luôn chạy | | Lỗi ghi đơn thoát ra ngoài, cả lượt dừng |
| 3 | [reply-engine.mts:169](../../../backend/modules/chat-hub/domain/reply-engine.mts#L169) `replyBlocker` | Cấu hình → cho trả lời hay không | Tắt, tạm dừng, tiếp quản, ngoài giờ | Đọc cấu hình hiện hành | Im lặng hoặc câu ngoài giờ |
| 4 | [reply-engine.mts:180](../../../backend/modules/chat-hub/domain/reply-engine.mts#L180) `collectBurst` | Nhiều tin → một khối nối bằng xuống dòng | Khung thử không đợi | Tối đa 5 nhịp | |
| 5 | [reply-engine.mts:136](../../../backend/modules/chat-hub/domain/reply-engine.mts#L136) hỏi nhanh | Câu → chữ có sẵn | Một tin, không ảnh | 100 mẫu | |
| 6 | [reply-engine.mts:202](../../../backend/modules/chat-hub/domain/reply-engine.mts#L202) `prepareQuestion` | Câu → câu kèm link, câu tìm, khoá đệm | Câu dưới 18 ký tự hoặc có “cái này” thì ghép tin trước **chỉ để tìm** | Tối đa 2 link, mỗi link 800 ký tự thân trang | Link lỗi: thêm dòng “Không mở được trang này” |
| 7 | [reply-engine.mts:80](../../../backend/modules/chat-hub/domain/reply-engine.mts#L80) `searchDocuments` | Câu → đoạn | `tu-khoa` khi không có đoạn mạnh | 3 đoạn, 2.400 ký tự; cộng Kho thành tối đa 4 | Lỗi `tu-khoa` bị nuốt; lỗi `search` thoát ra ngoài |
| 8 | [reply-engine.mts:147](../../../backend/modules/chat-hub/domain/reply-engine.mts#L147) lọc | Bỏ đoạn yếu | Luôn | | |
| 9 | [reply-engine.mts:151](../../../backend/modules/chat-hub/domain/reply-engine.mts#L151) chốt nguồn | Có cần nguồn không | Khớp `NEEDS_SOURCE` và không có đoạn | | Câu chờ cố định |
| 10 | [reply-engine.mts:225](../../../backend/modules/chat-hub/domain/reply-engine.mts#L225) `rememberCustomer` | Câu → bộ nhớ | Regex SĐT, email, tên, địa chỉ | | |
| 11 | [reply-engine.mts:235](../../../backend/modules/chat-hub/domain/reply-engine.mts#L235) `loadHistory` | 6 tin trước tin mới nhất | Vai `nhan_vien`, `bot`, `drip` đều thành `assistant` | Cắt từng tin 500 ký tự | |
| 12 | [reply-model.mts:36](../../../backend/modules/chat-hub/domain/reply-model.mts#L36) `askReplyModel` | Tất cả → body | `anh`, `ten_nguoi` bỏ khi trống | `cau` 3.800; hồ sơ 1.200 ký tự; `max_tokens` tối thiểu 600 | Hết giờ: thử một lần với model dự phòng, 30 giây |
| 13 | Máy chủ RevidAPI | Body → prompt thật | **Không biết** | **Không biết** | |
| 14 | [reply-rules.mts:67](../../../backend/modules/chat-hub/domain/reply-rules.mts#L67), [reply-rules.mts:36](../../../backend/modules/chat-hub/domain/reply-rules.mts#L36) | Chữ → bỏ lời tự nghĩ, tách `[[NHO:…]]` | Luôn | | Rỗng: không trả lời khách |
| 15 | [reply-engine.mts:268](../../../backend/modules/chat-hub/domain/reply-engine.mts#L268) `handleAiFailure` | Lỗi → câu báo lỗi | 402, 403: im lặng | `onErrorReply` mặc định rỗng | Khách không nhận gì |

Thứ tự ưu tiên giữa persona, hồ sơ, đoạn tài liệu và lịch sử do máy chủ quyết định. Repo không chứng minh được thứ tự đó.

## B. Social

```mermaid
sequenceDiagram
    participant F as Tính năng Social
    participant C as javis.context
    participant W as askWebChatMessages
    participant A as Adapter
    participant P as ChatGPT, Gemini, Muse hoặc agy
    F->>C: Lấy brief, hồ sơ, giọng, ghi nhớ
    C-->>F: Khối chữ, cắt 8.000 ký tự
    F->>W: system, user, assistant
    W->>W: Nối bằng dòng trống, chỉ assistant có nhãn "Trợ lý:"
    W->>A: Một chuỗi duy nhất
    alt agy
        A->>P: stdin, thêm danh sách tệp ảnh nếu có
    else Trình duyệt
        A->>P: Mở chat mới, điền vào ô nhập
    end
    P-->>F: Chữ
```

- [javis.ts:31](../../../backend/modules/social/ai/javis.ts#L31) `context`: brief → hồ sơ có nhãn → giọng → toàn bộ ghi nhớ. `notes: false` bỏ ghi nhớ. Cắt 8.000 ký tự từ cuối nên ghi nhớ cũ mất trước, không báo.
- [run.ts:132](../../../backend/modules/social/ai/webchat/run.ts#L132) `askWebChatMessages`: tin rỗng bị bỏ. `system` và `user` không còn phân biệt.
- [agy.ts:197](../../../backend/modules/social/ai/agy.ts#L197) `askAgy`: chèn đường dẫn ảnh ở cuối. [agy.ts:220](../../../backend/modules/social/ai/agy.ts#L220) `makeAgyImage`: chèn câu lệnh trước và sau.
- Không luồng nào đặt `temperature` hay `max_tokens`.

## C. Trợ lý tự động

[agent.ts:46](../../../backend/modules/social/ai/agent.ts#L46) `runLoop`: system + mục tiêu → tối đa 16 lượt. Mỗi lượt gửi lại toàn bộ system, 28 công cụ và lịch sử. Kết quả công cụ cắt 4.000 ký tự rồi đưa vào vai `user`. Hành động gửi hoặc đăng đi qua hàng chờ duyệt nếu chế độ chăm sóc không phải “tự động” [agent.ts:65](../../../backend/modules/social/ai/agent.ts#L65).

## D. Nhân viên AI và lịch đăng

[ai-staff.mts:157](../../../backend/modules/chat-hub/domain/ai-staff.mts#L157) `runTask`: ngân sách → ngữ cảnh phòng ban đã lọc quyền → `system: INSTRUCTIONS + aiNhiemVu`, `user: ngữ cảnh + việc` → **ghi bản ghi** [ai-staff.mts:182](../../../backend/modules/chat-hub/domain/ai-staff.mts#L182) → **mới duyệt** [ai-staff.mts:183](../../../backend/modules/chat-hub/domain/ai-staff.mts#L183). Gọi lần lượt `aiModel`, model chính, model dự phòng.

[post-scheduler.mts:111](../../../backend/modules/chat-hub/domain/post-scheduler.mts#L111) `planSchedule`: ngày trống → kênh, 30 sản phẩm, 1.500 ký tự tài liệu Thị trường, 12 ý gần đây → JSON → bài nháp hoặc bài đã duyệt khi `tuDuyet` bật.

## E. Video Studio

[service.mts:193](../../../backend/modules/video-studio/service.mts#L193) `callAiJson` → [service.mts:161](../../../backend/modules/video-studio/service.mts#L161) `askAiJson`: có `GEMINI_API_KEY` thì giữ hai vai và `response_format: json_object`; không có thì gộp hai vai và thêm đuôi ép JSON. Sai schema thì hỏi lại đúng một lần kèm JSON cũ (6.000 ký tự).
