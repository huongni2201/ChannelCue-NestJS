# 16. Thiết kế Prompt Inspector

Chỉ là thiết kế. Chưa có mã.

## Mục đích

Chủ shop hoặc người hỗ trợ trả lời được: “Với câu này, AI nhận gì, vì sao thiếu, và ai đã thay đổi?”

## Phạm vi bản đầu

1. **Xem trước, không gọi AI.** Nhập câu khách, chọn kênh, bấm “Xem AI nhận gì”.
2. **Các khối theo thứ tự**, mỗi khối có: nhãn, nguồn (Cách trả lời, Hồ sơ, Kho, tài liệu X), số ký tự, token ước lượng, trạng thái (đủ, bị cắt, bị bỏ, lý do).
3. **Quyết định của mã:** hỏi nhanh, câu đệm, câu chờ, số lần gọi `tu-khoa`.
4. **Cảnh báo:** điều cấm bị cắt, hai giá cho cùng sản phẩm, đồng bộ quá hạn, tài liệu nội bộ trong kết quả.
5. Một dòng cố định: “Phần prompt trên máy chủ RevidAPI không hiển thị được.”

## Cách dựng

- Tách `respond` [reply-engine.mts:131](../../../backend/modules/chat-hub/domain/reply-engine.mts#L131) thành hai bước: chuẩn bị yêu cầu và gửi. Xem trước chỉ chạy bước đầu.
- Xem trước **không được** ghi bộ nhớ, tin nhắn, bài học thiếu, đơn hàng, vé hỏi chủ. Hiện `rememberCustomer` và `reportKnowledgeGap` có ghi, nên bước tách là bắt buộc.
- `tu-khoa` có gọi mạng. Mặc định bỏ qua và ghi “sẽ hỏi thêm từ khoá”.
- Đặt trong trang Thử bot [bot-tester.tsx](../../../frontend/src/features/chat-hub/bot-tester.tsx), không thêm trang mới.

## Xem lại lượt đã chạy

Mặc định chỉ lưu dữ liệu mô tả, không lưu nội dung:

| Trường | Ví dụ |
|---|---|
| Thời điểm, kênh, mã cuộc đã băm | |
| Phiên bản prompt, model, có dùng dự phòng không | |
| Độ dài từng khối, có bị cắt không | |
| Tên nguồn, điểm mạnh yếu | |
| Kết quả: gửi, im lặng, câu chờ, lỗi | |

Lưu nội dung chỉ khi chủ bật chế độ gỡ lỗi cho **một cuộc**, tự tắt sau 60 phút, xoá sau 24 giờ. Hai con số này là đề xuất.

## Quyền và che dữ liệu

- App không có đăng nhập, chỉ dựa vào truy cập từ máy cục bộ. Route mới phải nằm sau `denyForwardedRequest` và không được thêm vào `OPEN_PATH`.
- Không bao giờ hiện khoá API, header, cookie.
- Che SĐT, email, địa chỉ trong bộ nhớ và lịch sử. Có sẵn `maskPhones` cho SĐT; email và địa chỉ cần thêm.
- Ảnh hiện dưới dạng “1 ảnh, kích thước”, không hiện dữ liệu.
- Không gửi nội dung xem trước ra dịch vụ ngoài. Không đưa vào gói báo lỗi.

## Test khi xây

Xem trước không đổi số dòng của bất kỳ bảng nào; yêu cầu xem trước bằng yêu cầu gửi thật với cùng đầu vào; SĐT và khoá không xuất hiện trong phản hồi; gọi qua tunnel bị từ chối.
