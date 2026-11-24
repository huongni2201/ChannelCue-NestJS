// Kho tài liệu và tìm kiếm toàn văn tiếng Việt với PostgreSQL.
import fs from "node:fs";
import path from "node:path";
import { stripDiacritics } from "../lib/text.mjs";
import { openDatabase, insertChunks } from "../postgres.mjs";

const PASSAGE_LENGTH = 700;
const CHUNK_OVERLAP = 120;
export const MAX_PASSAGES = 3;
export const MAX_CHARS = 2400;

const STOPWORDS = new Set(("la cua va co cho voi nhung cac mot nay do thi ma de duoc khong "
  + "toi ban anh chi em minh oi a nhe nha the nao gi sao ko k vay ha shop ad admin").split(" "));

export function tokenize(s) {
  return stripDiacritics(String(s || "").toLowerCase()).split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

function splitIntoPassages(text) {
  const sach = text.replace(/\r/g, "").replace(/[ \t]{3,}/g, "  ").replace(/\n{3,}/g, "\n\n").trim();
  const ra = [];
  for (let i = 0; i < sach.length; i += PASSAGE_LENGTH - CHUNK_OVERLAP) {
    let doan = sach.slice(i, i + PASSAGE_LENGTH);
    // Cắt ở cuối câu gần nhất để đoạn không đứt giữa chữ.
    const last = Math.max(doan.lastIndexOf(". "), doan.lastIndexOf("\n"));
    if (i + PASSAGE_LENGTH < sach.length && last > PASSAGE_LENGTH * 0.6) doan = doan.slice(0, last + 1);
    if (doan.trim()) ra.push(doan.trim());
    if (i + PASSAGE_LENGTH >= sach.length) break;
  }
  return ra;
}

export function openKnowledgeBase(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  return openDatabase();
}

function indexText(text) { return tokenize(text).join(" "); }

export class KnowledgeBase {
  constructor(db) { this.db = db; }

  async importLegacyFolder(dir) {
    if (!fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir)) {
      if (!/\.(txt|md|csv)$/i.test(name)) continue;
      if (!await this.db.get("SELECT 1 FROM tai_lieu WHERE ten=$1", [name]))
        await this.save(name, fs.readFileSync(path.join(dir, name), "utf8"));
    }
  }

  async list() {
    const rows = await this.db.all(`SELECT t.ten, length(t.chu) AS "kyTu",
      (SELECT count(*) FROM doan d WHERE d.ten=t.ten) AS doan FROM tai_lieu t ORDER BY t.luc DESC`);
    return rows.map(r => ({ ...r, kb: Math.ceil(r.kyTu / 1024) }));
  }

  async save(name, text) {
    const an = path.basename(String(name || "tai-lieu")).replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(0, 80);
    const day = /\.(txt|md|csv)$/i.test(an) ? an : an + ".txt";
    await this.db.transaction(async () => {
      await this.db.exec(`INSERT INTO tai_lieu(ten,chu,luc) VALUES($1,$2,$3)
        ON CONFLICT(ten) DO UPDATE SET chu=excluded.chu,luc=excluded.luc`, [day,String(text),Date.now()]);
      await this.db.exec("DELETE FROM doan WHERE ten=$1", [day]);
      const chunks = splitIntoPassages(String(text || "")).map(text => ({ ten: day, chu: text, normalized: indexText(text) }));
      for (let i = 0; i < chunks.length; i += 500) await insertChunks(this.db, chunks.slice(i, i + 500));
    });
    return day;
  }

  async remove(name) { await this.db.exec("DELETE FROM tai_lieu WHERE ten=$1", [name]); }

  async search(question, extra = []) {
    const tu = [...new Set([...tokenize(question), ...extra.flatMap(tokenize)])].slice(0, 40);
    if (!tu.length) return [];
    const hang = await this.db.all(`SELECT chu, ten FROM doan, to_tsquery('simple',$1) AS q
      WHERE chi_muc @@ q ORDER BY ts_rank(chi_muc,q) DESC, id LIMIT $2`, [tu.join(" | "), MAX_PASSAGES * 3]);
    const tot = hang.filter((h) => {
      const co = new Set(tokenize(h.chu));
      const matches = tu.filter((x) => co.has(x));
      return matches.length >= Math.min(2, tu.length) || matches.some((x) => x.length >= 5);
    }).slice(0, MAX_PASSAGES);
    const ra = [];
    let con = MAX_CHARS;
    for (const h of tot) {
      if (con <= 100) break;
      ra.push({ nguon: h.ten, chu: h.chu.slice(0, con) });
      con -= h.chu.length;
    }
    return ra;
  }
}
