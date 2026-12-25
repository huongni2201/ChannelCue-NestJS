-- AI Prompt Inspector: trace của các lần gọi AI (đã làm sạch), phiên bản prompt, kiểm thử, cài đặt.
-- Không tạo trace cho tin cũ. Xoá trace không đụng tới messages.
CREATE TABLE ai_traces (
  id TEXT PRIMARY KEY,
  correlation_id TEXT NOT NULL,
  bot_id TEXT NOT NULL,
  source TEXT NOT NULL,
  execution_type TEXT NOT NULL,
  outcome TEXT NOT NULL DEFAULT 'none',
  status TEXT NOT NULL CHECK(status IN ('running','completed','failed','interrupted')),
  channel TEXT,
  conversation_id TEXT,
  incoming_message_id INTEGER,
  outgoing_message_id INTEGER,
  started_at INTEGER NOT NULL,
  completed_at INTEGER,
  duration_ms INTEGER,
  provider TEXT,
  model TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  cached_tokens INTEGER,
  total_tokens INTEGER,
  usage_source TEXT NOT NULL DEFAULT 'unknown',
  estimated_cost REAL,
  call_count INTEGER NOT NULL DEFAULT 0,
  retry_count INTEGER NOT NULL DEFAULT 0,
  tool_count INTEGER NOT NULL DEFAULT 0,
  warning_count INTEGER NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0,
  prompt_version_id TEXT,
  capture_level TEXT NOT NULL,
  error_summary TEXT,
  expires_at INTEGER NOT NULL,
  redacted INTEGER NOT NULL DEFAULT 0,
  truncated INTEGER NOT NULL DEFAULT 0,
  bytes INTEGER NOT NULL DEFAULT 0,
  post_processed TEXT,
  final_message TEXT,
  timeline TEXT,
  retrieval TEXT,
  external TEXT,
  memory TEXT,
  tools TEXT,
  notes TEXT
);
CREATE INDEX ai_traces_outgoing ON ai_traces(outgoing_message_id);
CREATE INDEX ai_traces_incoming ON ai_traces(incoming_message_id);
CREATE INDEX ai_traces_conversation ON ai_traces(conversation_id, started_at);
CREATE INDEX ai_traces_bot ON ai_traces(bot_id, started_at);
CREATE INDEX ai_traces_started ON ai_traces(started_at);
CREATE INDEX ai_traces_expires ON ai_traces(expires_at);

CREATE TABLE ai_model_calls (
  id TEXT PRIMARY KEY,
  trace_id TEXT NOT NULL REFERENCES ai_traces(id) ON DELETE CASCADE,
  parent_call_id TEXT,
  sequence INTEGER NOT NULL,
  attempt_number INTEGER NOT NULL,
  purpose TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  started_at INTEGER NOT NULL,
  completed_at INTEGER,
  duration_ms INTEGER,
  input_tokens INTEGER,
  output_tokens INTEGER,
  cached_tokens INTEGER,
  total_tokens INTEGER,
  usage_source TEXT NOT NULL,
  capture_boundary TEXT NOT NULL,
  estimated_cost REAL,
  parameters TEXT,
  request TEXT,
  response TEXT
);
CREATE INDEX ai_model_calls_trace ON ai_model_calls(trace_id, sequence);
CREATE INDEX ai_model_calls_model ON ai_model_calls(provider, model);

CREATE TABLE ai_prompt_segments (
  id TEXT PRIMARY KEY,
  trace_id TEXT NOT NULL REFERENCES ai_traces(id) ON DELETE CASCADE,
  call_id TEXT REFERENCES ai_model_calls(id) ON DELETE CASCADE,
  sequence INTEGER NOT NULL,
  role TEXT,
  category TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_reference TEXT,
  prompt_version_id TEXT,
  content TEXT,
  token_count INTEGER,
  token_count_source TEXT NOT NULL,
  included INTEGER NOT NULL,
  exclusion_reason TEXT,
  truncated INTEGER NOT NULL,
  original_length INTEGER NOT NULL,
  final_length INTEGER NOT NULL,
  metadata TEXT
);
CREATE INDEX ai_prompt_segments_trace ON ai_prompt_segments(trace_id);
CREATE INDEX ai_prompt_segments_call ON ai_prompt_segments(call_id, sequence);

CREATE TABLE ai_diagnostics (
  id TEXT PRIMARY KEY,
  trace_id TEXT NOT NULL REFERENCES ai_traces(id) ON DELETE CASCADE,
  rule_id TEXT NOT NULL,
  severity TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  evidence TEXT NOT NULL,
  related_segment_ids TEXT,
  call_id TEXT,
  suggestion TEXT NOT NULL,
  confidence TEXT NOT NULL,
  target TEXT
);
CREATE INDEX ai_diagnostics_trace ON ai_diagnostics(trace_id);

CREATE TABLE ai_prompt_versions (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  version INTEGER NOT NULL,
  content TEXT NOT NULL,
  change_summary TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK(status IN ('draft','published')),
  parent_version_id TEXT,
  created_at INTEGER NOT NULL,
  created_by TEXT NOT NULL DEFAULT '',
  published_at INTEGER,
  fingerprint TEXT NOT NULL,
  UNIQUE(scope, version)
);

CREATE TABLE ai_test_cases (
  id TEXT PRIMARY KEY,
  definition TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE ai_test_runs (
  id TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  scope TEXT NOT NULL,
  result TEXT NOT NULL
);
CREATE INDEX ai_test_runs_at ON ai_test_runs(at);

CREATE TABLE ai_inspector_settings (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  data TEXT NOT NULL
);

-- Xoá cuộc trò chuyện (tay hoặc dọn theo hạn) thì xoá luôn trace của cuộc đó.
CREATE TRIGGER ai_traces_conversation_delete AFTER DELETE ON conversations BEGIN
  DELETE FROM ai_traces WHERE conversation_id = OLD.key;
END;
