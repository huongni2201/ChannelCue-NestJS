import { recordAiUsage } from "../../../infrastructure/ai-usage.js";
import { asError } from "../../../infrastructure/errors.js";
import { http, jsonBody } from "../lib/http.mjs";
import { stripThinking } from "./reply-rules.mjs";
import { recordCall, type SegmentInput } from "../../../infrastructure/ai-trace/index.js";
import { replySegments, SERVER_PROMPT, type ExcludedPassage } from "./reply-trace.mjs";

const MAX_AI_INPUT_CHARS = 3800;
interface ModelTurn {
  config: Record<string, any>;
  images: string[];
  senderName?: string | null;
  channel: string;
  memory: unknown;
  history: unknown;
  passages: { source: string; text: string; strong?: boolean }[];
  hasKnowledge: boolean;
  linkedText: string;
  /** Chỉ để AI Inspector mô tả lượt này. */
  excluded?: ExcludedPassage[];
  historyLengths?: number[];
}

export async function callReplyApi(config: Record<string, any>, path: string, body: Record<string, any>, timeoutMs: number, segments?: () => SegmentInput[]) {
  const model = String(body.model || config.model || "");
  await recordAiUsage("chat-hub", "RevidAPI", model, "api_calls", 1);
  const j = await recordCall<any>({
    botId: "chat-hub", source: "chat-hub.reply", purpose: path, provider: "RevidAPI", model, captureBoundary: "revidapi-kenh-chat-body",
    request: () => body,
    parameters: { maxTokens: body.max_tokens ?? null, timeoutMs },
    segments: segments ?? (() => [SERVER_PROMPT, { role: "user", category: "user_message", sourceType: "chat-hub.message", content: String(body.cau ?? "") }]),
    describe: (answer) => ({
      response: answer, parsed: stripThinking(answer?.choices?.[0]?.message?.content),
      finishReason: answer?.choices?.[0]?.finish_reason ?? null, model: answer?.model ?? null,
      usage: answer?.usage ? {
        inputTokens: answer.usage.prompt_tokens ?? null, outputTokens: answer.usage.completion_tokens ?? null,
        cachedTokens: answer.usage.prompt_tokens_details?.cached_tokens ?? null, totalTokens: answer.usage.total_tokens ?? null,
      } : null,
    }),
  }, async () => {
    const r = await http.post(config.apiBaseUrl.replace(/\/$/, "") + "/v1/kenh-chat/" + path, body, {
      headers: { Authorization: "Bearer " + config.apiKey },
      timeout: timeoutMs,
    });
    const parsed = jsonBody(r);
    if (r.status >= 400) { const e = new Error(parsed?.error?.message || `HTTP ${r.status}`); throw Object.assign(e, { status: r.status }); }
    return parsed;
  });
  const tokens = Number(j?.usage?.prompt_tokens || 0) + Number(j?.usage?.completion_tokens || 0);
  if (j?.usage) await recordAiUsage("chat-hub", "RevidAPI", model, "tokens", tokens);
  return {
    text: stripThinking(j?.choices?.[0]?.message?.content),
    tokens: Number(j?.usage?.prompt_tokens || 0) + Number(j?.usage?.completion_tokens || 0),
  };
}

function brandText(profile: Record<string, unknown> | null | undefined) {
  return profile ? [profile.name, profile.industry, profile.products, profile.tone, profile.avoid].filter(Boolean).join("\n") : "";
}

/** Body /v1/kenh-chat/tra-loi. Dùng chung cho lượt thật và Xem trước Prompt: không dựng lại ở chỗ khác. */
export function buildReplyBody(turn: ModelTurn, model: string) {
  const { config, images, senderName, channel, memory, history, passages, hasKnowledge, linkedText } = turn;
  const brand = brandText(config.businessProfile).slice(0, 1200);
  const persona = brand ? String(config.persona || "") + "\nHồ sơ doanh nghiệp:\n" + brand : config.persona;
  return {
    cau: linkedText.slice(0, MAX_AI_INPUT_CHARS), anh: images.length ? images : undefined, doan: passages.map((d) => d.text), co_tai_lieu: hasKnowledge, vai_tro: persona, lich_su: history,
    ten_nguoi: senderName || undefined, ghi_nho: memory, kenh: channel, model, max_tokens: Math.max(config.maxOutputTokens || 800, 600),
  };
}

export function buildReplySegments(turn: ModelTurn) {
  const full = brandText(turn.config.businessProfile);
  return replySegments({
    linkedText: turn.linkedText, maxChars: MAX_AI_INPUT_CHARS, images: turn.images.length, passages: turn.passages, excluded: turn.excluded ?? [],
    persona: String(turn.config.persona || ""), profile: full.slice(0, 1200), profileLength: full.length,
    history: turn.history, historyLengths: turn.historyLengths ?? [], memory: turn.memory, senderName: turn.senderName,
  });
}

export async function askReplyModel(turn: ModelTurn, callApi: typeof callReplyApi) {
  const { config } = turn;
  const segments = () => buildReplySegments(turn);
  try {
    return await callApi(config, "tra-loi", buildReplyBody(turn, config.model), (config.timeoutSeconds || 12) * 1000, segments);
  } catch (caught) {
    const e = asError(caught);
    if (e.status || !config.fallbackModel || config.fallbackModel === config.model) throw e;
    return await callApi(config, "tra-loi", buildReplyBody(turn, config.fallbackModel), 30000, segments);
  }
}
