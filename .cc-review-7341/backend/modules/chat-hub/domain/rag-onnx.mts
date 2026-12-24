// Model ONNX local theo manifest.json trong RAG_MODEL_DIR. Không tải gì từ mạng.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { RagModels } from "./rag-worker.mjs";

interface ModelFiles { model: string; tokenizer: string; tokenizerConfig: string; maxTokens?: number }
export interface Manifest {
  license: string;
  embedding: ModelFiles & { dimensions: number; queryPrefix?: string; passagePrefix?: string };
  reranker?: ModelFiles;
  thresholds?: { cosine?: number; rerank?: number };
  /** Tên tệp (tương đối trong thư mục) → SHA-256. Gồm cả tệp dữ liệu ngoài của ONNX nếu có. */
  files: Record<string, string>;
}

async function sha256(file: string) {
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

export async function readManifest(dir: string) {
  const manifest = JSON.parse(await fs.promises.readFile(path.join(dir, "manifest.json"), "utf8")) as Manifest;
  const { embedding, reranker, files } = manifest ?? {};
  if (!manifest?.license || typeof manifest.license !== "string") throw new Error("manifest thiếu license");
  if (!embedding || !Number.isInteger(embedding.dimensions) || embedding.dimensions < 1) throw new Error("manifest thiếu embedding.dimensions");
  if (!files || typeof files !== "object") throw new Error("manifest thiếu files");
  for (const part of [embedding, reranker]) if (part) for (const name of [part.model, part.tokenizer, part.tokenizerConfig]) {
    if (typeof name !== "string" || !files[name]) throw new Error(`manifest chưa liệt kê checksum cho ${name}`);
  }
  for (const [name, expected] of Object.entries(files)) {
    const full = path.resolve(dir, name);
    if (!full.startsWith(path.resolve(dir) + path.sep)) throw new Error(`manifest trỏ ra ngoài thư mục: ${name}`);
    if (await sha256(full) !== expected) throw new Error(`sai checksum: ${name}`);
  }
  // Đổi trọng số, tokenizer hay cách xử lý đầu vào đều ra khoá khác → không trộn vector.
  const parts = [embedding.model, embedding.tokenizer, embedding.tokenizerConfig].map((name) => files[name]);
  // Reranker không ảnh hưởng vector: đổi riêng nó thì khỏi nhúng lại.
  const rerankOnly = new Set(reranker ? [reranker.model, reranker.tokenizer, reranker.tokenizerConfig].filter((n) => !([embedding.model, embedding.tokenizer, embedding.tokenizerConfig].includes(n))) : []);
  const embedFiles = Object.entries(files).filter(([name]) => !rerankOnly.has(name)).sort(([a], [b]) => a.localeCompare(b));
  const key = createHash("sha256").update(JSON.stringify([embedding, parts, embedFiles])).digest("hex").slice(0, 16);
  return { manifest, key };
}

/** Trung bình các token không phải đệm; `hidden` phẳng [token × chiều]. */
export function meanPool(hidden: Float32Array, mask: number[], dimensions: number) {
  const out = new Float32Array(dimensions);
  let n = 0;
  for (const [t, keep] of mask.entries()) {
    if (!keep) continue;
    n++;
    for (let i = 0; i < dimensions; i++) out[i] += hidden[t * dimensions + i];
  }
  return out.map((x) => x / (n || 1));
}

export async function load(dir: string): Promise<RagModels> {
  const { manifest, key } = await readManifest(dir);
  // Nạp muộn: bản cài không kèm runtime thì worker báo lỗi và app ở lại FTS.
  const ort = await import("onnxruntime-node");
  const { Tokenizer } = await import("@huggingface/tokenizers");
  const readJson = async (name: string) => JSON.parse(await fs.promises.readFile(path.join(dir, name), "utf8"));

  const sessions: { release(): Promise<void> }[] = [];
  const open = async (part: ModelFiles) => {
    const session = await ort.InferenceSession.create(path.join(dir, part.model), { executionProviders: ["cpu"] });
    const tokenizer = new Tokenizer(await readJson(part.tokenizer), await readJson(part.tokenizerConfig));
    // shortcut: mỗi lần một câu, khỏi đệm lô; gom lô nếu tốc độ lập chỉ mục không đạt.
    sessions.push(session);
    return async (text: string, pair?: string) => {
      const encoded = tokenizer.encode(text, { text_pair: pair, truncation: true, max_length: part.maxTokens ?? 512, return_token_type_ids: true });
      const tensor = (values: number[]) => new ort.Tensor("int64", BigInt64Array.from(values, BigInt), [1, values.length]);
      const feeds: Record<string, InstanceType<typeof ort.Tensor>> = {
        input_ids: tensor(encoded.ids), attention_mask: tensor(encoded.attention_mask),
      };
      if (session.inputNames.includes("token_type_ids")) feeds.token_type_ids = tensor(encoded.token_type_ids);
      const output = (await session.run(feeds))[session.outputNames[0]];
      return { data: output.data as Float32Array, dims: output.dims, mask: encoded.attention_mask };
    };
  };

  const { dimensions, queryPrefix = "", passagePrefix = "" } = manifest.embedding;
  const encode = await open(manifest.embedding);
  const score = manifest.reranker ? await open(manifest.reranker) : undefined;

  return {
    key, dimensions, thresholds: manifest.thresholds ?? {},
    async close() { for (const session of sessions) await session.release(); },
    async embed(texts, kind) {
      const out: Float32Array[] = [];
      for (const text of texts) {
        const { data, dims, mask } = await encode((kind === "query" ? queryPrefix : passagePrefix) + text);
        if (dims.length !== 3 || dims[2] !== dimensions) throw new Error(`model trả chiều ${dims.join("×")}`);
        out.push(meanPool(data, mask, dimensions));
      }
      return out;
    },
    ...(score && {
      async rerank(question: string, passages: string[]) {
        const out: number[] = [];
        for (const passage of passages) out.push((await score(question, passage)).data[0]);
        return out;
      },
    }),
  };
}
