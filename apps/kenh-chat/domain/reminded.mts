// Việc đã nhắc hạn (để mỗi việc chỉ nhắc một lần, kể cả sau khi khởi động lại). loai: "chu" | "nv".
const KEEP = 2000;

export function openReminded(db) {
  return {
    async all(kind) {
      return (await db.all("SELECT khoa FROM da_nhac WHERE loai = $1", [kind])).map((r) => r.khoa);
    },
    async add(kind, key) {
      await db.exec("INSERT INTO da_nhac(loai, khoa) VALUES ($1, $2) ON CONFLICT DO NOTHING", [kind, key]);
      await db.exec(
        `DELETE FROM da_nhac WHERE loai = $1 AND khoa NOT IN
           (SELECT khoa FROM da_nhac WHERE loai = $1 ORDER BY luc DESC, khoa DESC LIMIT $2)`, [kind, KEEP]);
    },
  };
}
