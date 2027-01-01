# Frontend — dashboard và trải nghiệm sử dụng

## Vị trí và luồng dữ liệu

- Đặt giao diện, hook, kiểu dữ liệu và HTTP theo nghiệp vụ ở `src/features/<nhóm>/`. Dùng thành phần chung trong `src/shared/ui/` khi phù hợp. Giới hạn CSS riêng trong khu vực tính năng để tránh ảnh hưởng trang khác.
- Khi thêm tab, cập nhật khóa, nhãn và slug trong `shared/nav.ts` ở gốc repo, tiêu đề trong `TITLES` nếu cần và component trong `src/app/routing/registry.tsx`. Kiểm tra mở URL trực tiếp, tải lại, quay lại và trạng thái tab đang chọn.
- Dùng HTTP client hiện có của tính năng. Tách trạng thái đã lưu, bản nháp và trạng thái yêu cầu. Hủy hoặc bỏ qua phản hồi cũ khi đổi tài khoản, hội thoại hay dự án. Khi lưu lỗi, giữ dữ liệu người dùng vừa nhập.
- Lĩnh vực: đổi nút thì trang mount lại; bản nháp trong trình duyệt dùng khoá `fieldKey`; màn xem chung (Chờ duyệt, Lịch đăng) dùng `FieldTag` và `FieldFilter` (`dashboard/field-tag.tsx`). Một lĩnh vực thì giao diện như trước.
- Với Chat Hub, đối chiếu `types.ts`, `draft.ts`, `api.ts` và form liên quan với controller. Ví dụ khi sửa luật nhắc, giữ ID ổn định qua thao tác sửa, kiểm tra bật/tắt, xóa luật cuối cùng, lưu và tải lại. Trường bí mật đã che cần được nhận diện khi lưu.
- Với Video Studio, tách tính toán và thứ tự gọi dịch vụ khỏi hook React. Tham khảo workflow trong `src/features/video-studio/create/`. Kiểm tra đổi dự án giữa lúc AI đang tạo và thử lại sau lỗi.

## Trước khi giao

- Kiểm tra đang tải, dữ liệu rỗng, thành công, lỗi và thử lại. Chặn nhấn gửi hai lần khi đang lưu. Hiển thị lỗi gần thao tác, cung cấp nhãn cho nút chỉ có biểu tượng, kiểm tra Tab, Enter và focus sau khi đóng hộp thoại.
- Kiểm tra màn hình hẹp và rộng, tên dài và danh sách nhiều mục. Với thay đổi nhìn thấy được, nêu rõ luồng đã thao tác thực tế.
- Chạy `npm run build:frontend` từ gốc. Dashboard được phân phối qua `frontend/build/index.html` đã theo dõi trong Git. Xem diff nguồn và đầu ra, tránh sửa HTML đã build bằng tay.

## Dữ liệu dashboard

- Dùng `src/shared/lib/http.ts` cho JSON, tải tệp và upload. Đặt hàm gọi theo nghiệp vụ cạnh tính năng. Truyền tín hiệu huỷ của `useRemote` xuống hàm GET. Hàm tải phải có tham chiếu ổn định, đổi khi tài khoản hoặc bộ lọc đổi.
- `useDashboardSource` dành cho dữ liệu cần làm mới cùng thanh điều hướng. Lấy hộp thư Social từ `InboxContext` để danh sách và số chưa đọc dùng chung một lần tải. Giữ thao tác quét thật tách khỏi việc đọc dữ liệu đã lưu.
- Khi sửa cơ chế tải, chạy `node test/frontend-state-smoke.mts` sau build và kiểm tra các phản hồi về muộn, lỗi tạm thời và dữ liệu nhập chưa lưu.

## Theo dõi phiên đăng nhập

- Dùng `src/shared/lib/poll-until.ts` để chờ kết quả QR hoặc đăng nhập trình duyệt. Truyền AbortSignal vào GET, kiểm tra điều kiện hoàn tất và giới hạn thời gian. Chạy `node test/connection-smoke.mts` sau khi build frontend.
