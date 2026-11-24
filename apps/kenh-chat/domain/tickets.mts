// Vé: câu khách hỏi mà bot chưa trả lời được, gửi cho chủ kèm số #NNNN. Lưu trong bảng ve.
const MERGE_WINDOW_MS = 600e3;          // vé đang mở của cùng cuộc trong 10 phút thì gộp câu hỏi vào
const KEEP_MS = 3 * 86400e3;    // vé quá 3 ngày thì bỏ
const MAX_TICKETS = 200;            // giữ tối đa 200 vé mới nhất

export function openTickets(db) {
  return {
    async create(key, question, name) {
      const now = Date.now();
      await db.exec("DELETE FROM ve WHERE luc < $1", [now - KEEP_MS]);
      const mo = await db.get("SELECT so FROM ve WHERE khoa = $1 AND NOT xong AND luc > $2 ORDER BY so DESC LIMIT 1", [key, now - MERGE_WINDOW_MS]);
      if (mo) {
        await db.exec("UPDATE ve SET hoi = hoi || E'\n' || $2 WHERE so = $1", [mo.so, question]);
        return { so: String(mo.so) };
      }
      const v = await db.get("INSERT INTO ve(so, khoa, hoi, ten, luc) VALUES (nextval('ve_so_seq'), $1, $2, $3, $4) RETURNING so", [key, question, name || "", now]);
      await db.exec("DELETE FROM ve WHERE so <= (SELECT so FROM ve ORDER BY so DESC OFFSET $1 LIMIT 1)", [MAX_TICKETS]);
      return { so: String(v.so) };
    },
    async get(count) {
      if (!/^\d+$/.test(String(count))) return null;
      const v = await db.get("SELECT so, khoa, hoi, ten, luc, xong FROM ve WHERE so = $1", [count]);
      return v ? { ...v, so: String(v.so) } : null;
    },
    async close(count) {
      await db.exec("UPDATE ve SET xong = true WHERE so = $1", [count]);
    },
  };
}
