-- SQLite. Thời điểm lưu dạng chuỗi ISO UTC (so sánh chuỗi = so sánh thời gian); JSON lưu dạng text.

-- Hàng đợi việc nền (Social).
CREATE TABLE IF NOT EXISTS cc_tasks (
  seq integer PRIMARY KEY AUTOINCREMENT,
  id text NOT NULL UNIQUE,
  kind text NOT NULL,
  what text NOT NULL,
  created_by text NOT NULL DEFAULT 'human',
  priority integer NOT NULL DEFAULT 1,
  account_id text,
  platform text,
  payload text NOT NULL DEFAULT '{}',
  not_before text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ref_of text,
  dedupe_key text,
  status text NOT NULL DEFAULT 'queued',
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  queued_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  started_at text,
  finished_at text,
  locked_by text,
  locked_until text,
  result text,
  error text,
  blocked_reason text
);
CREATE INDEX IF NOT EXISTS cc_tasks_claim ON cc_tasks(status, not_before, priority, seq);
CREATE UNIQUE INDEX IF NOT EXISTS cc_tasks_dedupe ON cc_tasks(dedupe_key)
  WHERE dedupe_key IS NOT NULL AND status IN ('queued', 'running', 'blocked');

CREATE TABLE IF NOT EXISTS cc_account_locks (
  account_id text PRIMARY KEY,
  task_id text,
  what text NOT NULL DEFAULT '',
  since text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  locked_until text NOT NULL
);

-- Kênh Chat. Giá trị lưu trong cột vẫn tiếng Việt (xem backend/modules/chat-hub/GLOSSARY.md).
CREATE TABLE IF NOT EXISTS documents (
  name text PRIMARY KEY,
  content text NOT NULL,
  saved_at integer NOT NULL
);

-- `normalized` = văn bản đã bỏ dấu và tách từ; document_chunks_fts đánh chỉ mục toàn văn trên đó.
CREATE TABLE IF NOT EXISTS document_chunks (
  id integer PRIMARY KEY AUTOINCREMENT,
  document_name text NOT NULL REFERENCES documents(name) ON DELETE CASCADE,
  content text NOT NULL,
  normalized text NOT NULL
);
CREATE INDEX IF NOT EXISTS document_chunks_document ON document_chunks(document_name);
CREATE VIRTUAL TABLE IF NOT EXISTS document_chunks_fts USING fts5(normalized, content='document_chunks', content_rowid='id', tokenize='unicode61');
CREATE TRIGGER IF NOT EXISTS document_chunks_ai AFTER INSERT ON document_chunks BEGIN
  INSERT INTO document_chunks_fts(rowid, normalized) VALUES (new.id, new.normalized);
END;
CREATE TRIGGER IF NOT EXISTS document_chunks_ad AFTER DELETE ON document_chunks BEGIN
  INSERT INTO document_chunks_fts(document_chunks_fts, rowid, normalized) VALUES ('delete', old.id, old.normalized);
END;

