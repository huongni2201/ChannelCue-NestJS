// Hộp thư chung: mọi cuộc chat của Zalo, Zalo OA, Fanpage, Telegram ở một chỗ (PostgreSQL).
//
// "Tiếp quản": nhân viên trả lời tay thì bot im cho cuộc đó trong TAKEOVER_MINUTES phút
// (mặc định 120), tự trả lại cho bot khi hết hạn. Nhân viên trả lời ngay trên điện
// thoại (Zalo, Messenger) cũng được nhận ra và tính là tiếp quản.

export const TAKEOVER_MINUTES = 120;
const RETENTION_DAYS = 90;

const parseTags = (s) => { try { return JSON.parse(s || "[]"); } catch { return []; } };

export class Inbox {
  constructor(db) {
    this.db = db;
  }

  async pruneOld() {
    const cutoff = Date.now() - RETENTION_DAYS * 86400e3;
    await this.db.exec("DELETE FROM tin WHERE luc < $1", [cutoff]);
    // Cuộc đã gắn thẻ giữ lại (không còn tin) để danh sách khách cho remarketing không mất nhóm.
    await this.db.exec("DELETE FROM cuoc WHERE luc < $1 AND the = '[]'", [cutoff]);
  }

  /** vai: khach | bot | nhan_vien | loi (ghi chú cho chủ: tin không gửi tới khách được). Trả khoá cuộc. */
  recordMessage(channel, contactId, { vai, chu: text, ten: name, loai: kind, token, nguon: source }) {
    return this.db.transaction(async () => {
      const key = `${channel}:${contactId}`;
      await this.db.exec("SELECT pg_advisory_xact_lock(hashtextextended($1,1))", [key]);
      const now = Date.now();
      if (vai === "nhan_vien" && String(text).trim().length >= 15) {
        // Nhân viên trả lời tay câu khách vừa hỏi (≤ 30 phút) → cặp hỏi–đáp chờ chủ duyệt cho bot học.
        // Thường bot đã trả lời trước (sai/thiếu) rồi nhân viên mới vào → lấy tin khách gần nhất trong 4 tin cuối.
        const question = (await this.db.all("SELECT vai, chu, luc FROM tin WHERE khoa = $1 ORDER BY id DESC LIMIT 4", [key])).find((x) => x.vai === "khach");
        if (question && now - question.luc < 30 * 60e3) await this.saveLesson(question.chu.replace(/^[^:\n]{1,40}: /, ""), text, "cho", key);
      }
      await this.db.exec(`INSERT INTO cuoc (khoa, kenh, ma, ten, loai, chua_doc, tin_cuoi, luc)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT(khoa) DO UPDATE SET ten = coalesce(excluded.ten, cuoc.ten), loai = coalesce(excluded.loai, cuoc.loai),
          chua_doc = CASE WHEN $9 = 'khach' THEN cuoc.chua_doc + 1 ELSE cuoc.chua_doc END,
          xong = CASE WHEN $10 = 'khach' THEN 0 ELSE cuoc.xong END,
          tin_cuoi = excluded.tin_cuoi, luc = excluded.luc`, [key, channel, String(contactId), name ?? null, kind ?? null, vai === "khach" ? 1 : 0, String(text).slice(0, 120), now, vai, vai]);
      // Tự gắn thẻ: tin khách chứa từ khoá của thẻ nào thì thêm thẻ đó (không bao giờ tự gỡ).
      if (vai === "khach" && channel !== "thu" && this.autoTags) {
        const extra = this.autoTags(String(text));
        if (extra.length) {
          const cu = parseTags((await this.getConversation(key))?.the);
          if (extra.some((id) => !cu.includes(id))) await this.setTags(key, [...new Set([...cu, ...extra])]);
        }
      }
      // Chia tự động: khách nhắn vào cuộc chưa ai phụ trách → giao cho nhân viên đang ít cuộc nhất.
      if (vai === "khach" && channel !== "thu" && this.pickAssignee && !(await this.getConversation(key))?.giao) {
        const id = this.pickAssignee(await this.loadStaff());
        if (id) await this.assign(key, id);
      }
      await this.db.exec("INSERT INTO tin (khoa, vai, chu, luc, token, nguon) VALUES ($1, $2, $3, $4, $5, $6)", [key, vai, String(text), now, token ?? null, source ?? null]);
      await this.afterRecord?.(channel, contactId, { vai, chu: String(text), ten: name ?? (await this.getConversation(key))?.ten });
      return key;
    });
  }

  /** n tin gần nhất (cũ → mới) để làm ngữ cảnh cho AI. */
  async recentMessages(key, n) {
    return (await this.db.all("SELECT vai, chu FROM tin WHERE khoa = $1 AND vai NOT IN ('loi', 'ghi_chu') ORDER BY id DESC LIMIT $2", [key, n])).reverse();
  }

  async getConversation(key) { return await this.db.get("SELECT * FROM cuoc WHERE khoa = $1", [key]); }

