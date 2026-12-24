-- Tin kênh đẩy tới (Fanpage, Zalo OA, Telegram): ghi trước khi báo "đã nhận", xoá khi đã vào hộp thư.
CREATE TABLE incoming_events (
  id integer PRIMARY KEY AUTOINCREMENT,
  channel text NOT NULL,
  payload text NOT NULL,
  tries integer NOT NULL DEFAULT 0
);
