# Social — tài khoản, queue và đăng bài

## Mở rộng chức năng

- Route mới đặt ở `http/routes/`, đăng ký qua `http/routes/index.ts`. Kiểm tra method, đường dẫn trùng, phản hồi lỗi và trường hợp route không tồn tại.
- Tra manifest trong `backend/ops/` trước khi thêm thao tác nền tảng. Phân biệt thao tác có mô tả với thao tác thực sự chạy được. Test tham số bắt buộc, mã hóa và phản hồi thiếu trường bằng dữ liệu giả.
- Dùng API công khai của Chat Hub cho Page đã nối. Giữ token trong backend. Khi đổi tài khoản hoặc ngắt kết nối, kiểm tra cache và tác vụ chờ có còn trỏ đến tài khoản cũ không.
- Bản ghi theo lĩnh vực: tạo thì kèm `...fieldStamp()`, liệt kê, sửa và xoá thì lọc `inCurrentField`. Đường đăng mới phải kiểm Page cùng lĩnh vực (`social/page-fields.ts`); thao tác ghi mới dưới tên Page phải gọi `assertActingAs`. Loại dữ liệu mới theo lĩnh vực phải `registerFieldUse`.

## Quyền xử lý tác vụ

1. Khi nhận bài đăng, tính lại danh sách đích hiện tại. Đăng ký bộ xác định tài khoản cho loại việc mới có nhiều đích. Khóa toàn bộ tài khoản cần thiết trong cùng giao dịch với nhận việc.
2. Dùng mã chủ sở hữu riêng cho từng lượt. Gia hạn khóa trong lúc chạy. Chỉ chủ còn hiệu lực được hoàn tất hoặc giải phóng khóa. Lượt cũ kết thúc muộn phải giữ nguyên kết quả của lượt mới.
3. Phân biệt chờ hạn mức, lỗi có thể thử lại, lỗi dứt điểm và hủy. Khi một số đích đã thành công, đối chiếu kết quả từng đích trước khi chạy lại. Với timeout chưa rõ kết quả đăng, kiểm tra trạng thái bên ngoài qua cơ chế sẵn có trước khi gửi lại.
4. Khi đổi cách khôi phục việc, kiểm tra tình huống ứng dụng dừng giữa chừng và việc còn heartbeat. Giữ nhất quán giữa `cc_tasks`, `cc_account_locks` và trigger giải phóng khóa.

## Kiểm chứng

Dùng [hướng dẫn test](../../../test/AGENTS.md) với `task-queue.test.mts` và `publisher-queue.test.mts`. Thử hai việc cùng tài khoản, hai tài khoản độc lập, hủy khi đang chờ và hoàn tất muộn. Kiểm tra số lần gọi kênh giả cùng trạng thái DB.

## Bài soạn từ Google Sheet

- `social/sheet-posts.ts` chỉ sửa bài khi trạng thái hoặc nội dung dòng đổi (`applied`). Giữ quy tắc này, nếu không lượt 5 phút sẽ ghi đè việc chủ sửa trong app.
- Tạo bài và ghi `db.postSheet` liền nhau, không `await` ở giữa. Chạy `test/sheet-posts.test.mts` khi đổi trạng thái bài hoặc cách publisher ghi `results`/`note`.
- Đổi hợp đồng HTTP thì đổi cả `chat-hub/lib/post-sheet-script.mts`: chủ phải dán lại mã, nên giữ tương thích với mã cũ.

## Trình duyệt và TikTok

- Giữ quản lý phiên, cookie và khóa profile trong `social/browser-session.ts`; thao tác tìm và tham gia nhóm thuộc `social/browser-groups.ts`. Các hàm từ `social/browser.ts` giữ hợp đồng import hiện có.
- `platforms/tiktok-data.ts` xử lý dữ liệu phiên và phản hồi, `platforms/tiktok-rate.ts` sở hữu trạng thái nhịp. Dùng duy nhất bộ trạng thái nhịp đó qua `platforms/tiktok.ts`.
- Việc video ghim đúng tài khoản qua `ai/webchat/video.ts` (`openBalanced(provider, accountId)`); driver phải gọi `beforeSubmit` ngay trước khi bấm gửi, chỉ bấm một lần và ném lỗi nếu đính kèm hỏng hoặc trang không nhận ảnh dán. Lời gửi dựng bằng `videoRequestText` (`shared/video-jobs.ts`) để giao diện hiện đúng nguyên văn.
- Trong `ai/webchat/`, dùng `media.ts` cho chờ và tải media và `reply-status.ts` cho nhận diện phản hồi tạm.

