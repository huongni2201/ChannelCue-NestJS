CREATE TABLE video_projects (
  id text PRIMARY KEY,
  topic text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  selected_asset_id text NOT NULL DEFAULT '',
  select_reason text NOT NULL DEFAULT '',
  draft_version integer NOT NULL DEFAULT 0,
  updated_at text NOT NULL
);

CREATE TABLE video_assets (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES video_projects(id),
  file_name text NOT NULL,
  name text NOT NULL,
  kind text NOT NULL,
  size integer NOT NULL,
  warnings text NOT NULL DEFAULT '[]',
  origin text NOT NULL,
  parent_id text NOT NULL DEFAULT '',
  job_id text NOT NULL DEFAULT '',
  created_at text NOT NULL,
  UNIQUE (project_id, file_name)
);
-- Mỗi việc chỉ có một bản kết quả: tải lại không sinh bản thứ hai.
CREATE UNIQUE INDEX video_assets_job ON video_assets(job_id) WHERE job_id <> '';

CREATE TABLE video_jobs (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES video_projects(id),
  request_key text NOT NULL,
  fingerprint text NOT NULL,
  provider text NOT NULL,
  account_id text NOT NULL,
  request text NOT NULL,
  status text NOT NULL,
  error_code text NOT NULL DEFAULT '',
  error text NOT NULL DEFAULT '',
  result_asset_id text NOT NULL DEFAULT '',
  tries integer NOT NULL DEFAULT 0,
  owner text NOT NULL DEFAULT '',
  run_after integer NOT NULL DEFAULT 0,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  UNIQUE (project_id, request_key)
);
CREATE INDEX video_jobs_status ON video_jobs(status);

CREATE TABLE video_job_attempts (
  job_id text NOT NULL REFERENCES video_jobs(id),
  number integer NOT NULL,
  started_at text NOT NULL,
  send_started_at text NOT NULL DEFAULT '',
  sent_at text NOT NULL DEFAULT '',
  error text NOT NULL DEFAULT '',
  PRIMARY KEY (job_id, number)
);
