# Backend — HTTP, dữ liệu và vòng đời

Nội dung tách theo lĩnh vực: route mới đọc hay ghi nội dung phải nằm trong `FIELD_PATHS`, việc nền gọi `runInField(fieldIdOf(record))`. Xem [Nhiều lĩnh vực](../docs/architecture.md#nhiều-lĩnh-vực).

Đọc [kiến trúc](../docs/architecture.md) khi thêm route, module hay bảng. Quy tắc riêng cho [Chat Hub](modules/chat-hub/AGENTS.md), [Social](modules/social/AGENTS.md) và [Video Studio](modules/video-studio/AGENTS.md) bổ sung cho tệp này.

## Phân trách nhiệm

- `server.ts` sở hữu listener. `app.module.ts` ghép module và cấp phụ thuộc liên module. Giữ Social cuối vì router bắt các đường dẫn còn lại. Đăng ký handler cụ thể trước fallback.
- Controller đọc và xác thực đầu vào, gọi nghiệp vụ, chuyển kết quả sang HTTP. Đưa quyết định nghiệp vụ vào hàm hoặc service có thể test riêng. Để repository quản lý truy vấn và giao dịch. Tách theo hành vi khi một thay đổi buộc sửa nhiều phần không liên quan.
- Qua ranh giới module, dùng API công khai hoặc truyền hàm cần thiết qua điểm khởi tạo. Module sở hữu dữ liệu quyết định vị trí file, tên trường và cách đọc. Ví dụ Social lấy Page qua `modules/chat-hub/public-api.mts`.
- Lấy đường dẫn gốc từ `infrastructure/store.ts` và cổng từ `infrastructure/runtime.ts`. Kiểm tra cả chạy từ repo lẫn desktop. Giữ quy ước import của NodeNext, nguồn `.mts` tham chiếu đầu ra `.mjs`, nguồn `.ts` thường tham chiếu `.js`.

## Gọi AI và AI Inspector

- Chỗ gọi model mới bọc bằng `recordCall` (và `withTrace` cho cả lượt) từ `infrastructure/ai-trace/index.ts`. Ghi nhận không được đổi payload gửi đi hay ném lỗi ra nghiệp vụ.
- Prompt người dùng sửa được thì module sở hữu đăng ký `PromptOwner`; xem trước và playground dùng đúng hàm dựng của lượt thật, không dựng lại. Xem [tài liệu AI Inspector](../docs/ai-prompt-inspector/architecture.md).

## Route và dữ liệu trả về

- Mặc định route quản trị chỉ phục vụ cục bộ. Giữ kiểm tra Host, Origin, CORS, `denyForwardedRequest` và middleware của module. Khi cần webhook công khai, đối chiếu cả cổng chung và danh sách cho phép của module, kiểm thử một đường dẫn được phép và một đường dẫn bị chặn.
- Giới hạn body trước khi phân tích. Giữ byte gốc khi cần xác minh webhook. Giữ đúng định dạng lỗi mà client đang xử lý. Với cấu hình trả ra UI, chọn trường được phép hoặc che bí mật trước khi serialize.
- Dùng logger theo module. Ghi ID tác vụ, trạng thái và thời lượng khi cần điều tra. Lọc header xác thực, payload chứa phiên và nội dung khách.
- Việc chạy lâu báo tiến độ qua `infrastructure/activity.ts` (`startActivity`, `step`, `end` trong `finally`) và gắn `meta` của nó vào log.

## SQLite và tác vụ nền

- Thêm migration mới trong `migrations/` với số thứ tự chưa dùng. Kiểm tra DB trống và DB có dữ liệu cũ. Đổi tên trường lưu trữ cần kế hoạch chuyển đổi và kiểm tra đọc lại.
- Ràng buộc tính duy nhất ở nơi lưu. Khi nhiều bản ghi sinh cùng lượt, dùng ID nguồn ổn định hoặc ID riêng từng bản ghi. Kiểm tra cả số hàng và nội dung sau khi chạy lại.
- Giữ giao dịch ngắn. Nhận việc có điều kiện, gọi mạng ngoài giao dịch, đọc lại trạng thái và quyền sở hữu trước khi ghi kết quả. Nếu thao tác ngoài đã thành công nhưng ghi DB lỗi, phân biệt lỗi lưu với lỗi gửi trước khi thử lại.
- Đăng ký khởi động và dừng qua `AppLifecycle`. Ngăn hai lượt chạy chồng nhau, dọn timer và tiến trình con khi dừng. Kiểm tra lỗi khởi động, phản hồi 503 của module chưa sẵn sàng và trạng thái trên `/api/health`.
