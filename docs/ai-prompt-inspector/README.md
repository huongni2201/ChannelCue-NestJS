# AI Prompt Inspector

Xem một lượt AI đã nhận gì, trả gì, tốn bao nhiêu; thử prompt mà không đụng bot đang chạy.

| Tài liệu | Nội dung |
|---|---|
| [Hướng dẫn dùng](user-guide.md) | Cho chủ shop: bật, xem, thử, phát hành |
| [Kiến trúc](architecture.md) | Luồng ghi nhận, điểm chụp, module |
| [Dữ liệu](data-model.md) | Bảng, hạn lưu, xoá |
| [API](api-contracts.md) | `/api/ai-inspector` |
| [Thu thập và che dữ liệu](capture-and-redaction.md) | Mức thu, luật che, giới hạn |
| [Chẩn đoán](diagnostic-rules.md) | `PROMPT_001`–`PROMPT_024`, gợi ý |
| [Playground và So sánh](playground.md) | Preview, Mock, Live |
| [Phiên bản prompt](prompt-versioning.md) | Nháp, phát hành, khôi phục |
| [Kiểm thử prompt](regression-testing.md) | Test case, assertion |
| [Sự cố](troubleshooting.md) | Không thấy trace, lỗi thường gặp |

## Giới hạn cần biết trước

- Đường trả lời khách của Kênh Chat gọi `/v1/kenh-chat/tra-loi`. **Prompt hệ thống do máy chủ RevidAPI ghép**, repo này không thấy; trace chỉ có body gửi đi.
- Prompt gửi qua trang chat (ChatGPT, Gemini, Muse) hoặc `agy`: model, trần token, usage do nơi đó quyết định; token là ước lượng.
- Không có đăng nhập. Biên quyền là "chỉ mở trên máy này".
- Không tạo trace cho tin cũ.
- Live AI Test chưa từng chạy với nhà cung cấp thật trong lúc phát triển (chỉ provider giả).
