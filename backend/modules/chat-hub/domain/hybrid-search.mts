// Tìm lai FTS + vector chạy hoàn toàn trên máy. Luồng này (chủ DB) đọc ghi SQLite, worker chỉ tính.
// Thiếu model, lỗi, quá giờ hay kho chưa đồng bộ → dùng kết quả FTS; không gọi mạng.
import { Worker } from "node:worker_threads";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createLogger } from "../../../infrastructure/logger.js";
import { foldText } from "../lib/text.mjs";
import { MAX_PASSAGES, packPassages, type Match, type Passage } from "./knowledge-base.mjs";
import type { Database } from "./erp-repository.mjs";

const RRF_K = 60;
const CANDIDATES = 20;
const RERANK_PAIRS = 8;
const BATCH = 8;
const MAX_ATTEMPTS = 3;
const MAX_QUEUE = 8;
const EMBED_TIMEOUT_MS = 60_000;
const CLOSE_TIMEOUT_MS = 30_000;

const log = createLogger("rag");

type Ready = { key: string; dimensions: number; thresholds: { cosine?: number; rerank?: number }; rerank: boolean };
type Keyword = (limit: number) => Promise<Match[]>;

// Chữ thường gõ dính số trong tin nhắn (giá250k, size40, Q10) không phải mã hàng.
const NOT_CODE = new Set(("ban cao chi chiet con co den duoi gia giam hon khoang la lay lop mua nang ngay phi quan q p sale sdt ship "
  + "size sz tam tang thang tren tu zalo tel so").split(" "));

// Mã hàng: chữ rồi ít nhất hai số (AO-123, sp01). "30k", "size 40" không tính.
const codes = (text: string) => (foldText(text).match(/(?<![a-z0-9])[a-z]+[-_.]?\d{2,}[a-z0-9]*(?![a-z0-9])/g) ?? [])
  .map((c) => c.replace(/[-_.]/g, ""))
  .filter((c) => !NOT_CODE.has(prefix(c)));
const prefix = (code: string) => code.match(/^[a-z]+/)![0];

/** e5 và mmarco chấm câu không dấu rất thấp (đo 2026-12-23) → chỉ tin từ khoá. Câu tiếng Anh cũng đi đường này. */
export const noDiacritics = (text: string) => !/[\u0300-\u036fđĐ]/.test(text.normalize("NFD"));

/** 1 = đúng mã khách hỏi, 0 = không liên quan mã, -1 = cùng dòng mã nhưng khác số → loại. */
function codeFit(asked: string[], m: Match) {
  if (!asked.length) return 0;
  const inContent = codes(m.content);
  if (asked.some((a) => inContent.includes(a) || codes(m.source).includes(a))) return 1;
  // Chỉ nội dung mới đủ chắc để loại: tên tệp hay có ngày, đợt ("bang-gia-2024").
  return asked.some((a) => inContent.some((h) => prefix(h) === prefix(a))) ? -1 : 0;
}

/** Đoạn khớp từ khoá mạnh không để đoạn yếu đẩy khỏi số đoạn được trả. */
export function keepStrong(ranked: Match[]) {
  const first = ranked.findIndex((m) => m.strong);
  return first < MAX_PASSAGES ? ranked : [...ranked.slice(0, MAX_PASSAGES - 1), ranked[first]];
}

/** Gộp hai nhánh bằng Reciprocal Rank Fusion; chỉ nhánh từ khoá mới được giữ strong. */
export function fuse(question: string, words: Match[], near: Match[]): Match[] {
  const asked = codes(question);
  const byId = new Map<number, { match: Match; score: number }>();
  for (const [branch, list] of [words, near].entries()) list.forEach((m, rank) => {
    const entry = byId.get(m.id) ?? { match: branch ? { ...m, strong: false } : m, score: 0 };
    entry.score += 1 / (RRF_K + rank + 1);
    byId.set(m.id, entry);
  });
  const seen = new Set<string>();
  return [...byId.values()]
    .map((e) => ({ ...e, fit: codeFit(asked, e.match) }))
    .filter((e) => e.fit >= 0)
    .sort((a, b) => b.fit - a.fit || b.score - a.score || a.match.id - b.match.id)
    .map((e) => e.match)
    .filter((m) => { const text = m.content.trim(); return !seen.has(text) && !!seen.add(text); });
}

