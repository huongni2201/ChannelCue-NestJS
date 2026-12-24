// SQLite: schema do migrations/*.sql ở thư mục gốc tạo; Kênh Chat dùng chung kết nối với phần còn lại của ChannelCue.
import { query, tx } from "../../infrastructure/db.js";

export function insertChunks(db: import("./domain/erp-repository.mjs").Database, chunks: {document_name: string; content: string; normalized: string}[]) {
  return db.exec(`INSERT INTO document_chunks(document_name, content, normalized)
    SELECT value->>'document_name', value->>'content', value->>'normalized' FROM json_each($1) WHERE true`,
    [JSON.stringify(chunks)]);
}

export async function openDatabase() {
  const db = {
    exec: (sql: string, params: unknown[] = []) => query(sql, params),
    all: async (sql: string, params: unknown[] = []) => (await query(sql, params)).rows,
    get: async (sql: string, params: unknown[] = []) => (await query(sql, params)).rows[0],
    close: async () => {},   // kết nối do infrastructure/db.ts giữ và đóng lúc tắt máy chủ
    transaction: <T,>(fn: () => Promise<T>) => tx(() => fn()),
  };
  if (!(await db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'conversations'"))) {
    throw new Error("Chưa chạy migration. Khởi động bằng npm start ở thư mục gốc ChannelCue.");
  }
  return db;
}
