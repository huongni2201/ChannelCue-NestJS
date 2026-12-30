# Loại bài: kế hoạch triển khai

**Goal:** mỗi ý, phiên hội đồng và bài biết mình thuộc loại nào, đăng ở đâu.
**Architecture:** luật thuần ở `shared/post-content.ts`; ý giữ `contentType` + `channels`; bài giữ `contentType` + `manual` (kênh đăng tay) cạnh `targets` (kênh app tự đăng).
**Spec:** [thiết kế](../specs/2026-12-30-post-content-types-design.md)

## Review Focus

- Bài chỉ đăng tay không có `targets`: không được vào hàng đợi đăng.
- Bài cũ không có `contentType`: duyệt và hiển thị như trước.
- Duyệt Facebook xong mà TikTok chưa đăng: thẻ còn đó, không duyệt lại được.
- Bỏ qua khi đã đăng tay một phần: không quên phần đã đăng.
- Video lớn hơn 40MB: gắn được qua đường gửi tệp thô.

## Việc

- [x] 1. `shared/post-content.ts` (`readContent`, `mediaProblem`, `postFormat`), test `test/post-content.test.mts`.
- [x] 2. Bài: `posts.ts` nhận `contentType`, `manual`; `markPosted`; chặn duyệt thiếu tệp; `post-images.ts` chỉ vẽ cho loại ảnh.
- [x] 3. Ý: `ideas.ts` lưu loại, kênh; `page-plan.ts` có `contentTarget`, chỉ tự viết Bài + ảnh.
- [x] 4. Luật viết `content-rules.ts`; hội đồng (`post-handoff.ts`, `prompts.ts`) và `javis.write`, `lab.startResearch` dùng chung.
- [x] 5. HTTP: sửa ý, tạo bài theo loại, gửi tệp, đánh dấu đã đăng. `customer-care.ts` trả video, kênh.
- [x] 6. Giao diện: ô chọn loại dùng chung, thẻ ý, mở hội đồng, Viết bài AI, Chờ duyệt.
- [x] 7. Typecheck, build, test liên quan, xem trên app, cập nhật `AGENTS.md`.