export class RagEngine {
  readonly mode: "shadow" | "hybrid";
  private readonly options: { dir: string; adapter: string; timeoutMs: number; rerankTimeoutMs: number; rerank: boolean };
  private worker?: Worker;
  private info?: Ready;
  private loaded = -1;
  private syncing?: Promise<void>;
  private again = false;
  private seq = 0;
  private readonly pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private readonly attempts = new Map<number, number>();

  constructor(readonly db: Database, { dir, mode, adapter, timeoutMs = 1500, rerankTimeoutMs = 3000, rerank = true }: { dir: string; mode: "shadow" | "hybrid"; adapter?: string; timeoutMs?: number; rerankTimeoutMs?: number; rerank?: boolean }) {
    this.mode = mode;
    this.options = { dir, adapter: adapter ?? path.join(import.meta.dirname, "rag-onnx.mjs"), timeoutMs, rerankTimeoutMs, rerank };
  }

  get tag() { return `${this.mode}:${this.info?.key ?? "none"}${this.options.rerank ? "" : ":no-rerank"}`; }

  /** Nạp model trong worker rồi đồng bộ. Không ném lỗi: hỏng thì ở lại FTS. */
  async start() {
    const worker = new Worker(new URL("./rag-worker.mjs", import.meta.url), { workerData: { adapter: pathToFileURL(this.options.adapter).href, dir: this.options.dir } });
    this.worker = worker;
    const died = (reason: string) => {
      if (this.worker !== worker) return;
      this.worker = undefined;
      this.info = undefined;
      for (const call of this.pending.values()) call.reject(new Error(reason));
      log.warn("Worker RAG dừng, dùng FTS tới khi khởi động lại", { reason });
    };
    await new Promise<void>((resolve) => {
      worker.on("message", (m) => {
        if (m.ready) { if (this.worker === worker) this.info = m.ready; resolve(); }
        else if (m.failed) { died(m.failed); resolve(); }
        else if (m.error) this.pending.get(m.id)?.reject(new Error(m.error));
        else this.pending.get(m.id)?.resolve(m.result);
      });
      worker.on("error", (e) => { died((e as Error).message); resolve(); });
      worker.on("exit", (code) => { died(`exit ${code}`); resolve(); });
    });
    await this.sync();
  }

