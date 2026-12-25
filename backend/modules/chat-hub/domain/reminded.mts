// Việc đã làm một lần, nhớ cả sau khi khởi động lại. kind: "chu" | "nv" (nhắc hạn), "web" (mã tin khung chat đã nhận).
const KEEP_COUNT = 2000;

export function openReminded(db: import("./erp-repository.mjs").Database) {
  return {
    async all(kind: string) {
      return (await db.all("SELECT item_key FROM reminded WHERE kind = $1", [kind])).map((r) => r.item_key);
    },
    /** false = đã có từ trước. */
    async add(kind: string, key: string) {
      const added = await db.get("INSERT INTO reminded(kind, item_key) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING 1", [kind, key]);
      await db.exec(
        `DELETE FROM reminded WHERE kind = $1 AND item_key NOT IN
           (SELECT item_key FROM reminded WHERE kind = $1 ORDER BY reminded_at DESC, item_key DESC LIMIT $2)`, [kind, KEEP_COUNT]);
      return !!added;
    },
  };
}
