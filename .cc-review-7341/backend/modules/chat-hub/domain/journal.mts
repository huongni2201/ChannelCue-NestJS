// Nhật ký lỗi/sự kiện của bot, lưu trong bảng journal và chỉ giữ 2000 dòng mới nhất.
const KEEP_LINES = 2000;

export function openJournal(db: import("./erp-repository.mjs").Database) {
  return {
    async write(o: Record<string, any>) {
      const entry = { luc: new Date().toISOString(), ...o, vao: String(o.vao || "").slice(0, 300), ra: o.ra ? String(o.ra).slice(0, 300) : undefined };
      await db.exec("INSERT INTO journal(data) VALUES ($1)", [JSON.stringify(entry)]);
      await db.exec("DELETE FROM journal WHERE id <= (SELECT id FROM journal ORDER BY id DESC LIMIT 1 OFFSET $1)", [KEEP_LINES]);
    },
    /** `limit` dòng mới nhất, mới nhất trước. */
    async recent(limit = 100) {
      return (await db.all("SELECT data FROM journal ORDER BY id DESC LIMIT $1", [limit])).map((r) => JSON.parse(r.data));
    },
  };
}
