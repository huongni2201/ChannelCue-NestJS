CREATE TABLE IF NOT EXISTS crm_customer (
  customer_key TEXT PRIMARY KEY,
  stage TEXT NOT NULL CHECK(stage IN ('new','qualified','proposal','won','lost')),
  note TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_usage_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  source TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL CHECK(unit IN ('tokens','api_calls','browser_tasks')),
  quantity INTEGER NOT NULL CHECK(quantity >= 0)
);
CREATE INDEX IF NOT EXISTS ai_usage_events_at ON ai_usage_events(at);
