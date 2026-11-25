-- Số liệu phân tích theo nền tảng (TikTok trước). `account` = id tài khoản của app.
CREATE TABLE IF NOT EXISTS an_daily (
  platform text NOT NULL,
  account text NOT NULL,
  day date NOT NULL,
  metric text NOT NULL,
  value bigint NOT NULL,
  PRIMARY KEY (platform, account, day, metric)
);

-- Ảnh chụp tổng tích luỹ của từng bài tại ngày `taken_on` (TikTok không cho số theo ngày từng bài).
CREATE TABLE IF NOT EXISTS an_post_snapshot (
  platform text NOT NULL,
  account text NOT NULL,
  post_id text NOT NULL,
  taken_on date NOT NULL,
  title text NOT NULL DEFAULT '',
  url text NOT NULL DEFAULT '',
  posted_on date,
  views bigint NOT NULL DEFAULT 0,
  likes bigint NOT NULL DEFAULT 0,
  comments bigint NOT NULL DEFAULT 0,
  shares bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (platform, account, post_id, taken_on)
);
CREATE INDEX IF NOT EXISTS an_post_snapshot_taken ON an_post_snapshot (platform, account, taken_on);

-- Phân bổ khán giả: kind = gender | territory | active_hour.
CREATE TABLE IF NOT EXISTS an_breakdown (
  platform text NOT NULL,
  account text NOT NULL,
  taken_on date NOT NULL,
  kind text NOT NULL,
  key text NOT NULL,
  value numeric NOT NULL,
  PRIMARY KEY (platform, account, taken_on, kind, key)
);

-- Nhật ký các lần đồng bộ (thành công hoặc lỗi).
CREATE TABLE IF NOT EXISTS an_import (
  id serial PRIMARY KEY,
  platform text NOT NULL,
  account text NOT NULL,
  file_name text NOT NULL DEFAULT '',
  rows int NOT NULL DEFAULT 0,
  ok boolean NOT NULL,
  error text,
  imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS an_import_recent ON an_import (platform, account, imported_at DESC);
