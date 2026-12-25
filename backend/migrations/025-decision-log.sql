-- Vì sao bot trả lời (hay im) từng tin: chỉ mã và lý do, không có nội dung tin.
CREATE TABLE reply_decisions (
  id integer PRIMARY KEY AUTOINCREMENT,
  at integer NOT NULL,
  conversation_key text NOT NULL,
  message_id text,
  outcome text NOT NULL,
  reason text,
  sources text,
  model text
);
-- Tin kênh xử lý hỏng được giữ lại 7 ngày để Cảnh báo nhìn thấy.
ALTER TABLE incoming_events ADD COLUMN error text;
ALTER TABLE incoming_events ADD COLUMN failed_at integer;
