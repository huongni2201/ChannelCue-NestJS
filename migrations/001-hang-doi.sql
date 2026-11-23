CREATE TABLE IF NOT EXISTS cc_tasks (
  id text PRIMARY KEY,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  kind text NOT NULL,
  what text NOT NULL,
  created_by text NOT NULL DEFAULT 'human',
  priority int NOT NULL DEFAULT 1,
  account_id text,
  platform text,
  payload jsonb NOT NULL DEFAULT '{}',
  not_before timestamptz NOT NULL DEFAULT now(),
  ref_of text,
  dedupe_key text,
  status text NOT NULL DEFAULT 'queued',
  attempts int NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 3,
  queued_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  locked_by text,
  locked_until timestamptz,
  result jsonb,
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
  since timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz NOT NULL
);
