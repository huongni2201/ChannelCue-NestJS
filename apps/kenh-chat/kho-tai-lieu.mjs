// Kho tài liệu và tìm kiếm toàn văn tiếng Việt với PostgreSQL.
import fs from "node:fs";
import path from "node:path";
import { openDatabase, insertChunks } from "./postgres.mjs";

const DAI_DOAN = 700;
const CHONG_LAP = 120;
export const DOAN_TOI_DA = 3;
export const CHU_TOI_DA = 2400;

// Bỏ dấu để "giá" khớp "gia" — khách nhắn không dấu rất nhiều.
export function boDau(s) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
}

const TU_BO = new Set(("la cua va co cho voi nhung cac mot nay do thi ma de duoc khong "
  + "toi ban anh chi em minh oi a nhe nha the nao gi sao ko k vay ha shop ad admin").split(" "));

export function tachTu(s) {
  return boDau(String(s || "").toLowerCase()).split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !TU_BO.has(t));
}

function catDoan(chu) {
  const sach = chu.replace(/\r/g, "").replace(/[ \t]{3,}/g, "  ").replace(/\n{3,}/g, "\n\n").trim();
  const ra = [];
  for (let i = 0; i < sach.length; i += DAI_DOAN - CHONG_LAP) {
    let doan = sach.slice(i, i + DAI_DOAN);
    // Cắt ở cuối câu gần nhất để đoạn không đứt giữa chữ.
    const cuoi = Math.max(doan.lastIndexOf(". "), doan.lastIndexOf("\n"));
    if (i + DAI_DOAN < sach.length && cuoi > DAI_DOAN * 0.6) doan = doan.slice(0, cuoi + 1);
    if (doan.trim()) ra.push(doan.trim());
    if (i + DAI_DOAN >= sach.length) break;
  }
  return ra;
}

export function moKho(thuMucData) {
  fs.mkdirSync(thuMucData, { recursive: true });
  return openDatabase(thuMucData, indexText);
}

function indexText(chu) { return tachTu(chu).join(" "); }

export class KhoTaiLieu {
  constructor(db) { this.db = db; }

  async nhapThuMucCu(dir) {
    if (!fs.existsSync(dir)) return;
    for (const ten of fs.readdirSync(dir)) {
      if (!/\.(txt|md|csv)$/i.test(ten)) continue;
      if (!await this.db.get("SELECT 1 FROM tai_lieu WHERE ten=$1", [ten]))
        await this.luu(ten, fs.readFileSync(path.join(dir, ten), "utf8"));
    }
  }

  async danhSach() {
    const rows = await this.db.all(`SELECT t.ten, length(t.chu) AS "kyTu",
      (SELECT count(*) FROM doan d WHERE d.ten=t.ten) AS doan FROM tai_lieu t ORDER BY t.luc DESC`);
    return rows.map(r => ({ ...r, kb: Math.ceil(r.kyTu / 1024) }));
  }

  async luu(ten, chu) {
    const an = path.basename(String(ten || "tai-lieu")).replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(0, 80);
    const day = /\.(txt|md|csv)$/i.test(an) ? an : an + ".txt";
    await this.db.transaction(async () => {
      await this.db.exec(`INSERT INTO tai_lieu(ten,chu,luc) VALUES($1,$2,$3)
        ON CONFLICT(ten) DO UPDATE SET chu=excluded.chu,luc=excluded.luc`, [day,String(chu),Date.now()]);
      await this.db.exec("DELETE FROM doan WHERE ten=$1", [day]);
      const chunks = catDoan(String(chu || "")).map(text => ({ ten: day, chu: text, normalized: indexText(text) }));
      for (let i = 0; i < chunks.length; i += 500) await insertChunks(this.db, chunks.slice(i, i + 500));
    });
    return day;
  }

  async xoa(ten) { await this.db.exec("DELETE FROM tai_lieu WHERE ten=$1", [ten]); }

  async tim(cauHoi, them = []) {
    const tu = [...new Set([...tachTu(cauHoi), ...them.flatMap(tachTu)])].slice(0, 40);
    if (!tu.length) return [];
    const hang = await this.db.all(`SELECT chu, ten FROM doan, to_tsquery('simple',$1) AS q
      WHERE chi_muc @@ q ORDER BY ts_rank(chi_muc,q) DESC, id LIMIT $2`, [tu.join(" | "), DOAN_TOI_DA * 3]);
    const tot = hang.filter((h) => {
      const co = new Set(tachTu(h.chu));
      const khop = tu.filter((x) => co.has(x));
      return khop.length >= Math.min(2, tu.length) || khop.some((x) => x.length >= 5);
    }).slice(0, DOAN_TOI_DA);
    const ra = [];
    let con = CHU_TOI_DA;
    for (const h of tot) {
      if (con <= 100) break;
      ra.push({ nguon: h.ten, chu: h.chu.slice(0, con) });
      con -= h.chu.length;
    }
    return ra;
  }
}
