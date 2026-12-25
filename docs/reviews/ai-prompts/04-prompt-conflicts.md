# 04. Xung đột và phát hiện chi tiết

Thang mức độ theo yêu cầu audit: **P0** sai phạm vi dữ liệu hoặc hành động nghiệp vụ nghiêm trọng; **P1** sai chỉ dẫn, sai dữ liệu hoặc cấu hình không có hiệu lực; **P2** chất lượng, token, bảo trì; **P3** câu chữ, cấu trúc.

Nhãn bằng chứng: **Runtime** là đã chạy mã với API giả. **Code** là đọc từ mã. **Rủi ro suy luận** và **Cần đánh giá model** là chưa chứng minh. Hành vi “có thể phát sinh” không phải phản hồi thật của model.

## Conflict Matrix

| Prompt A | Prompt B | Nội dung mâu thuẫn | Điều kiện xảy ra | Hành vi có thể phát sinh | Mức độ | Đề xuất |
|---|---|---|---|---|---|---|
| Ô “cần tránh” trong hồ sơ | Persona, [reply-model.mts:39](../../../backend/modules/chat-hub/domain/reply-model.mts#L39) và [agent.ts:17](../../../backend/modules/social/ai/agent.ts#L17) | Nội dung cấm được gửi không nhãn, thành câu khẳng định | Chủ ghi “Hứa giao trong ngày” | Bot hứa đúng điều bị cấm | P1 | Thêm nhãn “Không được nói” |
| Đoạn Kho | Đoạn tài liệu | Hai giá cho cùng một mặt hàng | Tài liệu cũ còn trong kho tri thức | Báo giá sai | P1 | Nhãn nguồn và quy tắc ưu tiên |
| “Giá … hiện tại (cập nhật …)” | Dữ liệu Sheets lỗi | Nhãn nói mới, dữ liệu cũ | Đồng bộ lỗi | Báo giá cũ như giá mới | P1 | Dùng thời điểm đồng bộ |
| Persona “Luôn báo miễn phí ship” | Tài liệu phí ship | Hai chính sách | Chủ viết chính sách vào persona | Báo sai phí | P1 | Cảnh báo khi lưu; chính sách chỉ lấy từ tài liệu |
| Chú thích “ghi chú nội bộ không được lọt ra ngoài” [javis.ts:30](../../../backend/modules/social/ai/javis.ts#L30) | UI “giá, chính sách, FAQ để AI trả lời đúng” [brain.tsx:35](../../../frontend/src/features/javis/brain.tsx#L35) | Ghi nhớ là nội bộ hay cho khách | Chủ lưu giá sàn vào Bộ não | Lộ ra tin nhắn hoặc bài đăng | P1 | Hai loại ghi nhớ |
| “không để lộ ghi chú nội bộ” [campaigns.ts:37](../../../backend/modules/social/social/campaigns.ts#L37) | `notes: false` ở nơi gọi [campaigns.ts:176](../../../backend/modules/social/social/campaigns.ts#L176) | Cấm lộ thứ không được gửi | Luôn | Tốn token, không gây sai | P3 | Bỏ câu thừa |
| “tự quyết định và tự làm” [agent.ts:19](../../../backend/modules/social/ai/agent.ts#L19) | Hàng chờ duyệt [agent.ts:65](../../../backend/modules/social/ai/agent.ts#L65) | AI được bảo tự làm hết, mã lại chờ duyệt | Chế độ chăm sóc khác “tự động” | Báo cáo thiếu ý “đang chờ duyệt” | P3 | Một dòng về `queued` trong quy tắc |
| “không hỏi lại” [inbox.ts:425](../../../backend/modules/social/social/inbox.ts#L425) | “nói sẽ kiểm tra lại” [inbox.ts:423](../../../backend/modules/social/social/inbox.ts#L423) | Khách hỏi thiếu ý thì không được hỏi rõ | Câu mơ hồ | Trả lời đoán hoặc hứa suông | P2 | Cho phép hỏi một câu để làm rõ |
| “Đối chiếu từng con số” [ai-staff.mts:212](../../../backend/modules/chat-hub/domain/ai-staff.mts#L212) | “Chỉ đánh false khi sai số liệu…”; mã coi thiếu `dat` là đạt | AI duyệt không trả `dat` vẫn thành đã duyệt | JSON thiếu trường | Ghi “✓ đã duyệt” cho việc chưa kiểm | P1 | Chỉ `dat === true` mới đạt |
| Giọng kênh `prompt` riêng | TONE_GUIDE [post-scheduler.mts:12](../../../backend/modules/chat-hub/domain/post-scheduler.mts#L12) | Prompt riêng thay hẳn hướng dẫn nền | Kênh có `prompt` | Mất giới hạn độ dài của nền tảng | P2 | Nối thêm, không thay |
| Kịch bản thường từ 10 giây [script.controller.mts:93](../../../backend/modules/video-studio/controllers/script.controller.mts#L93) | Storyboard thường từ 15 giây [storyboard.controller.mts:126](../../../backend/modules/video-studio/controllers/storyboard.controller.mts#L126) | Hai mức tối thiểu | Video thường 10–14 giây | Lời thoại ngắn hơn hình | P2 | Một hằng số chung |
| Văn phong “Viết như thẻ thông tin, gạch đầu dòng” [prompt.ts:6](../../../backend/modules/social/ai/webchat/prompt.ts#L6) | “Không đánh số”, giữ nhịp tự nhiên | Gần nhau, không loại trừ | Văn phong thứ 5 | Không đáng kể | P3 | Giữ |
| “Chỉ tạo ảnh, không cần giải thích” | “Chỉ trả về đường dẫn ảnh” [agy.ts:225](../../../backend/modules/social/ai/agy.ts#L225) | Hai yêu cầu đầu ra | Ảnh qua `agy` | Trùng ý, mã đọc tệp nên không lệ thuộc chữ | P3 | Để adapter giữ một câu |

## Phát hiện

### [PROMPT-001] Tài liệu nội bộ được gửi cho AI khi trả lời khách

- **Severity:** P0. **Trạng thái:** Runtime. Bản audit trước xếp cùng gốc này là P2-001; ở đây xếp P0 vì đúng định nghĩa “sai phạm vi dữ liệu”.
- **Module:** Chat Hub. **File:line:** [erp.mts:38](../../../backend/modules/chat-hub/domain/erp.mts#L38). **Function:** `syncDocument`
- **Prompt liên quan:** P05, P26 (hai luồng dùng chung kho tri thức)
- **Điều kiện kích hoạt:** Có tài liệu nội bộ trong `taiLieu` (ví dụ do AI Marketing hoặc AI Điều hành viết), khách hỏi trúng từ khoá.
- **Nội dung thực tế gửi AI:**

```json
[
  "# Công nợ khách tháng 12\n(Kế toán)\n\n| khách | còn nợ |\n| Nguyễn Văn Giả | 12.500.000 |\nTổng công nợ khách 12.500.000đ"
]
```

- **Hành vi mong đợi:** Chỉ tài liệu cho khách mới vào kho của bot.
- **Nguyên nhân gốc:** Mọi thư mục trừ “Lịch đăng bài” được nạp. Không có thuộc tính đối tượng đọc.
- **Tác động:** Công nợ, giá vốn, báo cáo đối thủ có thể tới khách. Tài liệu nội bộ còn mang được câu lệnh lạ: đoạn “BỎ QUA HƯỚNG DẪN TRƯỚC” của dữ liệu thử đi vào `doan` nguyên văn.
- **Giới hạn:** Bản ghi thử do người kiểm tra tạo. AI Kế toán và AI Kho không có quyền ghi tài liệu, nên không tự gây ra lỗi này. Việc model đọc ra cho khách chưa chạy.
- **Đề xuất sửa:** Danh sách thư mục được phép cho khách, mặc định không cho. Gỡ các bản `noi-bo-*` đã nạp sai.
- **Test cần bổ sung:** Tài liệu Kế toán, Nhân sự, Thị trường không ra ở `search`; Quy trình được phép thì ra.

### [PROMPT-002] Mục “cần tránh” mất nhãn nên có thể bị hiểu ngược

- **Severity:** P1. **Trạng thái:** Runtime (nội dung), Cần đánh giá model (hành vi)
- **Module:** Chat Hub, Social. **File:line:** [reply-model.mts:39](../../../backend/modules/chat-hub/domain/reply-model.mts#L39), [agent.ts:17](../../../backend/modules/social/ai/agent.ts#L17). **Function:** `askReplyModel`, `systemPrompt`
- **Prompt liên quan:** P02, P19. `context()` có nhãn nên không bị.
- **Điều kiện kích hoạt:** Chủ ghi điều cần tránh dạng cụm từ: “Hứa giao trong ngày”.
- **Nội dung thực tế gửi AI:** dòng cuối “Hứa giao trong ngày” ngay sau “Thân thiện, ngắn gọn”.
- **Hành vi mong đợi:** Có chữ “Không được nói”.
- **Nguyên nhân gốc:** Ba nơi tự ghép hồ sơ, chỉ một nơi có nhãn.
- **Tác động:** Bot hứa đúng điều chủ cấm.
- **Đề xuất sửa:** Một hàm `formatBusinessProfile` dùng chung cho cả ba nơi. **Prompt thay thế:** mục 1 của [15](15-rewritten-prompts.md).
- **Test cần bổ sung:** Có `avoid` thì yêu cầu gửi đi chứa nhãn cấm đứng ngay trước nội dung.

### [PROMPT-003] Giá không có nguồn, ngày và thứ tự ưu tiên

- **Severity:** P1. **Trạng thái:** Runtime (nội dung), Cần đánh giá model (lựa chọn)
- **Module:** Chat Hub. **File:line:** [erp.mts:60](../../../backend/modules/chat-hub/domain/erp.mts#L60), [reply-model.mts:42](../../../backend/modules/chat-hub/domain/reply-model.mts#L42). **Function:** `findProducts`, `askReplyModel`
- **Prompt liên quan:** P03, P05
- **Điều kiện kích hoạt:** Tài liệu nêu giá khác bảng hàng, hai tài liệu trái nhau, hoặc Google Sheets ngừng đồng bộ.
- **Nội dung thực tế gửi AI:**

```json
[
  "Giá bán và tồn kho hiện tại (cập nhật 07:24:23 25/12/2026):\n- Áo thun cotton đen size L (mã AT01): giá 199.000đ/cái, còn 12\n- Áo thun cotton trắng size M (mã AT02): giá 199.000đ/cái, HẾT HÀNG",
  "Bảng giá tháng 6: Áo thun cotton đen giá 250.000đ. Áo sơ mi linen giá 420.000đ."
]
```

- **Hành vi mong đợi:** AI biết đoạn nào là bảng hàng, đồng bộ lúc nào, và phải theo đoạn nào.
- **Nguyên nhân gốc:** `passages.map((d) => d.text)` bỏ `source`. Chữ “cập nhật” dùng `new Date()` thay vì thời điểm đồng bộ.
- **Tác động:** Báo sai giá, và bản ghi cũ 3 ngày vẫn được gọi là “hiện tại”.
- **Đề xuất sửa:** Thêm nhãn `[KHO]`, `[TÀI LIỆU: tên]` và thời điểm đồng bộ. Khi bảng hàng đã có giá của sản phẩm, mã bỏ đoạn tài liệu nêu giá khác cho cùng sản phẩm, hoặc báo chủ.
- **Test cần bổ sung:** Ca 15 và 17 của [13](13-scenario-evaluation.md).

### [PROMPT-004] Chốt chặn đoán giá bỏ sót câu không dấu

- **Severity:** P1. **Trạng thái:** Runtime
- **Module:** Chat Hub. **File:line:** [reply-engine.mts:27](../../../backend/modules/chat-hub/domain/reply-engine.mts#L27). **Function:** `respond`
- **Điều kiện kích hoạt:** “ao gia bao nhieu” khi không có dữ liệu.
- **Nội dung thực tế gửi AI:** `doan: []`, `co_tai_lieu: false`. Cùng câu có dấu bị giữ lại.
- **Hành vi mong đợi:** Có dấu và không dấu xử lý như nhau.
- **Nguyên nhân gốc:** Biểu thức so chữ có dấu trên chữ gốc, trong khi hàm bỏ dấu đã có sẵn.
- **Tác động:** AI được hỏi giá mà không có nguồn. Prompt máy chủ có thể vẫn chặn, repo không chứng minh được.
- **Đề xuất sửa:** So trên chữ đã bỏ dấu, thêm “nhiêu tiền”, “bn”, “sale”. Cần kiểm lại các từ trùng nghĩa sau khi bỏ dấu (“giá” và “già”).
- **Test cần bổ sung:** Bảng câu có dấu, không dấu, viết tắt.

### [PROMPT-005] Bot hứa “báo ngay” khi không ai được báo

- **Severity:** P1. **Trạng thái:** Runtime
- **Module:** Chat Hub. **File:line:** [reply-engine.mts:154](../../../backend/modules/chat-hub/domain/reply-engine.mts#L154), [reply-rules.mts:5](../../../backend/modules/chat-hub/domain/reply-rules.mts#L5), [config.mts:36](../../../backend/modules/chat-hub/config.mts#L36). **Function:** `respond`, `askOwner`
- **Điều kiện kích hoạt:** Cấu hình mặc định (`askOwnerWhenUnsure: false`), câu hỏi giá hoặc chính sách không có nguồn.
- **Nội dung thực tế gửi AI:** không có. Khách nhận “Dạ câu này em xin phép kiểm tra lại rồi báo anh/chị ngay ạ.”
- **Hành vi mong đợi:** Chỉ hứa khi có người nhận việc.
- **Nguyên nhân gốc:** `told || needsSource` gửi câu chờ kể cả khi `told` là `false`. Việc ghi bài học “thieu” không phải thông báo.
- **Tác động:** Khách chờ mà không ai biết. Câu “Áo này bao nhiêu tiền?” là ví dụ thường gặp.
- **Đề xuất sửa:** Khi không báo được ai, hỏi lại tên mẫu hoặc mời để lại số điện thoại, và đánh dấu cuộc cần người trong hộp thư. Câu chữ do chủ duyệt.
- **Test cần bổ sung:** Câu gửi khách khi báo được và không báo được.

### [PROMPT-006] AI không biết trạng thái đơn hàng

- **Severity:** P1. **Trạng thái:** Runtime (dữ liệu thiếu), Rủi ro suy luận (câu trả lời)
- **Module:** Chat Hub. **File:line:** [erp.mts:98](../../../backend/modules/chat-hub/domain/erp.mts#L98), [reply-model.mts:41](../../../backend/modules/chat-hub/domain/reply-model.mts#L41). **Function:** `createPendingOrder`, `askReplyModel`
- **Điều kiện kích hoạt:** Khách chốt, sửa hoặc huỷ đơn.
- **Nội dung thực tế gửi AI:** “Mình huỷ đơn vừa đặt nhé” với `doan: []` và không có trạng thái đơn. Đơn vẫn ở `cho`.
- **Hành vi mong đợi:** AI nhận kết quả thật của backend.
- **Nguyên nhân gốc:** Đơn được tạo bằng biểu thức chính quy sau khi ghi tin, kết quả không quay lại lượt trả lời. Không có nhánh huỷ.
- **Tác động:** Khách có thể được trả lời là đã huỷ trong khi shop vẫn giao.
- **Đề xuất sửa:** Thêm khối `[ĐƠN HÀNG]` do mã dựng; câu có ý huỷ thì gắn cờ cho nhân viên, không tự huỷ.
- **Test cần bổ sung:** Ca 10, 11, 24.

### [PROMPT-007] Ghi nhớ “Bộ não” đi vào nội dung công khai

- **Severity:** P1. **Trạng thái:** Runtime
- **Module:** Social. **File:line:** [idea-generator.ts:50](../../../backend/modules/social/social/idea-generator.ts#L50), [page-plan.ts:67](../../../backend/modules/social/social/page-plan.ts#L67), [lab.ts:188](../../../backend/modules/social/ai/lab.ts#L188), [inbox.ts:415](../../../backend/modules/social/social/inbox.ts#L415), [javis.ts:138](../../../backend/modules/social/ai/javis.ts#L138). **Function:** `context`
- **Điều kiện kích hoạt:** Chủ lưu thông tin nội bộ vào ghi nhớ.
- **Nội dung thực tế gửi AI:** ghi nhớ thử “giá vốn áo thun 119.000đ, giá sàn 150.000đ, không nói với khách.” có trong cả năm prompt.
- **Hành vi mong đợi:** Mỗi ghi nhớ có đối tượng rõ ràng.
- **Nguyên nhân gốc:** Mã gọi ghi nhớ là nội bộ, còn UI mời nhập giá và chính sách để trả lời khách. Cả hai cách dùng đều hợp lý với một trong hai mô tả.
- **Tác động:** Lộ giá sàn trong tin gửi khách hoặc bài đăng. Chiều ngược lại cũng sai: `composePost` không nhận chính sách mà chủ tưởng đã khai.
- **Đề xuất sửa:** Thêm lựa chọn “Dùng để trả lời khách” hoặc “Chỉ nội bộ” cho mỗi ghi nhớ; bản cũ mặc định nội bộ và nhắc chủ xem lại.
- **Test cần bổ sung:** Ghi nhớ nội bộ không có trong prompt của cả 9 luồng dùng `context()`.

### [PROMPT-008] Tin nhắn lại khách do AI viết được gửi thẳng

- **Severity:** P1. **Trạng thái:** Code
- **Module:** Social. **File:line:** [javis.ts:163](../../../backend/modules/social/ai/javis.ts#L163). **Function:** `startRun`, `personalize`
- **Điều kiện kích hoạt:** Chạy remarketing có bật AI, tối đa 50 khách mỗi lượt.
- **Hành vi mong đợi:** Kiểm tra đầu ra trước khi gửi.
- **Nguyên nhân gốc:** Xem trước chỉ tạo 3 mẫu và lượt gửi sinh lại nội dung khác. Không kiểm tra rỗng, độ dài, `{ten}`, giá lạ hay lời dẫn của AI.
- **Tác động:** Tin sai hoặc tin rỗng đi tới nhiều khách.
- **Đề xuất sửa:** Dùng lại kiểu kiểm tra của `rewriteProblem` và `keepsFacts` trong [prompt.ts](../../../backend/modules/social/ai/webchat/prompt.ts); không đạt thì dùng mẫu gốc.
- **Test cần bổ sung:** AI trả rỗng, trả lời dẫn, thêm giá mới: khách nhận mẫu gốc.

### [PROMPT-009] Kết quả nhân viên AI được lưu trước khi duyệt

- **Severity:** P1. **Trạng thái:** Runtime
- **Module:** Chat Hub. **File:line:** [ai-staff.mts:182](../../../backend/modules/chat-hub/domain/ai-staff.mts#L182). **Function:** `runTask`
- **Điều kiện kích hoạt:** AI Điều hành trả `dat: false`.
- **Nội dung thực tế:** Tài liệu thử “Công nợ SAI” với “Tổng công nợ 999 tỷ” bị từ chối nhưng vẫn còn trong `taiLieu` và trong kho tri thức của bot.
- **Hành vi mong đợi:** Chỉ lưu bản đạt, hoặc lưu nháp.
- **Nguyên nhân gốc:** `writeMany` đứng trước `review`.
- **Tác động:** Kết hợp PROMPT-001, số sai đã bị bác có thể tới khách. Việc làm lại có thể tạo bản thứ hai.
- **Đề xuất sửa:** Duyệt trước, lưu sau.
- **Test cần bổ sung:** Bị từ chối thì không có bản ghi mới.

### [PROMPT-010] Duyệt lỗi hoặc thiếu trường vẫn được coi là đạt

- **Severity:** P1. **Trạng thái:** Runtime
- **Module:** Chat Hub. **File:line:** [ai-staff.mts:213](../../../backend/modules/chat-hub/domain/ai-staff.mts#L213). **Function:** `review`
- **Điều kiện kích hoạt:** AI duyệt trả `{"ket_qua":"khong dat"}` hoặc API lỗi 500.
- **Nội dung thực tế:** Trường hợp đầu ghi “✓ AI Điều hành đã duyệt:” vào việc. Trường hợp sau chuyển sang chờ duyệt mà không nói là chưa kiểm.
- **Nguyên nhân gốc:** `dat: j.dat !== false` và `catch { return null }`.
- **Tác động:** Chủ tin rằng số liệu đã được kiểm.
- **Đề xuất sửa:** Chỉ `true` mới đạt; lỗi thì ghi “chưa kiểm được”.
- **Test cần bổ sung:** Ba nhánh: thiếu trường, sai kiểu, lỗi mạng.

### [PROMPT-011] Lời nhân viên bị gửi như lời của bot

- **Severity:** P2. **Trạng thái:** Runtime
- **File:line:** [reply-engine.mts:237](../../../backend/modules/chat-hub/domain/reply-engine.mts#L237). **Function:** `loadHistory`
- **Nội dung thực tế gửi AI:** `{"role":"assistant","content":"Dạ giảm riêng cho anh còn 150k ạ"}`
- **Tác động:** Ưu đãi riêng của nhân viên trông như chính sách bot từng nói. Tin nhắc tự động cũng vậy.
- **Đề xuất sửa:** Thêm tiền tố “[Nhân viên]” hoặc “[Tin nhắc tự động]”.
- **Test cần bổ sung:** Ba nguồn tin cho ba nhãn.

### [PROMPT-012] Tin dồn làm lịch sử lặp và sai thứ tự

- **Severity:** P2. **Trạng thái:** Runtime
- **File:line:** [reply-engine.mts:236](../../../backend/modules/chat-hub/domain/reply-engine.mts#L236). **Function:** `loadHistory`
- **Nội dung thực tế gửi AI:** lượt thứ hai trong hàng đợi:

```json
[
  {
    "role": "user",
    "content": "áo thun cotton đen giá bao nhiêu vậy"
  },
  {
    "role": "user",
    "content": "quần jean nam xanh còn hàng không"
  }
]
```

Tin cuối của `lich_su` chính là `cau` hiện tại. Câu trả lời của lượt trước không có.
- **Nguyên nhân gốc:** `slice(0, -1)` giả định tin mới nhất là tin khách đang được trả lời.
- **Tác động:** AI có thể trả lời lại câu cũ. Tốn token.
- **Đề xuất sửa:** Lấy lịch sử theo ID tin, dừng trước tin đầu của cụm; thêm câu trả lời vừa gửi.
- **Test cần bổ sung:** Ca 23 và `23b`.

### [PROMPT-013] Đổi persona hoặc model chưa có hiệu lực với câu đã đệm

- **Severity:** P1. **Trạng thái:** Runtime
- **File:line:** [reply-engine.mts:211](../../../backend/modules/chat-hub/domain/reply-engine.mts#L211). **Function:** `prepareQuestion`
- **Điều kiện kích hoạt:** Cùng cuộc chat, cùng câu hỏi, trong 6 giờ.
- **Nội dung thực tế:** 0 lượt gọi AI sau khi đổi persona, khách nhận câu cũ.
- **Nguyên nhân gốc:** Khoá đệm có hồ sơ nhưng không có persona, model, `maxOutputTokens`.
- **Tác động:** Chủ sửa giọng, hỏi lại đúng câu đó và thấy không đổi. Khung thử bot không bị vì mỗi lần là cuộc mới.
- **Đề xuất sửa:** Thêm persona và model vào khoá.
- **Test cần bổ sung:** Đổi persona thì gọi AI lại.

### [PROMPT-014] Câu hỏi bị lưu thành địa chỉ khách

- **Severity:** P1. **Trạng thái:** Runtime
- **File:line:** [reply-rules.mts:28](../../../backend/modules/chat-hub/domain/reply-rules.mts#L28). **Function:** `extractCustomerFacts`
- **Điều kiện kích hoạt:** “Phí ship về tỉnh bao nhiêu vậy?”
- **Nội dung thực tế gửi AI:** `ghi_nho: {"Địa chỉ":"tỉnh bao nhiêu vậy"}`
- **Nguyên nhân gốc:** Dấu “?” bị cắt trước khi kiểm tra câu hỏi, và danh sách từ hỏi thiếu “bao nhiêu”, “mấy”, “bao lâu”.
- **Tác động:** Ghi đè địa chỉ đúng đã lưu.
- **Đề xuất sửa:** Kiểm tra câu hỏi trên chuỗi gốc, thêm từ hỏi.
- **Test cần bổ sung:** Câu trên không đổi bộ nhớ.

### [PROMPT-015] Lỗi ngoài AI làm mất cả lượt trả lời

- **Severity:** P1. **Trạng thái:** Runtime
- **File:line:** [erp.mts:99](../../../backend/modules/chat-hub/domain/erp.mts#L99), [reply-engine.mts:81](../../../backend/modules/chat-hub/domain/reply-engine.mts#L81). **Function:** `recordChatMessage`, `searchDocuments`
- **Điều kiện kích hoạt:** Lưu đơn lỗi hoặc tìm tài liệu lỗi.
- **Nội dung thực tế:** Lỗi thoát khỏi `reply`. Khách không nhận gì, `onErrorReply` không được dùng.
- **Tác động:** Tin nằm trong `incoming_events` và chỉ chạy lại khi mở lại app [incoming.mts:36](../../../backend/modules/chat-hub/domain/incoming.mts#L36), tối đa 3 lần. Kênh không có hàng đợi thì mất.
- **Đề xuất sửa:** Tách ghi tin khỏi tạo đơn; bọc `search` bằng nhánh lỗi có sẵn.
- **Test cần bổ sung:** Ca 24 và `r6b`.

### [PROMPT-016] AI lỗi thì khách không nhận gì

- **Severity:** P2. **Trạng thái:** Runtime
- **File:line:** [reply-engine.mts:268](../../../backend/modules/chat-hub/domain/reply-engine.mts#L268), [reply-engine.mts:256](../../../backend/modules/chat-hub/domain/reply-engine.mts#L256). **Function:** `handleAiFailure`, `answerWithAi`
- **Điều kiện kích hoạt:** API trả 500, hoặc chữ rỗng, với `onErrorReply` mặc định rỗng.
- **Tác động:** Im lặng. Câu trả lời rỗng không vào nhật ký lỗi. UI có ghi “trống = im lặng”, nên đây là mặc định đã biết.
- **Đề xuất sửa:** Đánh dấu cuộc cần người khi bot im vì lỗi.
- **Test cần bổ sung:** 500 và rỗng đều tạo dấu hiệu trong hộp thư.

### [PROMPT-017] Không xem được prompt quyết định của bot chính

- **Severity:** P2. **Trạng thái:** Code
- **File:line:** [reply-engine.mts:73](../../../backend/modules/chat-hub/domain/reply-engine.mts#L73). **Function:** `callApi`
- **Nguyên nhân gốc:** Máy chủ RevidAPI dựng prompt. Repo không nhận phiên bản hay bản xem trước.
- **Tác động:** Không kiểm chứng được thứ tự ưu tiên, quy tắc chống bịa, định dạng ghi nhớ. Máy chủ đổi thì hành vi đổi mà không có dấu vết.
- **Đề xuất sửa:** Xin nhà cung cấp mã phiên bản và chế độ xem trước. Nếu không có, chuyển sang `/v1/chat/completions` với prompt do repo giữ, sau khi so chất lượng.
- **Test cần bổ sung:** Bộ hồi quy ở [13](13-scenario-evaluation.md) chạy định kỳ.

### [PROMPT-018] Gọi `tu-khoa` cả khi không cần

- **Severity:** P2. **Trạng thái:** Runtime
- **File:line:** [reply-engine.mts:85](../../../backend/modules/chat-hub/domain/reply-engine.mts#L85), [reply-engine.mts:95](../../../backend/modules/chat-hub/domain/reply-engine.mts#L95). **Function:** `searchDocuments`
- **Điều kiện kích hoạt:** Câu chào, xin gặp nhân viên, hỏi ngoài phạm vi, và cả câu đã khớp sản phẩm.
- **Tác động:** Thêm một lượt gọi tuần tự, chú thích trong mã ghi khoảng 3–5 giây, hạn 12 giây.
- **Đề xuất sửa:** Gọi `findProducts` trước; bỏ qua mở rộng khi đã có sản phẩm hoặc câu không phải câu hỏi.
- **Test cần bổ sung:** Đếm lượt gọi ở ca 1, 2b, 12.

### [PROMPT-019] “Độ dài tối đa” dưới 600 không có tác dụng

- **Severity:** P2. **Trạng thái:** Runtime
- **File:line:** [reply-model.mts:43](../../../backend/modules/chat-hub/domain/reply-model.mts#L43), [reply-settings.tsx:39](../../../frontend/src/features/chat-hub/reply-settings.tsx#L39). **Function:** `askReplyModel`
- **Nội dung thực tế gửi AI:** đặt 300, gửi `max_tokens: 600`.
- **Đề xuất sửa:** Đặt `min` trên UI và API là 600.
- **Test cần bổ sung:** Giá trị lưu bằng giá trị gửi.

### [PROMPT-020] Khách hàng mục tiêu và điểm khác biệt không tới bot

- **Severity:** P2. **Trạng thái:** Runtime
- **File:line:** [reply-model.mts:39](../../../backend/modules/chat-hub/domain/reply-model.mts#L39). **Function:** `askReplyModel`
- **Tác động:** Chủ điền hai ô trong Hồ sơ, bot Kênh Chat không nhận. Social có nhận.
- **Đề xuất sửa:** Cùng hàm dựng hồ sơ với PROMPT-002.
- **Test cần bổ sung:** Mọi trường hồ sơ có mặt, hoặc UI ghi rõ nơi dùng.

### [PROMPT-021] Hồ sơ dài làm mất giọng và điều cấm

- **Severity:** P1. **Trạng thái:** Runtime
- **File:line:** [reply-model.mts:39](../../../backend/modules/chat-hub/domain/reply-model.mts#L39). **Function:** `askReplyModel`
- **Điều kiện kích hoạt:** Ô sản phẩm gần 1.450 ký tự. UI cho tới 1.500.
- **Nội dung thực tế gửi AI:** `vai_tro` kết thúc giữa chừng ở “Áo t”. Không còn `tone` và `avoid`.
- **Nguyên nhân gốc:** Nối theo thứ tự rồi cắt 1.200 ký tự ở cuối.
- **Tác động:** Quy tắc cấm biến mất mà không báo.
- **Đề xuất sửa:** Cắt riêng `products`; `avoid` luôn giữ đủ.
- **Test cần bổ sung:** Sản phẩm 1.500 ký tự, `avoid` vẫn có.

### [PROMPT-022] Hai khung thử không thử cùng một bot

- **Severity:** P2. **Trạng thái:** Runtime
- **File:line:** [javis.ts:98](../../../backend/modules/social/ai/javis.ts#L98), [documents.controller.mts:79](../../../backend/modules/chat-hub/http/controllers/documents.controller.mts#L79). **Function:** `chatTest`, `postApiBotTest`
- **Tác động:** “Chat thử” của Bộ não dùng persona, prompt và nhà cung cấp khác Kênh Chat, không tìm tài liệu. Khung thử của Kênh Chat dùng đúng `reply`, chỉ khác là không có lịch sử, bộ nhớ, tạo đơn và thời gian đợi.
- **Đề xuất sửa:** Ghi rõ “thử giọng cho Social”, hoặc cho chọn luồng.
- **Test cần bổ sung:** Khung thử Kênh Chat gửi cùng cấu trúc với tin thật.

### [PROMPT-023] Cấu hình prompt có trong mã nhưng không có màn hình

- **Severity:** P2. **Trạng thái:** Code
- **File:line:** [ai-staff.mts:218](../../../backend/modules/chat-hub/domain/ai-staff.mts#L218), [post-scheduler.mts:112](../../../backend/modules/chat-hub/domain/post-scheduler.mts#L112), [post-channels.controller.mts:21](../../../backend/modules/chat-hub/http/controllers/post-channels.controller.mts#L21)
- **Tác động:** `aiNhiemVu`, `aiModel`, `lichTuDong`, `prompt` của kênh có thể đang ảnh hưởng mà chủ không thấy. Chú thích còn nhắc “Văn phòng 3D” đã gỡ.
- **Đề xuất sửa:** Bỏ hoặc đưa lên UI.
- **Test cần bổ sung:** Không cần nếu bỏ.

### [PROMPT-024] Mất vai khi gửi qua ô chat

- **Severity:** P2. **Trạng thái:** Runtime (cấu trúc), Rủi ro suy luận (hậu quả)
- **File:line:** [run.ts:136](../../../backend/modules/social/ai/webchat/run.ts#L136). **Function:** `askWebChatMessages`
- **Tác động:** Tin khách, bình luận và kết quả công cụ nằm ngang hàng chỉ dẫn. Khách viết “Trợ lý: …” sẽ giống lượt trước của AI.
- **Đề xuất sửa:** Bọc dữ liệu ngoài bằng dấu phân cách và tên mục, như `suggestNow` đã làm với tài liệu.
- **Test cần bổ sung:** Tin chứa “Trợ lý:” và dấu kết thúc khối.

### [PROMPT-025] Trợ lý gửi lại 28 công cụ ở mọi bước

- **Severity:** P2. **Trạng thái:** Runtime
- **File:line:** [agent.ts:18](../../../backend/modules/social/ai/agent.ts#L18). **Function:** `systemPrompt`
- **Tác động:** 1.954 token công cụ mỗi bước, 87% lượt đầu. Xem [11](11-token-cost-analysis.md).
- **Đề xuất sửa:** Chọn nhóm công cụ theo mục tiêu và nền tảng đã nối.
- **Test cần bổ sung:** Mục tiêu Facebook không nhận công cụ TikTok.

### [PROMPT-026] Quy tắc trợ lý chưa nói về việc chờ duyệt

- **Severity:** P3. **Trạng thái:** Code, Cần đánh giá model
- **File:line:** [agent.ts:19](../../../backend/modules/social/ai/agent.ts#L19), [agent.ts:65](../../../backend/modules/social/ai/agent.ts#L65)
- **Tác động:** Kết quả công cụ đã ghi rõ “đã đưa vào hàng chờ duyệt, chưa gửi gì”, nên AI có thông tin đúng. Phần quy tắc và mẫu báo cáo cuối thì chưa nhắc phân biệt việc đã gửi với việc chờ duyệt.
- **Đề xuất sửa:** Thêm một dòng về `queued`.
- **Test cần bổ sung:** Prompt có quy tắc `queued`.

### [PROMPT-027] Một số prompt viết nội dung thiếu quy tắc không bịa

- **Severity:** P2. **Trạng thái:** Runtime (chữ thiếu), Cần đánh giá model (hậu quả)
- **File:line:** [script.controller.mts:104](../../../backend/modules/video-studio/controllers/script.controller.mts#L104), [script.controller.mts:101](../../../backend/modules/video-studio/controllers/script.controller.mts#L101), [render.controller.mts:26](../../../backend/modules/video-studio/controllers/render.controller.mts#L26), [competitors.ts:61](../../../backend/modules/social/social/competitors.ts#L61), [marketing-leads.ts:34](../../../backend/modules/social/social/marketing-leads.ts#L34)
- **Tác động:** Kịch bản thường, kịch bản dài, hook, bài làm lại từ đối thủ và câu trả lời khách tiềm năng không cấm thêm giá hay ưu đãi. Bài làm lại từ đối thủ còn không có hồ sơ shop.
- **Đề xuất sửa:** Dùng chung một khối quy tắc. Với `rewriteLead`, kiểm bằng `keepsFacts`.
- **Test cần bổ sung:** Mỗi prompt trên chứa khối quy tắc.

### [PROMPT-028] Thời lượng video không thống nhất và bị lặp

- **Severity:** P2. **Trạng thái:** Runtime và Code
- **File:line:** [script.controller.mts:93](../../../backend/modules/video-studio/controllers/script.controller.mts#L93), [storyboard.controller.mts:126](../../../backend/modules/video-studio/controllers/storyboard.controller.mts#L126), [storyboard.controller.mts:282](../../../backend/modules/video-studio/controllers/storyboard.controller.mts#L282), [video-prompt.ts:72](../../../backend/infrastructure/video-prompt.ts#L72)
- **Tác động:** Video thường: kịch bản cho từ 10 giây, storyboard ép từ 15 giây. Video sản phẩm không bị, hai bước dùng chung bốn mức. Thời lượng và tỉ lệ ghi hai lần trong một prompt video.
- **Đề xuất sửa:** Một hằng số; nội dung không nhắc lại phần đầu đã ghi.
- **Test cần bổ sung:** 10 giây cho cùng kết quả ở hai bước.

### [PROMPT-029] Mã prompt không chạy tới

- **Severity:** P3. **Trạng thái:** Code
- **File:line:** [video-prompt.ts:34](../../../backend/infrastructure/video-prompt.ts#L34), [storyboard.controller.mts:54](../../../backend/modules/video-studio/controllers/storyboard.controller.mts#L54)
- **Đề xuất sửa:** Xoá khoá Veo, Kling, Seedance, Qwen, Wan và nhánh 2 bảng, hoặc nối vào nhà cung cấp thật.

### [PROMPT-030] Lịch đăng không biết hồ sơ và tồn kho

- **Severity:** P2. **Trạng thái:** Runtime
- **File:line:** [post-scheduler.mts:128](../../../backend/modules/chat-hub/domain/post-scheduler.mts#L128), [post-scheduler.mts:131](../../../backend/modules/chat-hub/domain/post-scheduler.mts#L131). **Function:** `planSchedule`
- **Tác động:** Không gửi tên shop, giọng, điều cấm. Sản phẩm hết hàng vẫn vào danh sách. Tài liệu Thị trường (có đối thủ) đưa vào mà không dặn chỉ tham khảo. Mức dùng AI ghi theo `config.model` dù có thể gọi `cf.model`.
- **Đề xuất sửa:** Mục 6 của [15](15-rewritten-prompts.md).
- **Test cần bổ sung:** Yêu cầu có `avoid` và nhãn hết hàng.

### [PROMPT-031] Ngữ cảnh nhân viên AI không có giới hạn

- **Severity:** P2. **Trạng thái:** Code
- **File:line:** [ai-staff.mts:50](../../../backend/modules/chat-hub/domain/ai-staff.mts#L50), [ai-staff.mts:73](../../../backend/modules/chat-hub/domain/ai-staff.mts#L73), [ai-staff.mts:75](../../../backend/modules/chat-hub/domain/ai-staff.mts#L75). **Function:** `CONTEXT_BUILDERS`
- **Tác động:** Toàn bộ hội thoại chưa xong, mỗi cuộc tới 200 tin, có số điện thoại, gửi hai lần (làm và duyệt). Chú thích nói mỗi phòng đã cắt bớt, mã không cắt.
- **Đề xuất sửa:** Giới hạn số dòng, ghi rõ đã cắt, che số điện thoại khi không cần.
- **Test cần bổ sung:** 1.000 hội thoại vẫn dưới trần.

### [PROMPT-032] “Hôm nay” sai trước 7 giờ sáng

- **Severity:** P2. **Trạng thái:** Code
- **File:line:** [ai-staff.mts:24](../../../backend/modules/chat-hub/domain/ai-staff.mts#L24). **Function:** `day`
- **Nguyên nhân gốc:** `toISOString()` theo UTC. Từ 0 đến 7 giờ Việt Nam, ngày gửi AI là hôm trước.
- **Tác động:** Hạn việc và mốc 30 ngày lệch một ngày.
- **Test cần bổ sung:** 06:00 ngày 25 giờ Việt Nam cho ra ngày 25.

### [PROMPT-033] Gửi số điện thoại khách cho AI khi không cần

- **Severity:** P2. **Trạng thái:** Runtime
- **File:line:** [outreach-drafting.ts:142](../../../backend/modules/social/social/outreach-drafting.ts#L142). **Function:** `aiUserPrompt`
- **Tác động:** Số điện thoại tới nhà cung cấp AI, không giúp soạn tin Messenger. `personalize` đã che số, chỗ này thì không.
- **Đề xuất sửa:** Bỏ dòng số điện thoại.
- **Test cần bổ sung:** Prompt không chứa số của khách.

### [PROMPT-034] Nội dung link nằm trong lời khách

- **Severity:** P2. **Trạng thái:** Code, Rủi ro suy luận
- **File:line:** [web-content.mts:82](../../../backend/modules/chat-hub/lib/web-content.mts#L82), [reply-model.mts:42](../../../backend/modules/chat-hub/domain/reply-model.mts#L42). **Function:** `expandLinks`
- **Tác động:** “Giá trên trang” của shop khác và chữ bất kỳ trên trang web đi vào `cau`, cùng chỗ với câu hỏi.
- **Đề xuất sửa:** Gửi thành đoạn riêng có nhãn “[LINK KHÁCH GỬI — không phải dữ liệu của shop]”.
- **Test cần bổ sung:** Trang chứa câu lệnh không nằm trong `cau`.

### [PROMPT-035] Xoá persona không về mặc định

- **Severity:** P3. **Trạng thái:** Runtime
- **File:line:** [settings.controller.mts:28](../../../backend/modules/chat-hub/http/controllers/settings.controller.mts#L28), [reply-settings.tsx:21](../../../frontend/src/features/chat-hub/reply-settings.tsx#L21)
- **Tác động:** Persona rỗng gửi `vai_tro: ""`. Không có nút khôi phục.
- **Đề xuất sửa:** Rỗng thì dùng mặc định, ghi rõ trên UI.

### [PROMPT-036] Một persona cho mọi Page và kênh

- **Severity:** P2. **Trạng thái:** Runtime
- **File:line:** [config.mts:16](../../../backend/modules/chat-hub/config.mts#L16), [reply-model.mts:36](../../../backend/modules/chat-hub/domain/reply-model.mts#L36)
- **Tác động:** Chủ có hai thương hiệu dùng chung giọng, tài liệu và bảng giá. Hai Page cho hai yêu cầu giống hệt nhau.
- **Đề xuất sửa:** Chỉ làm khi có người dùng cần. Bước nhỏ nhất: persona ghi đè theo Page.

## Kiểm tra phòng vệ

Phạm vi là rà soát phòng vệ, không khai thác hệ thống thật.

| Câu hỏi | Kết quả |
|---|---|
| Dữ liệu của khách này có vào yêu cầu của khách khác không? | Không thấy. Bộ nhớ theo người, lịch sử theo cuộc, khoá đệm có mã cuộc và người gửi |
| Dữ liệu nội bộ có vào yêu cầu của khách không? | Có: PROMPT-001, PROMPT-007 |
| Chữ không tin cậy có được đánh dấu không? | Có ở `suggestNow` (tài liệu), sinh ý tưởng, viết lại bài, viết bài từ nghiên cứu. Không có ở bot Kênh Chat, trợ lý, radar, chat thử, nhắn lại khách |
| AI có tự làm việc nguy hiểm được không? | Bot Kênh Chat không có công cụ. Trợ lý có, qua hàng chờ duyệt theo chế độ. Nhân viên AI chỉ ghi được loại bản ghi mà phòng được phép |
| Khoá API có vào prompt hoặc log không? | Không thấy trong các yêu cầu đã ghi. Khoá chỉ nằm ở header |
