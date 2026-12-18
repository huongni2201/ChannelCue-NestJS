-- Theo dõi tin nhắc khách im lặng theo thẻ (mỗi cuộc nhận mỗi luật tối đa một lần, tối đa 3 lần thử khi lỗi).
CREATE TABLE IF NOT EXISTS drip_sent (
  conversation_key text NOT NULL,
  rule_id text NOT NULL,
  sent_at integer,
  attempts integer NOT NULL DEFAULT 0,
  error text,
  PRIMARY KEY (conversation_key, rule_id)
);
