// Đường gọi thật của ba AI. Kiểm điều kiện trước mỗi lượt; chưa đủ thì không gửi gì.
import { recordCall } from "../../infrastructure/ai-trace/index.js";
import { getDb } from "../../infrastructure/store.js";
import { askWebChat } from "../social/public-api.js";
import { askClaude, claudeStatus } from "./claude-cli.js";
import { askCodex, codexStatus } from "./codex-cli.js";
import { agyStatus, type Gate, NotSentError } from "./connections.js";
import type { ReviewAsk } from "./engine.js";
import { REVIEW_AIS, reviewModel, type ReviewAI } from "../../../shared/content-review.js";

const AGY_TIMEOUT_MS = 180_000;
/** Mức suy nghĩ cao nhất chạy lâu: hết giờ sớm là mất lượt đã tính. */
const DEEP_TIMEOUT_MS = 900_000;
const CLI = {
  chatgpt: { provider: "codex", captureBoundary: "codex-stdin", ask: askCodex, status: codexStatus },
  claude: { provider: "claude", captureBoundary: "claude-stdin", ask: askClaude, status: claudeStatus },
} as const;

const status = async (ai: ReviewAI): Promise<Gate> => (ai === "agy" ? agyStatus() : CLI[ai].status());

export const readyProblem = async (ai: ReviewAI) => (await status(ai)).problem;

/** Trạng thái ba kết nối. Không gửi prompt nào. */
export const connectionStatus = async () =>
  Object.fromEntries(await Promise.all(REVIEW_AIS.map(async (ai) => [ai, await status(ai)] as const))) as Record<ReviewAI, Gate>;

export const liveAsk: ReviewAsk = async (seat, prompt, signal, task) => {
  const [model, effort = ""] = reviewModel(getDb().settings.reviewModels, task, seat.ai).split(":");
  if (seat.ai === "agy") {
    const gate = agyStatus();
    if (!gate.ready) throw new NotSentError(gate.problem);
    // `askWebChat` tự ghi vào AI Inspector.
    return askWebChat(prompt, { purpose: "write", provider: "agy", model, signal, timeoutMs: AGY_TIMEOUT_MS });
  }
  const { provider, captureBoundary, ask } = CLI[seat.ai];
  const timeoutMs = effort === "xhigh" || effort === "max" ? DEEP_TIMEOUT_MS : undefined;
  return recordCall({
    botId: "content-review", source: "content-review", purpose: "review", provider, model, captureBoundary,
    request: () => ({ prompt, ...(effort && { effort }) }),
    segments: () => [{ category: "unknown", role: "user", sourceType: "content-review.prompt", content: prompt }],
    describe: (r: { text: string; tokens: number }) => ({ parsed: r.text, response: r.text, usage: r.tokens ? { totalTokens: r.tokens } : null }),
  }, () => ask(prompt, { model, effort, timeoutMs, signal }));
};
