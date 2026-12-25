# 17. Lộ trình khắc phục

Cỡ việc: S là một chỗ và test; M là vài tệp; L là thay hợp đồng hoặc dữ liệu cũ. Đây là cảm nhận về phạm vi, không phải thời gian.

## Đợt 1: dữ liệu sai chỗ và lời nói sai

| Thứ tự | Phát hiện | Việc | Cỡ | Cần quyết định |
|---|---|---|---|---|
| 1 | PROMPT-001 | Chỉ nạp thư mục cho khách, gỡ bản đã nạp sai | S–M | Thư mục nào dành cho khách |
| 2 | PROMPT-009, 010 | Duyệt trước, lưu sau; chỉ `true` là đạt | S | Không |
| 3 | PROMPT-002, 020, 021 | Một hàm hồ sơ có nhãn, giữ đủ điều cấm | S | Không |
| 4 | PROMPT-005 | Không hứa khi không báo được ai | S | Câu thay thế |
| 5 | PROMPT-014 | Sửa nhận địa chỉ | S | Không |
| 6 | PROMPT-004 | Chốt nguồn cho chữ không dấu | S | Không |
| 7 | PROMPT-007 | Tách ghi nhớ nội bộ và cho khách | M | Bản cũ xếp loại nào |

Việc 1 và 2 nên đi cùng nhau: số liệu đã bị bác hiện vẫn vào kho của bot.

## Đợt 2: dữ liệu đúng cho AI

| Thứ tự | Phát hiện | Việc | Cỡ |
|---|---|---|---|
| 8 | PROMPT-003 | Nhãn nguồn, giờ đồng bộ, loại giá trái | M |
| 9 | PROMPT-006 | Khối đơn hàng, cờ ý huỷ | M |
| 10 | PROMPT-015, 016 | Lỗi ghi đơn và tìm kiếm không làm mất lượt | M |
| 11 | PROMPT-013 | Khoá đệm gồm persona, model | S |
| 12 | PROMPT-012, 011 | Lịch sử theo ID, nhãn người nói | S |
| 13 | PROMPT-008 | Kiểm tin AI trước khi gửi khách cũ | S |
| 14 | PROMPT-034, 024 | Khối dữ liệu ngoài dùng chung | M |

## Đợt 3: chất lượng và chi phí

| Thứ tự | Phát hiện | Việc | Cỡ |
|---|---|---|---|
| 15 | PROMPT-018 | Tìm hàng trước, bớt `tu-khoa` | S |
| 16 | PROMPT-025, 026 | Chọn công cụ theo mục tiêu | M |
| 17 | PROMPT-027 | Câu cấm bịa dùng chung, prompt ở [15](15-rewritten-prompts.md) | S |
| 18 | PROMPT-030, 031, 032, 033 | Lịch đăng, giới hạn ngữ cảnh, ngày, số điện thoại | M |
| 19 | PROMPT-019, 022, 023, 028, 029, 035 | UI, cấu hình ẩn, mã chết | S |

## Đợt 4: quan sát

| Thứ tự | Việc | Cỡ |
|---|---|---|
| 20 | Prompt Inspector bản đầu | M |
| 21 | Bộ 25 ca chạy với model thật, có trần chi phí | M |
| 22 | PROMPT-017: quyết định giữ hay rời prompt máy chủ, dựa vào kết quả 21 | L |
| 23 | PROMPT-036: persona theo Page, chỉ khi có nhu cầu | M |

## Lưu ý khi thực hiện

- Checkout được nhiều phiên dùng chung. Xem `git status` và `git log` trước khi sửa, vì mã có thể đã đổi sau audit này.
- Đổi cách nạp tài liệu ảnh hưởng cả bot Kênh Chat lẫn hộp thư Social.
- Mỗi việc kèm test đã nêu ở [04](04-prompt-conflicts.md). Prompt mới chỉ thay sau khi có bộ so sánh trước và sau.
- Repo được ghi nhận là công khai. PROMPT-001 và PROMPT-034 mô tả đường rò dữ liệu, nên sửa trước khi đẩy bộ báo cáo này lên.
