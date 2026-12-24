// Worker CPU của RAG: giữ model và ma trận vector. Không đụng SQLite.
import { parentPort, workerData } from "node:worker_threads";

export interface RagModels {
  key: string;
  dimensions: number;
  thresholds: { cosine?: number; rerank?: number };
  embed(texts: string[], kind: "query" | "passage"): Promise<ArrayLike<number>[]>;
  rerank?(question: string, passages: string[]): Promise<number[]>;
  close?(): Promise<void>;
}

const port = parentPort!;
let ids: number[] = [];
let matrix = new Float32Array(0);

// Chuẩn hoá L2; sai số chiều, NaN hay vector 0 → null.
function unit(raw: ArrayLike<number>, dimensions: number) {
  const v = Float32Array.from(raw);
  let sum = 0;
  for (const x of v) sum += x * x;
  if (v.length !== dimensions || !Number.isFinite(sum) || sum === 0) return null;
  const norm = Math.sqrt(sum);
  return v.map((x) => x / norm);
}

// Cosine chính xác = tích vô hướng vì mọi vector đã chuẩn hoá.
function nearest(query: Float32Array, limit: number) {
  const d = query.length;
  return ids.map((id, row) => {
    let score = 0;
    for (let i = 0; i < d; i++) score += query[i] * matrix[row * d + i];
    return { id, score };
  }).sort((a, b) => b.score - a.score || a.id - b.id).slice(0, limit);
}

// Mỗi lúc một lượt inference. Lô nhúng xếp từng câu một nên câu hỏi trực tiếp chen được vào giữa.
let chain: Promise<unknown> = Promise.resolve();
let closing = false;
function step<T>(deadline: number, run: () => Promise<T>): Promise<T> {
  const next = chain.then(() => {
    if (closing) throw new Error("đang đóng");
    if (Date.now() > deadline) throw new Error("quá hạn khi còn xếp hàng");
    return run();
  });
  chain = next.catch(() => {});
  return next;
}

async function handle(models: RagModels, m: any) {
  if (m.op === "embed") {
    const out: (Float32Array | null)[] = [];
    for (const text of m.texts) out.push(unit((await step(m.deadline, () => models.embed([text], "passage")))[0], models.dimensions));
    return out;
  }
  if (m.op === "load") {
    matrix = new Float32Array(new Uint8Array(m.bytes).slice().buffer);
    ids = m.ids;
    return true;
  }
  if (m.op === "search") {
    const query = unit((await step(m.deadline, () => models.embed([m.question], "query")))[0], models.dimensions);
    if (!query) throw new Error("vector câu hỏi không hợp lệ");
    return nearest(query, m.limit);
  }
  if (m.op === "rerank") {
    const scores: number[] = [];
    for (const passage of m.passages) scores.push((await step(m.deadline, () => models.rerank!(m.question, [passage])))[0]);
    return scores;
  }
  throw new Error("lệnh lạ");
}

// Nghe trước khi nạp model để lệnh đóng trong lúc nạp không bị mất.
const loading: Promise<RagModels> = import(workerData.adapter).then((adapter) => adapter.load(workerData.dir));

// Không bao giờ terminate giữa lúc ONNX đang chạy (sập cả tiến trình): chờ lượt dở xong rồi tự thoát.
async function shutdown() {
  closing = true;
  const models = await loading.catch(() => undefined);
  await chain;
  await models?.close?.().catch(() => {});
  port.close();
}

port.on("message", async (m) => {
  if (m.op === "close") return shutdown();
  try { port.postMessage({ id: m.id, result: await handle(await loading, m) }); }
  catch (e) { port.postMessage({ id: m.id, error: (e as Error).message }); }
});

loading.then(
  (models) => port.postMessage({ ready: { key: models.key, dimensions: models.dimensions, thresholds: models.thresholds, rerank: !!models.rerank } }),
  (e) => { port.postMessage({ failed: (e as Error).message }); port.close(); },
);
