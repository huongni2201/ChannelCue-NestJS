-- Hội đồng AI cá nhân: phiên, phiên bản (chỉ thêm, không sửa) và từng lượt trao đổi.
CREATE TABLE review_sessions (
  id TEXT PRIMARY KEY,
  source_kind TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('open','done','cancelled')),
  revision INTEGER NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
-- Mỗi nguồn chỉ một phiên chưa hủy.
CREATE UNIQUE INDEX review_sessions_source ON review_sessions(source_kind, source_ref) WHERE status <> 'cancelled';

CREATE TABLE review_versions (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES review_sessions(id),
  step TEXT NOT NULL,
  n INTEGER NOT NULL,
  author TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(session_id, step, n)
);

CREATE TABLE review_turns (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES review_sessions(id),
  step TEXT NOT NULL,
  round INTEGER NOT NULL,
  kind TEXT NOT NULL,
  author TEXT NOT NULL,
  role TEXT,
  version_id TEXT,
  revision INTEGER NOT NULL,
  status TEXT NOT NULL,
  counted INTEGER NOT NULL,
  prompt TEXT NOT NULL,
  reply TEXT NOT NULL DEFAULT '',
  findings TEXT NOT NULL DEFAULT '[]',
  responses TEXT NOT NULL DEFAULT '[]',
  error TEXT NOT NULL DEFAULT '',
  tokens INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX review_turns_session ON review_turns(session_id);