  // `nv` = id nhân viên đang xem: chỉ thấy cuộc của mình và cuộc chưa giao ai. Chủ truyền null.
  async listConversations(query = "", limit = 100, staffId = null) {
    const q = `%${query}%`;
    return (await this.db.all(`SELECT khoa, kenh, ma, ten, loai, chua_doc, tin_cuoi, luc, tiep_quan_den, giao, the, xong,
          (SELECT vai FROM tin WHERE tin.khoa = cuoc.khoa AND vai NOT IN ('loi', 'ghi_chu') ORDER BY id DESC LIMIT 1) AS vai_cuoi
        FROM cuoc WHERE kenh != 'thu' AND ($1 = '' OR ten ILIKE $2 OR tin_cuoi ILIKE $3 OR ma ILIKE $4)
          AND ($5::text IS NULL OR giao IS NULL OR giao = $6) ORDER BY luc DESC LIMIT $7`, [query, q, q, q, staffId, staffId, limit]))
      .map((c) => ({ ...c, the: parseTags(c.the), tiepQuan: c.tiep_quan_den > Date.now() }));
  }

  async listMessages(key, limit = 200) {
    await this.db.exec("UPDATE cuoc SET chua_doc = 0 WHERE khoa = $1", [key]);
    return (await this.db.all("SELECT id, vai, chu, luc, token, nguon FROM tin WHERE khoa = $1 ORDER BY id DESC LIMIT $2", [key, limit])).reverse();
  }

  async isTakenOver(key) {
    const c = await this.db.get("SELECT tiep_quan_den FROM cuoc WHERE khoa = $1", [key]);
    return !!c && c.tiep_quan_den > Date.now();
  }

  async takeOver(key, minutes = TAKEOVER_MINUTES) {
    await this.db.exec("UPDATE cuoc SET tiep_quan_den = $1 WHERE khoa = $2", [Date.now() + minutes * 60e3, key]);
  }

  // `nguoi` = "kênh:mã người". Chat 1-1 thì trùng khoá cuộc. Bản cũ lưu ở cuoc.ghi_nho → đọc dự phòng.
  async readMemory(person) {
    try {
      const r = await this.db.get("SELECT ghi_nho FROM nho_khach WHERE nguoi = $1", [person])
        ?? await this.db.get("SELECT ghi_nho FROM cuoc WHERE khoa = $1", [person]);
      return JSON.parse(r?.ghi_nho || "{}");
    } catch { return {}; }
  }
  saveMemory(person, extra) {
    return this.db.transaction(async () => {
      await this.db.exec("SELECT pg_advisory_xact_lock(hashtextextended($1,2))", [person]);
      const moi = { ...await this.readMemory(person) };
      for (const [k, v] of Object.entries(extra || {})) {
        const s = String(v ?? "").trim().slice(0, 300);
        if (s) moi[String(k).slice(0, 40)] = s; else delete moi[k];
      }
      await this.db.exec(`INSERT INTO nho_khach (nguoi, ghi_nho, luc) VALUES ($1, $2, $3)
        ON CONFLICT(nguoi) DO UPDATE SET ghi_nho = excluded.ghi_nho, luc = excluded.luc`, [person, JSON.stringify(moi), Date.now()]);
      return moi;
    });
  }

  // ---- Bot tự học: trang = 'cho' (chờ chủ duyệt) | 'duyet' (đưa vào tài liệu) | 'thieu' (tài liệu chưa có)
  async saveLesson(question, answer, status, key) {
    question = String(question || "").trim().slice(0, 600); answer = String(answer || "").trim().slice(0, 2000);
    if (question.length < 4) return;
    await this.db.transaction(async () => {
      await this.db.exec("SELECT pg_advisory_xact_lock(hashtextextended($1,4))", [JSON.stringify([question,status])]);
      const cu = await this.db.get("SELECT id FROM hoc WHERE hoi = $1 AND trang = $2", [question, status]);
      if (cu) await this.db.exec("UPDATE hoc SET tra = $1, luc = $2, khoa = $3 WHERE id = $4", [answer, Date.now(), key ?? null, cu.id]);
      else await this.db.exec("INSERT INTO hoc (hoi, tra, trang, khoa, luc) VALUES ($1, $2, $3, $4, $5)", [question, answer, status, key ?? null, Date.now()]);
    });
  }
  async listLessons(status) { return await this.db.all("SELECT id, hoi, tra, trang, khoa, luc FROM hoc WHERE trang = $1 ORDER BY luc DESC LIMIT 300", [status]); }
  async editLesson(id, { hoi: question, tra: answer, trang: status }) {
    if (status === "xoa") return await this.db.exec("DELETE FROM hoc WHERE id = $1", [id]);
    await this.db.exec("UPDATE hoc SET hoi = coalesce($1, hoi), tra = coalesce($2, tra), trang = coalesce($3, trang), luc = $4 WHERE id = $5", [question ?? null, answer ?? null, status ?? null, Date.now(), id]);
  }

