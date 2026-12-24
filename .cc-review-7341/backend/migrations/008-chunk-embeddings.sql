-- Vector của đoạn tài liệu (Float32 little-endian, đã chuẩn hoá L2). Mỗi model một bộ, không trộn.
CREATE TABLE IF NOT EXISTS chunk_embeddings (
  chunk_id INTEGER NOT NULL REFERENCES document_chunks(id) ON DELETE CASCADE,
  model_key TEXT NOT NULL,
  dimensions INTEGER NOT NULL,
  vector BLOB NOT NULL CHECK(length(vector) = dimensions * 4),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (chunk_id, model_key)
);
-- generation = thế hệ kho; active_model = model gần nhất đã phủ hết kho.
CREATE TABLE IF NOT EXISTS rag_state (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  generation INTEGER NOT NULL DEFAULT 0,
  active_model TEXT NOT NULL DEFAULT ''
);
INSERT OR IGNORE INTO rag_state(id) VALUES (1);
-- Trigger chạy cùng giao dịch với mọi lần lưu, xoá, lập lại chỉ mục.
CREATE TRIGGER IF NOT EXISTS document_chunks_generation_ai AFTER INSERT ON document_chunks BEGIN
  UPDATE rag_state SET generation = generation + 1;
END;
CREATE TRIGGER IF NOT EXISTS document_chunks_generation_ad AFTER DELETE ON document_chunks BEGIN
  UPDATE rag_state SET generation = generation + 1;
END;
