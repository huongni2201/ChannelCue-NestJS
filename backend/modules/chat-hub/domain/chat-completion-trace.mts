import type { CallOutcome } from "../../../infrastructure/ai-trace/index.js";

/** Đọc phản hồi dạng /v1/chat/completions cho AI Inspector. */
export function describeChatCompletion(j: any): CallOutcome {
  return {
    response: j, parsed: j?.choices?.[0]?.message?.content ?? null, finishReason: j?.choices?.[0]?.finish_reason ?? null, model: j?.model ?? null,
    usage: j?.usage ? { inputTokens: j.usage.prompt_tokens ?? null, outputTokens: j.usage.completion_tokens ?? null, totalTokens: j.usage.total_tokens ?? null } : null,
  };
}
