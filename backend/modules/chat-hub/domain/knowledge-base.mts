import type { Database } from "./erp-repository.mjs";
import type { RagEngine } from "./hybrid-search.mjs";
// Kho tài liệu và tìm kiếm toàn văn tiếng Việt với SQLite FTS5.
import fs from "node:fs";
import path from "node:path";
import { stripDiacritics, foldText } from "../lib/text.mjs";
import { openDatabase, insertChunks } from "../database.mjs";
import { expandSynonyms } from "./synonyms.mjs";
import { tourPassage } from "./tour-prices.mjs";

/** Tài liệu bảng giá tour: tên mặc định của tools/tour-xlsx-to-txt.mjs. */
export const PRICE_LIST_NAME = "tour-schedule-for-bot.txt";
const PASSAGE_LENGTH = 700;
const CHUNK_OVERLAP = 120;
export const MAX_PASSAGES = 3;
const MAX_CHARS = 2400;

export type Match = { id: number; source: string; content: string; strong: boolean };
/** `labelled`: đoạn do app tự dựng (kho, đơn) đã có nhãn. `savedAt`: ngày lưu tài liệu. */
export type Passage = { source: string; text: string; strong?: boolean; labelled?: boolean; savedAt?: number };

/** Tối đa MAX_PASSAGES đoạn và MAX_CHARS ký tự. */
export function packPassages(matches: Match[]) {
  const results: Passage[] = [];
  let remaining = MAX_CHARS;
  for (const row of matches.slice(0, MAX_PASSAGES)) {
    if (remaining <= 100) break;
    results.push({ source: row.source, text: row.content.slice(0, remaining), strong: row.strong });
    remaining -= row.content.length;
  }
  return results;
}

const STOPWORDS = new Set(("nhieu khach la cua va co cho voi nhung cac mot nay do thi ma de duoc khong "
  + "toi ban anh chi em minh oi a nhe nha the nao gi sao ko k vay ha shop ad admin").split(" "));