## Việc chạy trong trình duyệt của app

- `social/browser-tasks.ts` chạy quét/úp bài/gửi tin/quét tự động và `fetch` trong hồ sơ; `social/messenger.ts` gửi Messenger; `social/recorder.ts` ghi request; `platforms/bridge.ts` chỉ giữ sổ việc.
- Mọi phiên tự động đi qua `openSession` (chặn khi dừng khẩn cấp hoặc tài khoản đang nghỉ). Việc ghi (gửi tin, úp bài) bắt buộc hồ sơ đã đăng nhập trong app.
- Việc dở dang khi app tắt không tự chạy lại; tin đang gửi dở chuyển sang lỗi để người dùng kiểm tra.

- Gửi tin đã bấm Enter mà chưa xác nhận được thì trả `maybeSent`: không soạn thêm cho khách đó, chỉ người dùng tự bấm duyệt riêng tin mới gửi lại (`approve` với `confirmed`).
- Đường gửi mới gọi `noteFailure(tài khoản, lỗi, { url, comment, kind })`: lỗi `unsure` có thể đã lên nên vẫn tính vào hạn mức (`test/unsure-quota.test.mts`).
- Tiêu đề `startActivity` và log của việc gửi tin không chứa tên, id hay SĐT khách.
- Việc dài đọc lại cấu hình và dữ liệu nguồn sau mỗi `await`: chiến dịch đổi tài khoản/nội dung thì dừng, khách bị xoá thì bỏ nháp.

## Marketing, Outreach và Agent

- Marketing dùng một bộ trạng thái và hàng đợi trong `marketing-shared.ts`. Radar, leads, bump và nhóm ở các file cùng tên. Entry point `marketing.ts` đăng ký scheduler.
- Outreach tách cấu hình, mẫu tin và soạn nháp khỏi hàng đợi gửi. Quản lý quyền gửi và kết quả trong `outreach.ts`.
- Agent giữ hạn mức và cờ dừng ở `agent-state.ts`; tool ở `agent-tools.ts`; lịch và lượt chạy ở `agent.ts`.

## Ý tưởng và lịch Page

- `social/ideas.ts` giữ kho ý tưởng (`getDb().ideas`); `idea-generator.ts` thu tín hiệu và gọi AI mỗi tuần; `idea-learning.ts` tổng kết theo loại; `page-plan.ts` soạn bài 7 ngày.
- Bài `source: "idea"` luôn vào `review`. Mọi màn duyệt đi qua `approvePost` (`social/posts.ts`): lưu nội dung vừa sửa cùng lúc, duyệt muộn thì dời sang khung giờ trống. Hai ticker mặc định tắt.
- Loại bài (`shared/post-content.ts`) quyết định kênh, tệp cần có và dạng bài. `targets` là nơi app tự đăng, `manual` là TikTok, Instagram do chủ đăng tay: app không gọi các kênh đó, chỉ `markPosted` ghi khi chủ bấm “Đã đăng”. Bài không có `targets` không được vào lịch đăng. Bài cũ không có `contentType` thì không xét thiếu tệp.
- `phone-links.ts` cấp mã QR mở bài trên điện thoại; `http/phone-page.ts` là trang Social duy nhất trả lời Internet. Không thêm thao tác sửa bài, không ghi mã vào log. Chạy `test/phone-links.test.mts` và `test/request-guards.test.mts` khi đổi.
- `post-images.ts` tạo ảnh AI nền cho bài chữ đang chờ duyệt (0, 1 hoặc 4 ảnh theo `pagePlan().images`). Bài trong `imagesInProgress` chưa vào lịch đăng được, đường mới phải gọi `assertImagesReady` (`social/posts.ts`); trạng thái bài đổi giữa chừng thì bỏ ảnh. Test phải truyền hàm tạo ảnh giả hoặc `images: 0`.
- Che SĐT và bỏ tên khách trước khi gửi AI. Bình luận chiến dịch chỉ tự đăng khi chế độ `automatic` và chiến dịch bật `autoApprove`.

