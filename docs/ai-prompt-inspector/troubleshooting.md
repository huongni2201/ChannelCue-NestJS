# Sự cố

| Thấy | Lý do, cách xử |
|---|---|
| "Tin này không có trace" | Tin cũ, câu hỏi nhanh/không gọi AI, không trúng lấy mẫu, đã hết hạn hoặc đã xoá |
| "Inspector đang tắt thu thập" | Cài đặt `off`, hoặc `AI_INSPECTOR=off`, hoặc module khởi động lỗi (xem log `ai-trace`) |
| Chỉ có số, không có nội dung | Mức `metadata`. Đổi sang `redacted` cho tin sau |
| Không có prompt hệ thống | RevidAPI ghép trên máy chủ của họ |
| Token "ước lượng", chi phí "Unknown" | Nhà cung cấp không trả usage; chưa đặt đơn giá ở Chi phí AI |
| 403 | Đang mở qua đường hầm hoặc bằng tên miền khác `localhost`/`127.0.0.1` |
| 409 khi phát hành | Nội dung đang chạy đã đổi. Tải lại, xem khác biệt, phát hành lại |
| Live AI Test mờ | Chưa bật trong Cài đặt |
| Trace `interrupted` | App tắt giữa lượt |
| Log "Hàng đợi ghi trace đầy" | Quá nhiều lượt cùng lúc; trace bị bỏ, bot không bị ảnh hưởng |

Kiểm tra: `node --test test/ai-inspector-*.test.mts` (sau `npm run build`). Giao diện: `node test/ai-inspector-smoke.mts` (sau `npm run build:frontend`, cần Chrome).