  async close() {
    const worker = this.worker;
    this.worker = undefined;
    this.info = undefined;
    this.loaded = -1;
    for (const call of this.pending.values()) call.reject(new Error("đã đóng"));
    await this.syncing;
    if (!worker) return;
    // Worker tự thoát sau lượt đang chạy. Kẹt quá lâu thì bỏ lại, không terminate giữa lúc ONNX đang chạy.
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => { worker.unref(); resolve(); }, CLOSE_TIMEOUT_MS);
      worker.once("exit", () => { clearTimeout(timer); resolve(); });
      worker.postMessage({ op: "close" });
    });
  }

  // Quá giờ thì bỏ: kết quả về muộn không còn ai chờ.
  private call<T>(op: string, args: Record<string, unknown>, timeoutMs: number): Promise<T> {
    const worker = this.worker;
    if (!worker) return Promise.reject(new Error("worker không chạy"));
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => settle(() => reject(new Error(`${op} quá ${timeoutMs}ms`))), timeoutMs);
      const settle = (done: () => void) => { clearTimeout(timer); this.pending.delete(id); done(); };
      this.pending.set(id, { resolve: (v) => settle(() => resolve(v)), reject: (e) => settle(() => reject(e)) });
      worker.postMessage({ id, op, ...args, deadline: Date.now() + timeoutMs });
    });
  }

  private async generation(): Promise<number> {
    return (await this.db.get("SELECT generation FROM rag_state"))!.generation;
  }

  /** Nhúng đoạn còn thiếu rồi nạp ma trận vào worker. Gọi trùng thì dùng chung một lượt. */
  sync(): Promise<void> {
    if (!this.info) return Promise.resolve();
    // Gọi khi đang chạy: chạy thêm một lượt để không sót thay đổi vừa ghi.
    if (this.syncing) { this.again = true; return this.syncing; }
    this.again = false;
    return this.syncing = this.runSync()
      .catch((e: Error) => { log.warn("Đồng bộ vector lỗi", { error: e.message }); })
      .finally(() => { this.syncing = undefined; return this.again ? this.sync() : undefined; });
  }

  private async runSync() {
    while (this.info) {
      const { key } = this.info;
      const generation = await this.generation();
      await this.backfill(key);
      if (!this.info) return;
      const rows = await this.db.all("SELECT chunk_id, vector FROM chunk_embeddings WHERE model_key=$1 ORDER BY chunk_id", [key]);
      // shortcut: nạp lại cả ma trận sau mỗi lần sửa kho; nạp phần thay đổi khi kho quá vài chục nghìn đoạn.
      const bytes = Buffer.concat(rows.map((r) => r.vector as Uint8Array));
      await this.call("load", { ids: rows.map((r) => r.chunk_id), bytes }, EMBED_TIMEOUT_MS);
      if ((await this.generation()) !== generation) continue;
      this.loaded = generation;
      if (!this.attempts.size) await this.db.exec("UPDATE rag_state SET active_model=$1", [key]);
      return;
    }
  }

  private async backfill(key: string) {
    while (this.info) {
      // shortcut: đoạn lỗi cố định chỉ cách ly tới lần khởi động sau.
      const bad = [...this.attempts].filter(([, n]) => n >= MAX_ATTEMPTS).map(([id]) => id);
      let rows = await this.db.all(`SELECT c.id, c.document_name, c.content FROM document_chunks c
        LEFT JOIN chunk_embeddings e ON e.chunk_id=c.id AND e.model_key=$1
        WHERE e.chunk_id IS NULL AND c.id NOT IN (SELECT value FROM json_each($2)) ORDER BY c.id LIMIT $3`, [key, bad, BATCH]);
      if (!rows.length) return;
      // Đoạn từng lỗi thì thử riêng, khỏi kéo cả lô hỏng theo.
      if (rows.some((r) => this.attempts.has(r.id))) rows = rows.slice(0, 1);
      const texts = rows.map((r) => `${String(r.document_name).replace(/\.(txt|md|csv|pdf|docx|xlsx)$/i, "")}\n${r.content}`);
      let vectors: (Float32Array | null)[];
      try { vectors = await this.call("embed", { texts }, EMBED_TIMEOUT_MS); }
      catch (e) {
        if (!this.info) return;
        log.warn("Nhúng lỗi", { count: rows.length, error: (e as Error).message });
        vectors = rows.map(() => null);
      }
      for (const [i, row] of rows.entries()) {
        const v = vectors[i];
        if (!v) { this.attempts.set(row.id, (this.attempts.get(row.id) ?? 0) + 1); continue; }
        this.attempts.delete(row.id);
        // Đoạn đã bị xoá trong lúc nhúng thì bỏ; id không bao giờ dùng lại (AUTOINCREMENT).
        await this.db.exec(`INSERT OR IGNORE INTO chunk_embeddings(chunk_id, model_key, dimensions, vector, created_at)
          SELECT id, $2, $3, $4, $5 FROM document_chunks WHERE id=$1`,
          [row.id, key, v.length, new Uint8Array(v.buffer, v.byteOffset, v.byteLength), Date.now()]);
      }
    }
  }

  async search(question: string, keyword: Keyword): Promise<Passage[]> {
    const fts = async () => packPassages(await keyword(9));
    if (this.mode === "shadow") {
      const out = await fts();
      void this.measure(question, keyword, out);
      return out;
    }
    return (await this.hybrid(question, keyword)) ?? fts();
  }

  // Chỉ ghi thời gian và số lượng, không ghi câu hỏi hay nội dung.
  private async measure(question: string, keyword: Keyword, fts: Passage[]) {
    const started = Date.now();
    const found = await this.hybrid(question, keyword);
    if (found) log.info("shadow", { ms: Date.now() - started, fts: fts.length, hybrid: found.length, same: found.filter((p) => fts.some((f) => f.text === p.text)).length });
  }

  /** null = không dùng được hybrid, người gọi quay về FTS. */
  private async hybrid(question: string, keyword: Keyword): Promise<Passage[] | null> {
    const info = this.info;
    // Chưa hiệu chỉnh ngưỡng cho model này thì không tin vector.
    if (info?.thresholds.cosine === undefined || this.pending.size >= MAX_QUEUE) return null;
    try {
      const generation = await this.generation();
      if (generation !== this.loaded) { void this.sync(); return null; }
      const plain = noDiacritics(question);
      const [words, hits] = await Promise.all([
        keyword(CANDIDATES),
        plain ? [] : this.call<{ id: number; score: number }[]>("search", { question, limit: CANDIDATES }, this.options.timeoutMs),
      ]);
      const nearIds = hits.filter((h) => h.score >= info.thresholds.cosine!).map((h) => h.id);
      const rows = await this.db.all("SELECT id, document_name, content FROM document_chunks WHERE id IN (SELECT value FROM json_each($1))", [nearIds]);
      const byId = new Map(rows.map((r) => [r.id, { id: r.id, source: String(r.document_name), content: String(r.content), strong: false }]));
      let ranked = fuse(question, words, nearIds.flatMap((id) => byId.get(id) ?? []));
      ranked = keepStrong(plain ? ranked : await this.rerank(question, ranked, info));
      // Kho đổi trong lúc tính: kết quả có thể chứa đoạn đã xoá.
      return (await this.generation()) === generation ? packPassages(ranked) : null;
    } catch (e) {
      log.warn("Hybrid lỗi, dùng FTS", { error: (e as Error).message });
      return null;
    }
  }

  private async rerank(question: string, ranked: Match[], info: Ready): Promise<Match[]> {
    const min = info.thresholds.rerank;
    if (!this.options.rerank || !info.rerank || min === undefined || !ranked.length) return ranked;
    try {
      const top = ranked.slice(0, RERANK_PAIRS);
      const scores = await this.call<number[]>("rerank", { question, passages: top.map((m) => m.content) }, this.options.rerankTimeoutMs);
      const asked = codes(question);
      return top.map((match, i) => ({ match, score: scores[i], fit: codeFit(asked, match) }))
        .filter((e) => e.score >= min)
        .sort((a, b) => b.fit - a.fit || b.score - a.score || a.match.id - b.match.id)
        .map((e) => e.match);
    } catch (e) {
      log.warn("Rerank lỗi, giữ thứ tự hybrid", { error: (e as Error).message });
      return ranked;
    }
  }
}

/** RAG_MODE=shadow|hybrid + RAG_MODEL_DIR; RAG_RERANK=0 tắt chấm lại. Mặc định (và khi thiếu thư mục) là FTS. */
export function ragFromEnv(db: Database, env: NodeJS.ProcessEnv = process.env) {
  const mode = env.RAG_MODE;
  if (mode !== "shadow" && mode !== "hybrid") return undefined;
  if (!env.RAG_MODEL_DIR) { log.warn("Đặt RAG_MODE nhưng thiếu RAG_MODEL_DIR, dùng FTS"); return undefined; }
  return new RagEngine(db, { dir: env.RAG_MODEL_DIR, mode, rerank: env.RAG_RERANK !== "0" });
}
