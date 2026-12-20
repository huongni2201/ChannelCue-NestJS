-- Giữ quyền gửi qua cả lần khởi động lại khi chưa xác nhận được kết quả.
ALTER TABLE drip_sent ADD COLUMN sending INTEGER NOT NULL DEFAULT 0;
