// Dữ liệu công ty dùng chung (Kho, Đơn hàng, CRM, Nhân sự, Vận hành) — cùng file SQLite với hộp thư.
//
// Bảng quản lý (dashboard) vẫn giữ IndexedDB làm bản trên máy, rồi đồng bộ hai chiều qua
// /api/erp/*: mỗi bản ghi một dòng `erp`, `seq` tăng dần để máy nào cũng chỉ kéo phần đổi.
// Nhờ đó bot đọc được giá/tồn thật, Tài liệu nội bộ, và tin khách tự đổ về Hộp chat + CRM.
import { POST_FOLDER } from "./post-calendar.mjs";

const VALID_DBS = new Set(["revidapi-erp", "revidapi-crm", "revidapi-nhansu", "revidapi-vanhanh"]);

type Row = Record<string, any>;
export type Change = { db: string; kho: string; id: string; v: Row | null };
export type Database = {
  get(sql: string, params?: unknown[]): Promise<Row | undefined>;
  all(sql: string, params?: unknown[]): Promise<Row[]>;
  exec(sql: string, params: unknown[]): Promise<unknown>;
  transaction<T>(fn: () => Promise<T>): Promise<T>;
};

export class ErpRepository {
  constructor(readonly db: Database, private readonly onDocument: (change: Change) => Promise<void>) {}

  async duePosts(now: number) {
    return this.db.all("SELECT id FROM erp_calendar WHERE due <= $1 ORDER BY due, id", [now]);
  }

  async planningDocuments() {
    const rows = await this.db.all(`SELECT e.v FROM erp_calendar c CROSS JOIN erp e
      WHERE e.db='revidapi-vanhanh' AND e.kho='taiLieu' AND e.id=c.id
      UNION ALL SELECT v FROM (SELECT v FROM erp WHERE db='revidapi-vanhanh' AND kho='taiLieu'
        AND json_extract(v, '$.thuMuc')='Thị trường' ORDER BY json_extract(v, '$.sua') DESC LIMIT 1)`);
    return rows.map(row => JSON.parse(row.v));
  }

  // BEGIN IMMEDIATE bảo vệ cả lúc đọc bản mới nhất lẫn khi ghi kết quả.
  async updatePost(id: string, merge: (body: Row) => Row) {
    return this.db.transaction(async () => {
      const db = "revidapi-vanhanh", kho = "taiLieu";
      const latest = await this.readOne(db, kho, id);
      if (latest?.thuMuc !== POST_FOLDER) return false;
      const body = merge(JSON.parse(latest.noiDung));
      const v = { ...latest, noiDung: JSON.stringify(body), sua: Date.now() };
      await this.writeMany([{ db, kho, id, v }], "dang-bai");
      return true;
    });
  }

  // ---------- Trạng thái đồng bộ Google Sheet ----------
  async sheetSyncStates() {
    return new Map((await this.db.all("SELECT key, last_ok_at, last_error, report FROM sheet_sync")).map((r) => [String(r.key), r]));
  }
  async markSheetOk(key: string, report: object) {
    await this.db.exec(`INSERT INTO sheet_sync(key, last_ok_at, report) VALUES($1, $2, $3)
      ON CONFLICT(key) DO UPDATE SET last_ok_at=excluded.last_ok_at, last_error='', report=excluded.report`, [key, Date.now(), JSON.stringify(report)]);
  }
  async markSheetError(key: string, message: string) {
    await this.db.exec(`INSERT INTO sheet_sync(key, last_error) VALUES($1, $2)
      ON CONFLICT(key) DO UPDATE SET last_error=excluded.last_error`, [key, message]);
  }
  async deleteSheetSync(key: string) { await this.db.exec("DELETE FROM sheet_sync WHERE key = $1", [key]); }

  async currentSeq() { return (await this.db.get("SELECT n FROM erp_dem WHERE k = 'seq'"))?.n || 0; }

  async readAll<T = any>(db: string, store: string): Promise<T[]> {
    return (await this.db.all("SELECT v FROM erp WHERE db = $1 AND kho = $2 AND v IS NOT NULL", [db, store])).map((r) => JSON.parse(r.v));
  }
  async readOne(db: string, store: string, id: string) {
    const r = await this.db.get("SELECT v FROM erp WHERE db = $1 AND kho = $2 AND id = $3", [db, store, id]);
    return r?.v ? JSON.parse(r.v) : null;
  }

  /** Ghi nhiều thay đổi trong MỘT transaction. changes: [{db, kho, id, v}] — v = null là xoá. */
  async writeMany(changes: Change[], source = "bang") {
    if (!changes.length) return await this.currentSeq();
    return this.db.transaction(async () => {
      // Readers use seq as a cursor. Reserve a contiguous range under a row lock
      // so concurrent batches commit in cursor order, including tombstones.
      const { n } = (await this.db.get(`INSERT INTO erp_dem(k,n) VALUES('seq',$1)
        ON CONFLICT(k) DO UPDATE SET n=erp_dem.n+excluded.n RETURNING n`, [changes.length]))!;
      let seq = n - changes.length;
      const records = new Map();
      for (const d of changes) {
        if (!VALID_DBS.has(d.db) || !/^[A-Za-z]{2,20}$/.test(d.kho) || !d.id) throw new Error("bản ghi sai: " + d.db + "/" + d.kho);
        const id = String(d.id);
        records.set(JSON.stringify([d.db,d.kho,id]), { db: d.db, kho: d.kho, id, v: d.v == null ? null : JSON.stringify(d.v), seq: ++seq });
      }
      await this.db.exec(`INSERT INTO erp(db,kho,id,v,seq,nguon)
        SELECT value->>'db', value->>'kho', value->>'id', value->>'v', value->>'seq', $2 FROM json_each($1) WHERE true
        ON CONFLICT(db,kho,id) DO UPDATE SET v=excluded.v, seq=excluded.seq, nguon=excluded.nguon`,
        [JSON.stringify([...records.values()]),source]);
      for (const d of changes) if (d.db === "revidapi-vanhanh" && d.kho === "taiLieu") await this.onDocument(d);
      return n;
    });
  }

  /** Các thay đổi sau `since` (để bảng quản lý kéo về). Trả tối đa 5.000 dòng mỗi lần. */
  async changesSince(since: number, limit = 5000) {
    const watermark = await this.currentSeq();
    const rows = await this.db.all("SELECT db, kho, id, v, seq, nguon FROM erp WHERE seq > $1 AND seq <= $3 ORDER BY seq LIMIT $2", [Number(since) || 0, limit, watermark]);
    return { seq: rows.length ? rows.at(-1)!.seq : watermark, het: rows.length < limit,
      doi: rows.map((h) => ({ db: h.db, kho: h.kho, id: h.id, v: h.v ? JSON.parse(h.v) : null, nguon: h.nguon })) };
  }

  async countRecords() {
    return Object.fromEntries((await this.db.all("SELECT db || '/' || kho AS k, count(*) AS n FROM erp WHERE v IS NOT NULL GROUP BY db, kho")).map((r) => [r.k, r.n]));
  }

  async catalogVersion() { return (await this.db.get("SELECT max(seq) AS m FROM erp WHERE kho = 'sanPham'"))?.m || 0; }
}