export function tokenize(s: string) {
  return stripDiacritics(String(s || "").toLowerCase()).split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

function splitIntoPassages(text: string) {
  const clean = text.replace(/\r/g, "").replace(/[ \t]{3,}/g, "  ").replace(/\n{3,}/g, "\n\n").trim();
  const passages: string[] = [];
  for (let i = 0; i < clean.length;) {
    let passage = clean.slice(i, i + PASSAGE_LENGTH);
    // Cắt ở cuối câu gần nhất để đoạn không đứt giữa chữ.
    const last = Math.max(passage.lastIndexOf(". "), passage.lastIndexOf("\n"));
    if (i + PASSAGE_LENGTH < clean.length && last > PASSAGE_LENGTH * 0.6) passage = passage.slice(0, last + 1);
    if (passage.trim()) passages.push(passage.trim());
    if (i + PASSAGE_LENGTH >= clean.length) break;
    // Đi tiếp từ chỗ đoạn này thật sự dừng: bước cố định sẽ làm rơi chữ sau một chỗ cắt sớm.
    const end = i + passage.length;
    i = end - CHUNK_OVERLAP;
    // Phần gối đầu bắt đầu từ đầu dòng, để dòng giá không mất tên ở đầu.
    const lineStart = clean.indexOf("\n", i) + 1;
    if (lineStart && lineStart <= end) i = lineStart;
  }
  return passages;
}

export function openKnowledgeBase(dataDir: string) {
  fs.mkdirSync(dataDir, { recursive: true });
  return openDatabase();
}

function indexText(text: string) { return tokenize(text).join(" "); }

export class KnowledgeBase {
  /** Gắn ở bootstrap khi RAG_MODE bật tìm lai. */
  rag?: RagEngine;
  /** Bản đang lưu của bảng giá, cho prompt viết bài (dựng đồng bộ). */
  priceList = "";

  constructor(readonly db: Database) {}

  /** Đang tìm lai trên máy: không gọi AI ngoài để tìm. */
  get offline() { return this.rag?.mode === "hybrid"; }

  /** Đổi khi sửa kho, đổi chế độ hoặc model — dùng trong khoá đệm câu trả lời. */
  async version() {
    return `${this.rag?.tag ?? "fts"}:${(await this.db.get("SELECT generation FROM rag_state"))?.generation}`;
  }

  async loadPriceList() {
    this.priceList = (await this.db.get("SELECT content FROM documents WHERE name=$1", [PRICE_LIST_NAME]))?.content ?? "";
  }

  async list() {
    const rows = await this.db.all(`SELECT t.name, t.saved_at, length(t.content) AS chars,
      (SELECT count(*) FROM document_chunks d WHERE d.document_name=t.name) AS chunks FROM documents t ORDER BY t.saved_at DESC`);
    return rows.map(r => ({ ...r, name: r.name, saved_at: r.saved_at, chars: r.chars, kb: Math.ceil(r.chars / 1024) }));
  }

  async save(name: string, text: string) {
    const safe = path.basename(String(name || "document")).replace(/[^\p{L}\p{N}._-]+/gu, "-");
    // Đuôi PDF/Word/Excel nằm trong tên để hai tệp khác đuôi không đè nhau; tên dài thì cắt phần tên, giữ đuôi.
    const extension = /\.(pdf|docx|xlsx)$/i.exec(safe)?.[0] ?? "";
    const baseName = safe.slice(0, safe.length - extension.length).slice(0, 80 - extension.length) + extension;
    const fileName = /\.(txt|md|csv|pdf|docx|xlsx)$/i.test(baseName) ? baseName : baseName + ".txt";
    const replaced = await this.db.transaction(async () => {
      const existed = !!(await this.db.get("SELECT 1 FROM documents WHERE name=$1", [fileName]));
      await this.db.exec(`INSERT INTO documents(name,content,saved_at) VALUES($1,$2,$3)
        ON CONFLICT(name) DO UPDATE SET content=excluded.content,saved_at=excluded.saved_at`, [fileName, String(text), Date.now()]);
      await this.indexDocument(fileName, String(text || ""));
      return existed;
    });
    await this.loadPriceList();
    void this.rag?.sync();
    return { name: fileName, replaced };
  }

  // Tên tài liệu vào chỉ mục cùng nội dung: khách hỏi "đổi trả" vẫn tìm ra tệp "chinh-sach-doi-tra".
  private async indexDocument(name: string, text: string) {
    const title = indexText(name.replace(/\.(txt|md|csv|pdf|docx|xlsx)$/i, ""));
    await this.db.exec("DELETE FROM document_chunks WHERE document_name=$1", [name]);
    const chunks = splitIntoPassages(text).map(content => ({ document_name: name, content, normalized: `${title} ${indexText(content)}` }));
    for (let i = 0; i < chunks.length; i += 500) await insertChunks(this.db, chunks.slice(i, i + 500));
  }

  /** Lập lại chỉ mục cho tài liệu đã lưu; không đổi nội dung hay thời điểm lưu. */
  async reindex() {
    const names = await this.db.all("SELECT name FROM documents");
    for (const { name } of names) {
      await this.db.transaction(async () => {
        const row = await this.db.get("SELECT content FROM documents WHERE name=$1", [name]);
        if (row) await this.indexDocument(name, row.content);
      });
    }
    void this.rag?.sync();
    return names.length;
  }

  async remove(name: string) {
    await this.db.exec("DELETE FROM documents WHERE name=$1", [name]);
    await this.loadPriceList();
    void this.rag?.sync();
  }

  async search(question: string, extra: string[] = []) {
    const keyword = (limit: number) => this.matches(question, extra, limit);
    const found = this.rag ? await this.rag.search(question, keyword) : packPassages(await keyword(MAX_PASSAGES * 3));
    // So giá và lọc ngày thì tìm theo chữ không làm được: tính thẳng từ bảng giá.
    const tours = tourPassage(question, this.priceList);
    return tours ? [{ source: PRICE_LIST_NAME, text: tours, strong: true }, ...found] : found;
  }

  /** Đoạn khớp từ khoá, theo hạng FTS. */
  private async matches(question: string, extra: string[], limit: number): Promise<Match[]> {
    const synonyms = expandSynonyms(question);
    const asked = [...new Set(tokenize(question))];
    const reworded = [...new Set(extra.flatMap(tokenize))].filter((t) => !asked.includes(t));
    const terms = [...new Set([...asked, ...synonyms.flatMap(tokenize), ...reworded])].slice(0, 40);
    // Đủ mạnh cần khớp một nửa số từ của câu hỏi; câu dài thì 4 từ là đủ (đo bằng test/rag-eval.mts).
    const needed = Math.min(Math.ceil(asked.length / 2), 4);
    // "địa chỉ", "cửa hàng" có chữ trùng từ đệm → đoạn chứa nguyên cụm đồng nghĩa cũng là khớp.
    const phrases = synonyms.filter((p) => p.includes(" ")).map(foldText);
    if (!terms.length) return [];
    const rows = await this.db.all(`SELECT c.id, c.content, c.document_name, c.normalized FROM document_chunks_fts f JOIN document_chunks c ON c.id = f.rowid
      WHERE document_chunks_fts MATCH $1 ORDER BY f.rank, c.id LIMIT $2`, [terms.map((t) => `"${t}"`).join(" OR "), limit]);
    return rows.flatMap((row) => {
      const rowTokens = new Set(tokenize(row.normalized));
      const matches = terms.filter((x) => rowTokens.has(x));
      const content = ` ${foldText(row.content).split(/[^a-z0-9]+/).filter(Boolean).join(" ")} `;
      // strong = đủ chắc để AI tự gửi; khớp một từ dài chỉ đủ để soạn nháp.
      const covered = asked.filter((t) => rowTokens.has(t)).length >= needed || reworded.filter((t) => rowTokens.has(t)).length >= 2;
      const strong = (matches.length >= 2 && covered) || phrases.some((p) => content.includes(` ${p} `));
      return strong || matches.length >= Math.min(2, terms.length) || matches.some((x) => x.length >= 5) ? [{ id: Number(row.id), source: String(row.document_name), content: String(row.content), strong }] : [];
    });
  }
}
