# Thu thập và che dữ liệu

## Mức thu

| Mức | Lưu |
|---|---|
| `off` | Không gì |
| `metadata` (mặc định) | Số liệu, nguồn, độ dài. Không nội dung |
| `redacted` | Thêm nội dung đã che |

Không có mức lưu thô. `AI_INSPECTOR=off` (biến môi trường) tắt hẳn.

## Che (`infrastructure/ai-trace/redact.ts`)

Chạy **trước khi ghi đĩa**, trên bản sao; dữ liệu gửi AI không đổi. Áp cho request, response, đoạn prompt, công cụ, tài liệu, dữ liệu ngoài, bộ nhớ, lỗi, export (export đọc từ DB), test case người dùng lưu, kết quả test, lỗi Live AI Test.

Che: khoá API, `Authorization`, token, cookie, mật khẩu, OTP, khoá trong query URL, email, SĐT Việt Nam, số thẻ/tài khoản/CCCD, địa chỉ, giá trị ở trường tên/địa chỉ/SĐT (và lần lặp lại của chúng trong văn bản), data URI.

Làm sạch lỗi thì chỉ lưu metadata, không bao giờ lưu payload thô.

## Không bảo đảm

- Tên người hoặc địa chỉ viết tự do, không có nhãn hay từ khoá, **có thể lọt** ở mức `redacted`.
- Phiên bản prompt lưu nguyên văn (là cấu hình đang chạy): đừng đặt khoá trong prompt.
- Xem trước Prompt và Playground hiện nội dung cấu hình thật cho người ngồi trên máy, không che.
- Live AI Test gửi nguyên nội dung bản nháp tới nhà cung cấp.

## Trần

`maxPayloadKB` mỗi payload, `maxTraceKB` mỗi trace (đoạn bị cắt có cờ), `maxTotalMB` tổng (xoá cũ nhất), `sampleRate` lấy mẫu.
