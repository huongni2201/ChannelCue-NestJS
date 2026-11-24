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
  const clean = text.replace(/\r/g, "").replace(/[ \t]{3,}/g, "  ").replace(/\n{3,}/g, "\n\n").trim();
  const passages = [];
  for (let i = 0; i < clean.length; i += PASSAGE_LENGTH - CHUNK_OVERLAP) {
    let passage = clean.slice(i, i + PASSAGE_LENGTH);
    // Cắt ở cuối câu gần nhất để đoạn không đứt giữa chữ.
    const last = Math.max(passage.lastIndexOf(". "), passage.lastIndexOf("\n"));
    if (i + PASSAGE_LENGTH < clean.length && last > PASSAGE_LENGTH * 0.6) passage = passage.slice(0, last + 1);
    if (passage.trim()) passages.push(passage.trim());
    if (i + PASSAGE_LENGTH >= clean.length) break;
  }
  return passages;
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
      if (!await this.db.get("SELECT 1 FROM documents WHERE name=$1", [name]))
        await this.save(name, fs.readFileSync(path.join(dir, name), "utf8"));
    }
  }

  async list() {
    const rows = await this.db.all(`SELECT t.name, length(t.content) AS chars,
      (SELECT count(*) FROM document_chunks d WHERE d.document_name=t.name) AS chunks FROM documents t ORDER BY t.saved_at DESC`);
    return rows.map(r => ({ ...r, kb: Math.ceil(r.chars / 1024) }));
  }

  async save(name, text) {
    const baseName = path.basename(String(name || "tai-lieu")).replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(0, 80);
    const fileName = /\.(txt|md|csv)$/i.test(baseName) ? baseName : baseName + ".txt";
    await this.db.transaction(async () => {
      await this.db.exec(`INSERT INTO documents(name,content,saved_at) VALUES($1,$2,$3)
        ON CONFLICT(name) DO UPDATE SET content=excluded.content,saved_at=excluded.saved_at`, [fileName, String(text), Date.now()]);
      await this.db.exec("DELETE FROM document_chunks WHERE document_name=$1", [fileName]);
      const chunks = splitIntoPassages(String(text || "")).map(text => ({ document_name: fileName, content: text, normalized: indexText(text) }));
      for (let i = 0; i < chunks.length; i += 500) await insertChunks(this.db, chunks.slice(i, i + 500));
    });
    return fileName;
  }

  async remove(name) { await this.db.exec("DELETE FROM documents WHERE name=$1", [name]); }

  async search(question, extra = []) {
    const terms = [...new Set([...tokenize(question), ...extra.flatMap(tokenize)])].slice(0, 40);
    if (!terms.length) return [];
    const rows = await this.db.all(`SELECT content, document_name FROM document_chunks, to_tsquery('simple',$1) AS q
      WHERE search_vector @@ q ORDER BY ts_rank(search_vector,q) DESC, id LIMIT $2`, [terms.join(" | "), MAX_PASSAGES * 3]);
    const matched = rows.filter((row) => {
      const rowTokens = new Set(tokenize(row.content));
      const matches = terms.filter((x) => rowTokens.has(x));
      return matches.length >= Math.min(2, terms.length) || matches.some((x) => x.length >= 5);
    }).slice(0, MAX_PASSAGES);
    const results = [];
    let remaining = MAX_CHARS;
    for (const row of matched) {
      if (remaining <= 100) break;
      results.push({ source: row.document_name, text: row.content.slice(0, remaining) });
      remaining -= row.content.length;
    }
    return results;
  }
}
