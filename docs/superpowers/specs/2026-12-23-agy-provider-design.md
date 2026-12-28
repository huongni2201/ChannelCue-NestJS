# Thêm Antigravity (`agy`) làm nhà cung cấp AI

> Đặc tả lúc đề xuất. Hành vi hiện tại có thể khác (nhất là `rewrite`): đối chiếu `backend/modules/social/ai/agy.ts` và nơi gọi nó trước khi dựa vào tài liệu này.

Ngày: 2026-12-23. Trạng thái: đã duyệt; sửa cùng ngày theo yêu cầu cho `agy` xem ảnh sản phẩm khi viết kịch bản.

## Mục đích

Cho người dùng chọn `agy` (CLI của Antigravity, chạy trên máy) thay cho Gemini web ở một số việc. Lý do (suy đoán, người dùng chưa nói): không phải mở Chrome, không hỏng khi trang web đổi giao diện.

## Phạm vi

| Việc (`Purpose`) | `agy` |
|---|---|
| `research`, `write` | Có |
| `media` (chỉ ảnh), `tryon` | Có |
| `video`, và mọi lời gọi tạo video | Không, giữ web |
| `rewrite` (viết lại cho nhiều nhóm) | Không, giữ web |
| Việc chữ có ảnh đính kèm (ví dụ viết kịch bản kèm ảnh sản phẩm) | Có, với quyền đọc tệp được mở (xem phần Khoá quyền) |

Không làm: nhiều tài khoản `agy`, chạy song song, tự chuyển sang web khi `agy` lỗi hoặc hết hạn mức, đóng gói `agy` vào bộ cài, đổi bot chat khách hàng (đang dùng RevidAPI).

## Các cách đã xét

- **A (đã chọn):** mỗi việc khởi động một tiến trình `agy`, lấy kết quả rồi thoát. Ít code, các việc không dính ngữ cảnh của nhau.
- **B:** giữ một tiến trình `agy` thường trực. Đỡ thời gian khởi động, nhưng các lượt chung một cuộc hội thoại và phải tự lo treo, khởi động lại.
- **C:** giả `agy` thành `WebChatDriver`. Loại, vì giao diện driver đòi một trang trình duyệt (`Page`).

## Thiết kế

### Chạy `agy`

Tệp mới `backend/modules/social/ai/agy.ts`, không phụ thuộc trình duyệt.

