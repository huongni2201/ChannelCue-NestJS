# Kiểm thử prompt

Test case: tên, mô tả, đầu vào (như bản nháp Playground), hành vi mong đợi, phản hồi giả, assertion, tag. Persona để trống = chạy bằng nội dung đang chạy; chọn phiên bản khi chạy thì phiên bản thắng.

Assertion: `contains`, `not_contains`, `exact`, `json_valid`, `required_field`, `forbidden_field`, `max_tokens`, `segment_included`, `segment_excluded`, `no_unresolved_variables`, `no_duplicate_message`, `expected_tool`, `no_tool`, `forbidden_tool`. Ba loại công cụ luôn `BLOCKED`: các prompt hiện có không có đường gọi công cụ.

| Kết quả | Nghĩa |
|---|---|
| PASS / FAIL | Đã kiểm |
| SKIPPED | Chế độ này không có dữ liệu để kiểm |
| BLOCKED | Không chạy được |

- Preview: kiểm cách lắp prompt (tất định).
- Mock: kiểm với phản hồi giả; **không** đánh giá model.
- Live: gọi thật, tắt mặc định, xác nhận, tối đa 20 test.

"Nạp bộ mẫu" thêm 20 case dữ liệu giả. Case "Placeholder chưa thay" cố ý FAIL; case công cụ BLOCKED; vài case ghi rõ giới hạn (tiếp quản, timeout, retry kiểm ở test tích hợp). So sánh hai phiên bản: chọn "So với phiên bản".
