-- Dọn dữ liệu, thống kê và báo cáo lọc theo thời gian gửi.
CREATE INDEX IF NOT EXISTS messages_sent_at ON messages(sent_at);