## Prompt và nội dung AI

- Ghi nhớ "Bộ não" mặc định là nội bộ; chỉ ghi nhớ `forCustomers` mới vào `context()`.
- Tin AI viết được gửi thẳng (remarketing) phải qua `outboundProblem`, không đạt thì dùng mẫu gốc. Khách có lượt gửi `unsure` được ghi ở `remarketing.maybeSentAt`, chỉ gửi lại khi người dùng xác nhận.
- Chữ từ bên ngoài (tin khách, bài viết, bình luận) bọc bằng `dataBlock`. Prompt viết nội dung kèm `NO_INVENT_RULE`. Prompt viết bài đăng kèm `tourPriceBlock()` (`chat-hub/public-api.mts`): bảng giá là tài liệu `tour-schedule-for-bot.txt`. Đường nào tự đăng bài AI viết phải hỏi `tourPostProblem()` (cùng tệp) trước: lệch giá hoặc ngày thì để Chờ duyệt. Màn hiện bài thì tính cảnh báo lúc đọc, không lưu.
- Công cụ mới của Trợ lý phải được xếp vào `TOOL_GROUPS` (`ai/agent.ts`), nếu không sẽ không tới AI khi mục tiêu khớp nhóm khác.

## AI qua Antigravity (`agy`)

- `ai/agy.ts` luôn chạy `agy` kèm luật cấm quyền. Chỉ việc chữ có ảnh đính kèm được mở đọc tệp, trừ các thư mục nhạy cảm và thư mục dữ liệu app. Thêm biến môi trường trỏ tới nơi lưu dữ liệu thì thêm vào danh sách cấm.
- Prompt viết cảnh video (`wantsVideoSkills`: storyboard và viết prompt video) được chép thêm skill từ `~/.gemini/config/skills` vào `AGENTS.md` của thư mục việc. agy tự nạp tệp này khi vẫn cấm `read_file`, nên đừng mở quyền đọc chỉ để đọc skill.
- Ngoại lệ duy nhất được chạy lệnh và ghi tệp: `makeAgyVideoEdit` (dựng lại video AI vừa tạo, gọi từ `video-studio/ai-edit.mts`). Người dùng đã chọn quyền này. Luật cấm đọc không chặn được lệnh và `--sandbox` trên Windows cũng không, nên không dùng lại quyền này cho việc khác, nhất là việc có nội dung từ khách hoặc từ web.
- Video tải từ mạng (`video-studio/remix.mts`) đi qua `watchWebVideo`: Gemini web xem và trả chữ, không có công cụ nào trên máy.
- Đổi luật cấm hoặc cách chạy tiến trình thì sửa `test/agy.test.mts` và spec `docs/superpowers/specs/2026-12-23-agy-provider-design.md`.
- Từng tác vụ chọn AI riêng, mặc định agy trừ video chỉ dùng AI web. Viết lại bài nhóm, soạn tin chăm khách và tự gợi ý trả lời qua agy chạy song song, chung trần `settings.aiParallel` (mặc định 4, tối đa 12; hàng `parallel`); nhà cung cấp khác tuần tự. Kiểm tra dữ kiện và lưu từng kết quả ngay khi xong.

## Câu AI viết gửi cho khách

- Câu tự gửi phải qua `unbackedFact` (`ai/webchat/prompt.ts`): giá, %, link, số điện thoại, ưu đãi không có trong tài liệu hoặc hồ sơ shop thì chờ duyệt; tin chào khách mới thì dùng mẫu. Nơi ghi `suggestion` mới phải ghi cả `facts`.
- Prompt viết bài Facebook dùng chung `social/facebook-post-rules.ts`; hội đồng và Viết bài bằng AI lấy luật theo loại bài ở `social/content-rules.ts`.
