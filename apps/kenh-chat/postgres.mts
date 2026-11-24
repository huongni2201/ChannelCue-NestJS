// PostgreSQL: schema do migrations/*.sql ở thư mục gốc tạo; Kênh Chat chỉ mở kết nối.
import { AsyncLocalStorage } from "node:async_hooks";
import pg from "pg";

export function insertChunks(db, chunks) {
  return db.exec(`INSERT INTO document_chunks(document_name, content, search_vector)
    SELECT document_name,content,to_tsvector('simple',normalized) FROM json_to_recordset($1) AS r(document_name text,content text,normalized text)`,
    [JSON.stringify(chunks)]);
}

export async function openDatabase() {
  if (!process.env.DATABASE_URL) throw new Error("Thiếu DATABASE_URL cho PostgreSQL của Kênh Chat.");
  const types = new pg.TypeOverrides();
  types.setTypeParser(20, value => {
    const n = Number(value);
    if (!Number.isSafeInteger(n)) throw new Error("Giá trị bigint vượt phạm vi số nguyên của ứng dụng.");
    return n;
  });
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, types, max: 8, connectionTimeoutMillis: 10000 });
  pool.on("error", e => console.error("Kênh Chat PostgreSQL:", e.message));
  const scope = new AsyncLocalStorage();
  const current = () => scope.getStore()?.active ? scope.getStore().client : pool;
  const db = {
    exec: (sql, params = []) => current().query(sql, params),
    all: async (sql, params = []) => (await current().query(sql, params)).rows,
    get: async (sql, params = []) => (await current().query(sql, params)).rows[0],
    close: () => pool.end(),
    async transaction(fn) {
      if (current() !== pool) return fn();
      const client = await pool.connect();
      const context = { client, active: true };
      try {
        await client.query("BEGIN");
        const value = await scope.run(context, fn);
        const result = await client.query("COMMIT");
        if (result.command !== "COMMIT") throw new Error("PostgreSQL đã hủy giao dịch Kênh Chat.");
        return value;
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally { context.active = false; client.release(); }
    }
  };
  try {
    if (!(await db.get("SELECT to_regclass('conversations') AS r")).r) {
      throw new Error("Chưa chạy migration. Khởi động bằng npm start ở thư mục gốc ChannelCue.");
    }
    return db;
  } catch (e) { await db.close(); throw e; }
}