- Tìm chương trình: `PATH`, rồi `%LOCALAPPDATA%\agy\bin\agy.exe`.
- Mỗi việc một thư mục tạm rỗng làm thư mục làm việc.
- Tham số: `--settings <lock.json> --model gemini-4-neon-medium --disable-slash-commands --input-format stream-json --output-format stream-json --print-timeout <theo việc>`.
- Gửi lệnh qua stdin, một dòng: `{"event":"user","message":{"content":"..."}}`, rồi đóng stdin. Không đưa lệnh vào dòng lệnh (Windows giới hạn khoảng 32.000 ký tự).
- Đọc sự kiện `result`: `status`, `response`, `conversation_id`, `usage`.
- Chạy lần lượt từng việc. Quá giờ thì dừng cả cây tiến trình của việc đó; dọn thư mục không được thì ghi log, không bỏ kết quả.
- Ảnh: công cụ tạo ảnh chỉ ghi `.jpg` vào `%USERPROFILE%\.gemini\antigravity-cli\brain\<conversation_id>\`. Lấy ảnh mới nhất ở đó, rồi xoá thư mục của đúng cuộc hội thoại đó.
- Ảnh tham chiếu: ghi đường dẫn tuyệt đối vào lệnh theo đúng thứ tự, dặn đưa thẳng cho công cụ tạo ảnh.

### Khoá quyền (mọi việc đều khoá)

Mặc định, cho mọi việc trừ việc chữ có ảnh đính kèm:

```json
{"permissions":{"deny":["read_file(*)","write_file(*)","command(*)","read_url(*)","execute_url(*)","mcp(*)"]}}
```

Lý do: app đưa cho AI nội dung của người lạ (bài đăng, bình luận, kết quả nghiên cứu). Chạy mặc định, `agy` đọc được tệp ngoài thư mục làm việc. Luật `deny` thắng mọi luật `allow` trong cài đặt riêng của người dùng. `--mode accept-edits` không chặn được việc đọc này.

**Việc chữ có ảnh đính kèm:** `agy` phải dùng `read_file` mới xem được ảnh. Chép ảnh vào thư mục của việc đó, bỏ `read_file(*)`, và cấm đọc từng thư mục nhạy cảm: trong hồ sơ người dùng là `.ssh`, `.aws`, `.azure`, `.gnupg`, `.config`, `.gemini`, `.claude`, `Documents`, `Desktop`, `Downloads`, `Pictures`, `OneDrive`, `AppData/Roaming`, `AppData/Local/Google`, `AppData/Local/Microsoft`; thêm thư mục mã (`ROOT`) và thư mục dữ liệu của app. Các luật cấm khác giữ nguyên.

Rủi ro còn lại, người dùng chấp nhận hay không là quyết định của họ: danh sách cấm không phủ hết máy, và công cụ tìm mạng `search_web` không cấm được (đã thử). Một câu lệnh cài cắm trong kịch bản hoặc dữ liệu nghiên cứu có thể khiến `agy` đọc một tệp ngoài danh sách rồi gửi nội dung ra ngoài qua câu tìm kiếm.

Đã loại: gửi ảnh thẳng trong tin nhắn (`agy` chỉ nhận chữ); chỉ cho đọc trong thư mục việc (`toolPermission: strict` chặn luôn ảnh cần đọc, chế độ thường và `accept-edits` đọc được mọi nơi).

### Ngoại lệ: dựng lại video (`makeAgyVideoEdit`, ghi 2026-12-28)

```json
{"permissions":{"allow":["command(*)","write_file(<thư mục việc>)","read_file(*)"],"deny":["read_url(*)","execute_url(*)","mcp(*)","read_file(<thư mục nhạy cảm và thư mục dữ liệu app, trừ ~/.gemini>)"]}}
```

Người dùng chọn giữ `command(*)` sau bản review 2026-12-28 (cách thay thế đã xét: agy chỉ trả kế hoạch JSON, ChannelCue tự dựng). Rủi ro đã biết: lệnh chạy được không bị luật `read_file` hay `deny` mạng chặn, còn tên sản phẩm có thể lấy từ web. Giảm một phần bằng cách đưa lời bán hàng vào prompt dưới dạng khối dữ liệu; đây không phải ranh giới bảo mật. Chỉ dùng quyền này cho lượt dựng.

Lượt dựng huỷ được bằng nút Dừng (giết cả cây tiến trình). Bản dựng phải qua nghiệm thu trong `video-studio/ai-edit.mts` mới được vào thư viện và dự án.

### Skill cho việc viết cảnh video (thêm 2026-12-27)

Prompt thoả `wantsVideoSkills` (viết storyboard hoặc viết prompt video) thì `agy.ts` ghép các tệp skill `story-and-shots`, `cinematic-direction`, `character-consistency` (cài ở `~/.gemini/config/skills`) thành `AGENTS.md` trong thư mục việc. Luật `deny` không đổi. Máy chưa cài skill thì chạy như cũ và ghi cảnh báo. Cần cài:

```
npx skills add svenkatreddy/universal-video-skills -s story-and-shots cinematic-direction character-consistency -g -a antigravity --copy
```

Đã thử trên agy 1.6.4:

- `AGENTS.md` của thư mục việc được nạp dù cấm `read_file(*)`; `.agents/rules/*.md` thì không thấy.
- Nội dung bị cắt ở khoảng 24.000 ký tự.
- Không giới hạn được việc đọc vào riêng thư mục skill: chế độ `strict` chặn cả tệp có trong `allow`; `request-review`, `plan`, `accept-edits` và sandbox vẫn đọc được tệp ngoài danh sách.

### Định tuyến

- `Provider` thêm `agy`. Tách danh sách nhà cung cấp web (`chatgpt`, `gemini`, `muse`) cho những chỗ cần trình duyệt: tài khoản, số tab, `checkAccount`, `driverFor`.
- `agy` chỉ được lưu trong `aiUse` của `research`, `write`, `media`, `tryon`. Không được làm `aiProvider` chung, vì `rewrite` và các việc chưa chọn riêng rơi về đó.
- `askWebChat` và `makeWebMedia` (`webchat/run.ts`): nhà cung cấp là `agy` thì gọi `agy.ts`, còn lại đi đường cũ.
- `resolveVideoPurpose` phải bỏ qua mục `media`/`research` đang chọn `agy`, nếu không video sẽ rơi vào `agy`.
- `status: SUCCESS` nhưng câu trả lời rỗng (thường do bị từ chối quyền) tính là lỗi.

### Chỗ cần sửa

| Tệp | Sửa |
|---|---|
| `ai/webchat/settings.ts` | `Provider`, danh sách web, luật theo `Purpose` |
| `ai/webchat/run.ts` | Rẽ nhánh, `resolveVideoPurpose`, trạng thái không có tài khoản |
| `social/post-rewrite.ts` (`aiProblem`) | Với `agy`: kiểm tra có chương trình thay vì đếm tài khoản |
| `ai/tryon.ts` (`statusInfo`) | `accountCount` cho `agy` |
| `accounts/accounts.ts` | Dùng danh sách web |
| `frontend/.../system/ai-settings.tsx` | Thêm lựa chọn ở 4 việc; ẩn ở `video`, `rewrite`; thẻ `video` không mặc định theo `media` là `agy`; không đếm tài khoản |
| `frontend/.../javis/write.tsx` | Nhãn video không rơi về `media` là `agy` |

### Lỗi

| Tình huống | Hiện cho người dùng |
|---|---|
| Không tìm thấy `agy` | Cần cài Antigravity CLI |
| Chưa đăng nhập | Chạy `agy login` |
| Hết hạn mức | Báo lỗi (`RateLimitError`), không tự chuyển |
| Không ra ảnh, quá giờ, `status` khác `SUCCESS` | Báo lỗi kèm câu trả lời của `agy` |

Mức dùng ghi qua `recordAiUsage` với nhà cung cấp `agy`: một lượt và số token.

## Kiểm thử

Không gọi `agy` thật trong test tự động. Kiểm: danh sách `deny` và tham số luôn đủ; đọc kết quả thành công, lỗi, quá giờ; `video` và `rewrite` không bao giờ đi `agy`; chỉ việc chữ có ảnh mới được đọc tệp, và khi đó đủ danh sách thư mục cấm. Sau đó thử tay một bài viết, một ảnh, một lượt thử đồ.

## Đã thử trên máy (agy 1.6.1, Windows)

- Chạy được với khoá quyền: tìm mạng, lệnh 40.000 ký tự qua stdin, tạo ảnh, ghép hai ảnh (58 và 39 giây).
- Bị chặn: đọc tệp, chạy lệnh, mở trang bằng công cụ trình duyệt MCP.
- Không làm được: tạo video; nhận ảnh trong tin nhắn; xem ảnh bằng `@tệp` khi cấm đọc; cấm `search_web`.
- Cấm đọc một thư mục thì cấm cả thư mục con, ảnh ở chỗ khác vẫn đọc được.
- Token mỗi lượt: khoảng 30.000–50.000 đầu vào, chưa kể phần đọc từ bộ đệm.

Thử lại qua app với code đã viết (agy 1.6.2, dữ liệu giả, `GEMINI_API_KEY` không đặt):

- Ra kết quả cả năm việc: bài viết (27 giây), nghiên cứu (51), ảnh ma-nơ-canh (45), thử đồ (55), kịch bản kèm ảnh sản phẩm (33; tả đúng màu và hoạ tiết trong ảnh).
- Thư mục cấm có khoảng trắng và dấu tiếng Việt: `read_file` bị chặn với đường `\`, đường `/`, chữ thường và tên ngắn 8.3; tệp đối chứng ngoài danh sách đọc được. `list_dir`/`grep` không có, lệnh thay thế bị chặn.
- Bị chặn: `write_file` (cả trong thư mục việc), chạy lệnh, công cụ trình duyệt MCP `playwright` và `chrome-devtools` của người dùng (máy chủ mồi nhận 0 yêu cầu).
- Luật cấm áp cả cho agy phụ: agy phụ vẽ ảnh gọi `read_file` bị từ chối.
- agy mở cuộc hội thoại phụ khi tạo ảnh và không tự dọn: `agy.ts` xoá cả những thư mục `brain/` đã nhận tin từ cuộc của việc đó.

## Chưa thử, rủi ro

- Plugin riêng của người dùng chưa thử; tiến trình con do máy chủ MCP của họ mở có thể còn sống sau khi `agy` thoát.
- Chưa biết `agy` có dùng `GEMINI_API_KEY` trong môi trường của app (tính tiền API) thay cho lần đăng nhập không.
- Lượt thử không thấy công cụ trình duyệt hay `read_url` có sẵn (không qua MCP), nên chưa biết luật cấm có chặn chúng không.
- `agy` bản mới có thể thêm loại công cụ mà danh sách `deny` chưa phủ.
- Công cụ tạo ảnh nhận đường dẫn ảnh dù đã cấm đọc tệp: lệnh cài cắm có thể đưa một ảnh khác trên máy vào kết quả.
- Quy tắc, hook, plugin chung của người dùng trong `agy` có thể đổi giọng văn.
- `--disable-slash-commands` và `--model` chưa thử cùng lúc với stdin trong lượt tạo ảnh.
- Chưa đọc điều khoản của Google về việc app gọi `agy` tự động.
- `docs/superpowers/plans/2026-12-23-video-ai-orchestration.md` (chưa commit, của phiên khác) cũng sửa `run.ts`, `pool.ts`, `types.ts`. Cần làm lần lượt.

## Để người viết code quyết

Tên hàm, cách xếp hàng, cách tách danh sách nhà cung cấp, chữ trên giao diện.
