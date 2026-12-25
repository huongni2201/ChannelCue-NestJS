import { recordAiUsage } from "../../../infrastructure/ai-usage.js";
import { asError } from "../../../infrastructure/errors.js";
import { http, jsonBody } from "../lib/http.mjs";
import { splitMemoryNote, stripThinking } from "./reply-rules.mjs";

const MAX_AI_INPUT_CHARS = 3800;
interface ModelTurn {
  config: Record<string, any>;
  images: string[];
  senderName?: string | null;
  channel: string;
  memory: unknown;
  history: unknown;
  passages: { source: string; text: string; savedAt?: number }[];
  hasKnowledge: boolean;
  linkedText: string;
}

export async function callReplyApi(config: Record<string, any>, path: string, body: Record<string, any>, timeoutMs: number) {
  const model = String(body.model || config.model || "");
  await recordAiUsage("chat-hub", "RevidAPI", model, "api_calls", 1);
  const r = await http.post(config.apiBaseUrl.replace(/\/$/, "") + "/v1/kenh-chat/" + path, body, {
    headers: { Authorization: "Bearer " + config.apiKey },
    timeout: timeoutMs,
  });
  const j = jsonBody(r);
  if (r.status >= 400) { const e = new Error(j?.error?.message || `HTTP ${r.status}`); throw Object.assign(e, { status: r.status }); }
  const tokens = Number(j?.usage?.prompt_tokens || 0) + Number(j?.usage?.completion_tokens || 0);
  if (j?.usage) await recordAiUsage("chat-hub", "RevidAPI", model, "tokens", tokens);
  return {
    text: stripThinking(j?.choices?.[0]?.message?.content),
    tokens: Number(j?.usage?.prompt_tokens || 0) + Number(j?.usage?.completion_tokens || 0),
  };
}

// Hợp đồng RevidAPI chỉ nhận chữ, nên tên và ngày đi ngay đầu đoạn.
function labelPassage({ source, text, savedAt }: ModelTurn["passages"][number]) {
  const updated = savedAt ? `, cập nhật ${new Date(savedAt).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" })}` : "";
  return `[${source}${updated}] ${text}`;
}

export async function askReplyModel(turn: ModelTurn, callApi: typeof callReplyApi) {
  const { config, images, senderName, channel, memory, history, passages, hasKnowledge, linkedText } = turn;
  const profile = config.businessProfile;
  const brand = profile ? [profile.name, profile.industry, profile.products, profile.tone, profile.avoid].filter(Boolean).join("\n").slice(0, 1200) : "";
  const persona = brand ? String(config.persona || "") + "\nHồ sơ doanh nghiệp:\n" + brand : config.persona;
  const body = (model: string) => ({
    cau: linkedText.slice(0, MAX_AI_INPUT_CHARS), anh: images.length ? images : undefined, doan: passages.map(labelPassage), co_tai_lieu: hasKnowledge, vai_tro: persona, lich_su: history,
    ten_nguoi: senderName || undefined, ghi_nho: memory, kenh: channel, model, max_tokens: Math.max(config.maxOutputTokens || 800, 600),
  });
  // HTTP 200 mà không có chữ nào (trang proxy, {}, chỉ có suy nghĩ hay ghi nhớ) cũng là AI hỏng.
  const ask = async (model: string, timeoutMs: number) => {
    const r = await callApi(config, "tra-loi", body(model), timeoutMs);
    if (!splitMemoryNote(r.text).text) throw new Error("AI trả về câu trống");
    return { ...r, model };
  };
  try {
    return await ask(config.model, (config.timeoutSeconds || 12) * 1000);
  } catch (caught) {
    const e = asError(caught);
    // Quá tải, máy chủ lỗi, mạng, quá hạn thì đáng thử model dự phòng; key sai, hết tiền, yêu cầu sai thì không.
    const transient = !e.status || e.status === 408 || e.status === 429 || e.status >= 500;
    if (!transient || !config.fallbackModel || config.fallbackModel === config.model) throw e;
    return await ask(config.fallbackModel, 30000);
  }
}
