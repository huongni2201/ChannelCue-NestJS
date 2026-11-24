// Nhật ký lỗi/sự kiện của bot, lưu trong bảng nhat_ky và chỉ giữ 2000 dòng mới nhất.
const KEEP = 2000;

export function openJournal(db) {
  return {
    async write(o) {
      const dong = { luc: new Date().toISOString(), ...o, vao: String(o.vao || "").slice(0, 300), ra: o.ra ? String(o.ra).slice(0, 300) : undefined };
      await db.exec("INSERT INTO nhat_ky(du_lieu) VALUES ($1)", [JSON.stringify(dong)]);
      await db.exec("DELETE FROM nhat_ky WHERE id <= (SELECT id FROM nhat_ky ORDER BY id DESC OFFSET $1 LIMIT 1)", [KEEP]);
    },
    /** n dòng mới nhất, mới nhất trước. */
    async recent(n = 100) {
      return (await db.all("SELECT du_lieu FROM nhat_ky ORDER BY id DESC LIMIT $1", [n])).map((r) => r.du_lieu);
    },
  };
}