CREATE TABLE IF NOT EXISTS conversations (
  key text PRIMARY KEY,
  channel text NOT NULL,
  contact_id text NOT NULL,
  name text,
  kind text,
  human_takeover_until integer NOT NULL DEFAULT 0,
  unread_count integer NOT NULL DEFAULT 0,
  last_message text,
  updated_at integer NOT NULL,
  memory text NOT NULL DEFAULT '{}',
  assignee text,
  tags text NOT NULL DEFAULT '[]',
  resolved integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS conversations_updated_at ON conversations(updated_at);

CREATE TABLE IF NOT EXISTS messages (
  id integer PRIMARY KEY AUTOINCREMENT,
  conversation_key text NOT NULL,
  role text NOT NULL,
  text text NOT NULL,
  sent_at integer NOT NULL,
  tokens integer,
  source text
);
CREATE INDEX IF NOT EXISTS messages_conversation ON messages(conversation_key, id);

CREATE TABLE IF NOT EXISTS customer_memory (
  person text PRIMARY KEY,
  memory text NOT NULL DEFAULT '{}',
  updated_at integer NOT NULL
);

CREATE TABLE IF NOT EXISTS learned_answers (
  id integer PRIMARY KEY AUTOINCREMENT,
  question text NOT NULL,
  answer text NOT NULL DEFAULT '',
  status text NOT NULL,
  conversation_key text,
  created_at integer NOT NULL
);
CREATE INDEX IF NOT EXISTS learned_answers_status ON learned_answers(status, created_at);

CREATE TABLE IF NOT EXISTS erp (
  db text NOT NULL,
  store text NOT NULL,
  id text NOT NULL,
  v text,
  seq integer NOT NULL,
  source text,
  PRIMARY KEY(db, store, id)
);
CREATE INDEX IF NOT EXISTS erp_seq ON erp(seq);

CREATE TABLE IF NOT EXISTS erp_counters (
  k text PRIMARY KEY,
  n integer NOT NULL
);

CREATE TABLE IF NOT EXISTS journal (
  id integer PRIMARY KEY AUTOINCREMENT,
  logged_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  data text NOT NULL
);

-- Số vé bắt đầu từ 1001 (sqlite_sequence giữ số vé cuối đã cấp).
CREATE TABLE IF NOT EXISTS tickets (
  ticket_no integer PRIMARY KEY AUTOINCREMENT,
  conversation_key text NOT NULL,
  question text NOT NULL,
  customer_name text NOT NULL DEFAULT '',
  created_at integer NOT NULL,
  resolved integer NOT NULL DEFAULT 0
);
INSERT INTO sqlite_sequence(name, seq) SELECT 'tickets', 1000 WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'tickets');

CREATE TABLE IF NOT EXISTS reminded (
  kind text NOT NULL,
  item_key text NOT NULL,
  reminded_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(kind, item_key)
);

-- Số liệu phân tích theo nền tảng (TikTok trước). `account` = id tài khoản của app. Ngày dạng 'YYYY-MM-DD'.
CREATE TABLE IF NOT EXISTS an_daily (
  platform text NOT NULL,
  account text NOT NULL,
  day text NOT NULL,
  metric text NOT NULL,
  value integer NOT NULL,
  PRIMARY KEY (platform, account, day, metric)
);

-- Ảnh chụp tổng tích luỹ của từng bài tại ngày `taken_on` (TikTok không cho số theo ngày từng bài).
CREATE TABLE IF NOT EXISTS an_post_snapshot (
  platform text NOT NULL,
  account text NOT NULL,
  post_id text NOT NULL,
  taken_on text NOT NULL,
  title text NOT NULL DEFAULT '',
  url text NOT NULL DEFAULT '',
  posted_on text,
  views integer NOT NULL DEFAULT 0,
  likes integer NOT NULL DEFAULT 0,
  comments integer NOT NULL DEFAULT 0,
  shares integer NOT NULL DEFAULT 0,
  PRIMARY KEY (platform, account, post_id, taken_on)
);
CREATE INDEX IF NOT EXISTS an_post_snapshot_taken ON an_post_snapshot (platform, account, taken_on);

-- Phân bổ khán giả: kind = gender | territory | active_hour.
CREATE TABLE IF NOT EXISTS an_breakdown (
  platform text NOT NULL,
  account text NOT NULL,
  taken_on text NOT NULL,
  kind text NOT NULL,
  key text NOT NULL,
  value real NOT NULL,
  PRIMARY KEY (platform, account, taken_on, kind, key)
);

-- Nhật ký các lần đồng bộ (thành công hoặc lỗi).
CREATE TABLE IF NOT EXISTS an_import (
  id integer PRIMARY KEY AUTOINCREMENT,
  platform text NOT NULL,
  account text NOT NULL,
  file_name text NOT NULL DEFAULT '',
  rows integer NOT NULL DEFAULT 0,
  ok integer NOT NULL,
  error text,
  imported_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS an_import_recent ON an_import (platform, account, imported_at DESC);
