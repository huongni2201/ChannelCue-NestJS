import { buildPrompt, keepsFacts, rewriteProblem } from "./prompt.js";
import { RateLimitError, type RewriteJob, type RewriteOutcome } from "./types.js";
import type { Provider } from "./settings.js";
import { askWebChat } from "./run.js";
import { moneyIn } from "../../../../../shared/money.js";
import { tourPostProblem } from "../../../chat-hub/public-api.mjs";

interface RewriteOptions {
  previous?: Record<string, { status?: string; text?: string }>;
  ask?: (prompt: string) => Promise<string>;
  shouldStop?: () => boolean;
  /** Số lượt gọi AI cùng lúc, mặc định 1. */
  concurrency?: number;
  onResult?: (outcome: RewriteOutcome, provider: Provider | "") => void | Promise<void>;
}

async function askRewrite(prompt: string) {
  return askWebChat(prompt, { purpose: "rewrite", timeoutMs: 180_000, background: true, parallel: true });
}

const MAX_RETRIES = 2;
const SIMILARITY_LIMIT = 0.6;

/** So sánh cụm hai từ, bỏ URL và các số bắt buộc phải giữ. */
function phrases(text: string): Set<string> {
  const words = text.normalize("NFC").toLowerCase()
    .replace(/https?:\/\/\S+|\d[\d.,]*(?:đ|₫)?/gu, " ")
    .match(/[\p{L}\p{M}]+/gu) ?? [];
  if (words.length < 2) return new Set(words);
  return new Set(words.slice(1).map((word, i) => words[i] + " " + word));
}

function dice(a: Set<string>, b: Set<string>): number {
  if (!a.size && !b.size) return 1;
  let shared = 0;
  for (const pair of a) if (b.has(pair)) shared++;
  return 2 * shared / (a.size + b.size);
}

export function rewriteSimilarity(a: string, b: string): number {
  return dice(phrases(a), phrases(b));
}

/** Bản viết lại nêu giá bài gốc không có, hoặc làm lệch bảng giá tour khi bài gốc đang đúng. */
function addsWrongPrice(original: string, reply: string): boolean {
  const known = new Set(moneyIn(original).map((m) => m.value));
  return moneyIn(reply).some((m) => !known.has(m.value)) || (!!tourPostProblem(reply) && !tourPostProblem(original));
}

/** Mỗi luồng lưu xong một nhóm mới nhận nhóm tiếp. Khi dừng, để trống các nhóm chưa chạy. */
export async function rewriteMany(jobs: RewriteJob[], opts: RewriteOptions): Promise<RewriteOutcome[]> {
  const out: RewriteOutcome[] = [];
  const accepted = Object.values(opts.previous ?? {})
    .flatMap(r => r?.status === "ok" && typeof r.text === "string" && r.text.trim() ? [phrases(r.text)] : []);
  const start = accepted.length;
  let next = 0;
  let blocked = "";
  const run = async ({ key, text }: RewriteJob, at: number) => {
    let provider: Provider | "" = "";
    let result: RewriteOutcome;
    let spare: { text: string; pairs: Set<string>; score: number } | null = null;   // bản hợp lệ ít giống nhất
    if (blocked) {
      result = { key, ok: false, error: blocked };
    } else {
      try {
        result = { key, ok: false, error: "bản viết lại quá giống nhóm khác sau 2 lần thử lại" };
        for (let retry = 0; retry <= MAX_RETRIES; retry++) {
          if (retry && opts.shouldStop?.()) return;
          const prompt = buildPrompt(text, start + at, retry);
          provider = "";
          const response = opts.ask ? { text: await opts.ask(prompt), provider: "" as const } : await askRewrite(prompt);
          provider = response.provider;
          const reply = response.text.trim();
          const error = rewriteProblem(text, reply) ||
            (!keepsFacts(text, reply) ? "bản viết lại làm mất link, số điện thoại hoặc giá" : addsWrongPrice(text, reply) ? "bản viết lại ghi giá hoặc ngày khác bài gốc" : "");
          if (error) {
            result = { key, ok: false, error };
            break;
          }
          const pairs = phrases(reply);
          const score = Math.max(0, ...accepted.map(previous => dice(previous, pairs)));
          if (score >= SIMILARITY_LIMIT) {
            if (!spare || score < spare.score) spare = { text: reply, pairs, score };
            continue;
          }
          accepted.push(pairs);
          result = { key, ok: true, text: reply };
          break;
        }
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        if (e instanceof RateLimitError) blocked = error || "AI hết hạn mức";
        result = { key, ok: false, error };
      }
    }
    // Một bản còn hơi giống vẫn tốt hơn việc mọi nhóm lỗi cùng đăng nguyên bài gốc.
    if (!result.ok && spare) {
      accepted.push(spare.pairs);
      result = { key, ok: true, text: spare.text, note: "còn khá giống bản của nhóm khác" };
    }
    out[at] = result;
    await opts.onResult?.(result, provider);
  };
  const worker = async () => {
    while (next < jobs.length && !opts.shouldStop?.()) {
      const at = next++;
      await run(jobs[at], at);
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 1, jobs.length) }, worker));
  return out.filter(Boolean);
}
