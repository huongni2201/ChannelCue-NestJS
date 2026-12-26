# Đăng bài vào nhóm bằng Page

## Thiết kế (đã duyệt 2026-12-26)

- Mục đích: bài vào nhóm Facebook đăng dưới tên Page, không chỉ trang cá nhân.
- Đích nhóm thêm trường `actAs` (ID Page, bỏ trống = trang cá nhân). Khóa đích không đổi, nên một bài chỉ đăng một lần vào mỗi nhóm, theo tư cách chọn sau cùng. Dữ liệu cũ giữ nguyên.
- Ô soạn bài, mục Nhóm: chọn "Đăng với tư cách"; danh sách là nhóm mà tư cách đó đã tham gia.
- Bình luận đầu dùng cùng tư cách.
- Không chuyển được sang Page thì dừng trước khi gõ, không đăng nhầm bằng trang cá nhân.
- Cách đã loại: loại đích mới cho "nhóm của Page" (phải sửa nhiều nơi hơn).
- Ngoài phạm vi: Google Sheets, lịch, màn feed nhóm, Evergreen.

## Việc cần làm

1. Test đỏ `test/post-group-as-page.test.mts`: lưu bài giữ `actAs`, loại `actAs` không phải số; publisher truyền `actAs` xuống kênh đăng; bình luận đầu mang `actAs`.
2. Máy chủ: `posts.ts` (giữ và kiểm `actAs`), `publisher.ts` (truyền), `first-comment.ts` (dùng), `browser.ts` (mở phiên bằng Page, kiểm cookie `i_user` trước khi soạn).
3. Giao diện: `post-model.ts`, `use-destinations.ts`, `destinations.tsx`.
4. `npm run typecheck`, `npm run build`, test đăng bài, `npm run build:frontend`.
