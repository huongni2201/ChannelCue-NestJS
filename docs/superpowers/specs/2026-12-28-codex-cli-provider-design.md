# Thay ChatGPT web bằng Codex CLI

## Mục đích
Bỏ tự động hoá trình duyệt chatgpt.com. Việc chữ và ảnh chạy qua `codex exec` bằng đăng nhập `codex login` trên máy.
Hạn mức ChatGPT và Codex dùng chung, nên đổi sang CLI không tiết kiệm hạn mức.

## Các cách
1. **Codex là nhà cung cấp riêng, cạnh `agy`** (chọn). Giữ nguyên mặc định `agy`.
2. Codex thay luôn `agy`. Ngoài yêu cầu.

## Hành vi
- Việc chữ, tạo ảnh, thử đồ chọn được Codex. Video chỉ còn Gemini, Muse.
- Cài đặt cũ `chatgpt` đọc thành `codex`; riêng video thành "chưa chọn".
- Tài khoản ChatGPT đã lưu được giữ trong DB, không dùng, không thêm mới.
- Model: mặc định của Codex CLI. Chọn model theo việc vẫn chỉ dành cho `agy`.

## An toàn
Prompt có nội dung của người lạ. Codex chạy với `--sandbox read-only`, không nạp cấu hình và luật của người dùng,
tắt shell, plugin, app, agent phụ và điều khiển trình duyệt/máy tính, trong thư mục tạm riêng.
Đã thử ngày 28/12/2026 (codex-cli 0.171.0): yêu cầu đọc tệp ngoài thư mục việc trả về `NO-ACCESS`.
Đây là kết quả của một lần thử, không phải bảo đảm; nâng Codex CLI thì thử lại.
