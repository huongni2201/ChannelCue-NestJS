// SQLite: schema do migrations/*.sql ở thư mục gốc tạo; Kênh Chat dùng chung kết nối với phần còn lại của ChannelCue.
import { query, tx } from "../../infrastructure/db.js";

export function insertChunks(db, chunks) {
  return db.exec(`INSERT INTO document_chunks(document_name, content, normalized)
    SELECT value->>'document_name', value->>'content', value->>'normalized' FROM json_each($1) WHERE true`,
    [JSON.stringify(chunks)]);
}

export async function openDatabase() {
  const db = {
    exec: (sql, params = []) => query(sql, params),
    all: async (sql, params = []) => (await query(sql, params)).rows,
    get: async (sql, params = []) => (await query(sql, params)).rows[0],
    close: async () => {},   // kết nối do infrastructure/db.ts giữ và đóng lúc tắt máy chủ
    transaction: (fn) => tx(() => fn()),
  };
  if (!(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'conversations'"))) {
    throw new Error("Chưa chạy migration. Khởi động bằng npm start ở thư mục gốc ChannelCue.");
  }
  return db;
}