  // Ghi chú nội bộ: chỉ người trong shop thấy, không gửi khách, không vào ngữ cảnh AI, không đổi tin cuối.
  async addNote(key, text, source) {
    await this.db.exec("INSERT INTO tin (khoa, vai, chu, luc, nguon) VALUES ($1, 'ghi_chu', $2, $3, $4)", [key, String(text).slice(0, 2000), Date.now(), source ?? null]);
  }
  async setTags(key, the) { await this.db.exec("UPDATE cuoc SET the = $1 WHERE khoa = $2", [JSON.stringify(the), key]); }
  // Danh sách khách (trang Khách hàng, xuất CSV): mỗi người một dòng — người có ghi nhớ (kể cả thành viên
  // nhóm Zalo) + cuộc 1-1 chưa có ghi nhớ. Không tính cuộc nhóm, không tính khung Thử bot.
  async customers() {
    return (await this.db.all(`
      SELECT n.nguoi AS khoa, n.ghi_nho, greatest(n.luc, coalesce(c.luc, 0)) AS luc, c.ten, c.the, c.giao, c.loai FROM nho_khach n LEFT JOIN cuoc c ON c.khoa = n.nguoi
        WHERE n.nguoi NOT LIKE 'thu:%'
      UNION ALL
      SELECT c.khoa, '{}', c.luc, c.ten, c.the, c.giao, c.loai FROM cuoc c
        WHERE c.kenh != 'thu' AND coalesce(c.loai, '') != 'nhom' AND c.khoa NOT IN (SELECT nguoi FROM nho_khach)
      ORDER BY luc DESC`)).map((r) => {
      let memory = {}; try { memory = JSON.parse(r.ghi_nho || "{}"); } catch {}
      const i = r.khoa.indexOf(":");
      return { khoa: r.khoa, kenh: r.khoa.slice(0, i), ma: r.khoa.slice(i + 1), ten: memory["Tên"] || r.ten || "", nho: memory,
        the: parseTags(r.the), giao: r.giao, luc: r.luc, coChat: r.loai != null };
    });
  }
  async setDone(key, xong) { await this.db.exec("UPDATE cuoc SET xong = $1 WHERE khoa = $2", [xong ? 1 : 0, key]); }
  async removeTag(id) {
    for (const c of await this.db.all("SELECT khoa, the FROM cuoc WHERE the LIKE $1", [`%"${id}"%`]))
      await this.setTags(c.khoa, parseTags(c.the).filter((x) => x !== id));
  }

  // Thống kê `ngay` ngày qua: theo người gửi tay (nguon) — số tin, số cuộc, thời gian trả lời trung bình
  // (từ tin khách đầu tiên chưa ai trả lời tới tin nhân viên kế tiếp); theo thẻ — số cuộc.
  async getStats(day = 7) {
    const cutoff = Date.now() - day * 86400e3, person = {}, pending = {};
    for (const t of await this.db.all("SELECT khoa, vai, luc, nguon FROM tin WHERE luc > $1 AND vai IN ('khach', 'nhan_vien') AND khoa NOT LIKE 'thu:%' ORDER BY id", [cutoff])) {
      if (t.vai === "khach") { pending[t.khoa] ??= t.luc; continue; }
      const n = (person[t.nguon || "Chủ shop"] ??= { tin: 0, cuoc: new Set(), tong: 0, lan: 0 });
      n.tin++; n.cuoc.add(t.khoa);
      if (pending[t.khoa]) { n.tong += t.luc - pending[t.khoa]; n.lan++; delete pending[t.khoa]; }
    }
    const the = {};
    for (const c of await this.db.all("SELECT the FROM cuoc WHERE luc > $1 AND kenh != 'thu'", [cutoff])) for (const id of parseTags(c.the)) the[id] = (the[id] || 0) + 1;
    const byStaff = Object.fromEntries((await this.db.all("SELECT giao, count(*) AS n, sum(xong) AS xong FROM cuoc WHERE luc > $1 AND giao IS NOT NULL GROUP BY giao", [cutoff])).map((r) => [r.giao, { cuoc: r.n, xong: r.xong }]));
    return {
      nguoi: Object.entries(person).map(([name, n]) => ({ ten: name, tin: n.tin, cuoc: n.cuoc.size, traLoiTb: n.lan ? Math.round(n.tong / n.lan / 1000) : null })),
      the, theoNv: byStaff, chuaTraLoi: Object.keys(pending).length,
    };
  }

  async assign(key, staffId) { await this.db.exec("UPDATE cuoc SET giao = $1 WHERE khoa = $2", [staffId || null, key]); }

  // Số cuộc mỗi nhân viên phụ trách có tin trong 24 giờ qua — để chia đều.
  async loadStaff() {
    return Object.fromEntries((await this.db.all("SELECT giao, count(*) AS n FROM cuoc WHERE giao IS NOT NULL AND luc > $1 GROUP BY giao", [Date.now() - 86400e3])).map((r) => [r.giao, r.n]));
  }

  async returnToBot(key) { await this.db.exec("UPDATE cuoc SET tiep_quan_den = 0 WHERE khoa = $1", [key]); }

  async totalUnread(staffId = null) {
    return (await this.db.get("SELECT coalesce(sum(chua_doc), 0) AS n FROM cuoc WHERE kenh != 'thu' AND ($1::text IS NULL OR giao IS NULL OR giao = $2)", [staffId, staffId])).n;
  }
}
