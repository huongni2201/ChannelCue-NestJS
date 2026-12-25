// "Xem trước Prompt" và Playground của bot Kênh Chat: dựng bằng đúng hàm của lượt thật.
// Không gọi AI (trừ live), không ghi hộp thư/bộ nhớ, không gửi tin.
import type { PlaygroundDraft } from "../../../../shared/ai-inspector.js";
import type { PromptOwner, PromptPreview } from "../../../infrastructure/ai-trace/index.js";
import { MAX_PASSAGES, type Passage } from "./knowledge-base.mjs";
import { REPLY_LIMITS, searchQueryFor, type ReplyEngine } from "./reply-engine.mjs";
import { askReplyModel, buildReplyBody, buildReplySegments } from "./reply-model.mjs";
import { findQuickAnswer } from "./reply-rules.mjs";
import { ORDER_SOURCE, PERSONA_SOURCE, STOCK_SOURCE, type ExcludedPassage } from "./reply-trace.mjs";

const TOO_MANY = "vượt số đoạn tối đa";

/** `draft.passages` có mặt (kể cả rỗng) thì dùng đúng nó; không có thì tra kho và tài liệu trên máy. */
async function passagesFor(engine: ReplyEngine, draft: Partial<PlaygroundDraft>, query: string) {
  if (draft.passages) {
    // Đoạn Kho và Đơn hàng đã tự có nhãn, như lượt thật.
    const on: Passage[] = draft.passages.filter((p) => p.enabled).map((p) => ({ source: p.source, text: p.text, strong: true, labelled: p.source === STOCK_SOURCE || p.source === ORDER_SOURCE }));
    const excluded: ExcludedPassage[] = [
      ...on.slice(MAX_PASSAGES).map((p) => ({ ...p, reason: TOO_MANY })),
      ...draft.passages.filter((p) => !p.enabled).map((p) => ({ source: p.source, text: p.text, strong: true, reason: "đã tắt trong bản nháp" })),
    ];
    return { passages: on.slice(0, MAX_PASSAGES), excluded };
  }
  const documents = query ? await engine.knowledgeBase.search(query) : [];
  const product = query ? await engine.erp?.findProducts(query) : undefined;
  const found: Passage[] = product ? [{ source: product.source, text: product.text, labelled: true, strong: true }, ...documents] : documents;
  const top = product ? found.slice(0, 4) : found;
  const passages = top.filter((p) => p.strong !== false);
  const excluded = found.filter((p) => !passages.includes(p)).map((p) => ({ ...p, reason: p.strong === false ? "đoạn yếu, không đủ để tự gửi" : TOO_MANY }));
  return { passages, excluded };
}

async function replyTurn(engine: ReplyEngine, draft: Partial<PlaygroundDraft>) {
  const saved = engine.getConfig();
  const config: Record<string, any> = {
    ...saved,
    ...(draft.persona !== undefined && { persona: draft.persona }),
    ...(draft.businessProfile !== undefined && { businessProfile: draft.businessProfile }),
    ...(draft.model && { model: draft.model }),
    ...(draft.maxTokens && { maxOutputTokens: draft.maxTokens }),
  };
  const message = draft.message ?? "";
  const limit = draft.historyLimit ?? REPLY_LIMITS.history;
  const recent = limit ? (draft.history ?? []).slice(-limit) : [];
  const history = recent.map((h) => ({ role: h.role, content: h.content.slice(0, REPLY_LIMITS.charsPerMessage) }));
  const previous = [...recent].reverse().find((h) => h.role === "user")?.content ?? "";
  const { incomingText, searchText } = searchQueryFor(message, previous);
  const matched = await passagesFor(engine, draft, searchText);
  const documents = await engine.knowledgeBase.list();
  // Kèm ngày lưu như lượt thật, để nhãn [TÀI LIỆU] giống hệt.
  const passages = matched.passages.map((p) => ({ ...p, savedAt: documents.find((d) => d.name === p.source)?.saved_at }));
  const { excluded } = matched;
  const hasKnowledge = documents.length > 0 || ((await engine.erp?.listProducts())?.length || 0) > 0;

  const notes = ["Prompt hệ thống do máy chủ RevidAPI ghép, không quan sát được.", "Bản xem trước không đọc nội dung link, không gửi ảnh và không kèm đơn hàng của khách."];
  if (draft.passages && !draft.passages.length) notes.push("Bản nháp không có đoạn tài liệu nào (không tự tra kho).");
  if (limit > REPLY_LIMITS.history) notes.push(`Lượt thật chỉ gửi ${REPLY_LIMITS.history} tin lịch sử gần nhất.`);
  if (findQuickAnswer(config.quickReplies ?? [], message)) notes.push("Lượt thật sẽ trả bằng câu hỏi nhanh soạn sẵn, không gọi AI.");
  const needsSource = REPLY_LIMITS.needsSource(incomingText);
  if (!passages.length && (needsSource || (hasKnowledge && REPLY_LIMITS.question.test(incomingText)))) {
    notes.push("Không có đoạn tài liệu khớp: lượt thật có thể không gọi AI mà báo khách chờ và hỏi chủ shop.");
  }
  const turn = {
    config, images: [], senderName: draft.senderName || undefined, channel: draft.channel || "web", memory: draft.memory ?? {}, history,
    historyLengths: recent.map((h) => h.content.length), passages, excluded, hasKnowledge, text: message, linkContext: "",
  };
  return { turn, notes };
}

export async function previewReply(engine: ReplyEngine, draft: Partial<PlaygroundDraft>): Promise<PromptPreview> {
  const { turn, notes } = await replyTurn(engine, draft);
  return { request: buildReplyBody(turn, turn.config.model), segments: buildReplySegments(turn), notes, provider: "RevidAPI", model: String(turn.config.model || "") };
}

export function chatPersonaOwner(engine: ReplyEngine, patchConfig: (patch: Record<string, unknown>) => void): PromptOwner {
  return {
    id: "chat-hub.persona", label: "Chỉ dẫn bot Kênh Chat", botId: "chat-hub", maxLength: 3000, sourceType: PERSONA_SOURCE,
    description: "Ô \"Bot là ai, xưng hô thế nào\" trong Cách trả lời. Prompt hệ thống còn lại do máy chủ RevidAPI ghép và không sửa được ở đây.",
    read: () => String(engine.getConfig().persona || ""),
    write: (content) => patchConfig({ persona: content }),
    defaults: () => {
      const config = engine.getConfig();
      const profile = config.businessProfile && Object.fromEntries(Object.entries(config.businessProfile as Record<string, unknown>)
        .map(([k, v]) => [k, Array.isArray(v) ? v.join("|") : typeof v === "string" ? v : ""]).filter(([, v]) => v));
      return {
        persona: String(config.persona || ""), businessProfile: profile || null, model: String(config.model || ""),
        maxTokens: Number(config.maxOutputTokens) || 800, historyLimit: REPLY_LIMITS.history,
      };
    },
    preview: (draft) => previewReply(engine, draft),
    async live(draft) {
      const { turn, notes } = await replyTurn(engine, draft);
      const answer = await askReplyModel(turn, (...args) => engine.callApi(...args));
      return {
        request: buildReplyBody(turn, turn.config.model), segments: buildReplySegments(turn), notes, provider: "RevidAPI",
        model: String(turn.config.model || ""), response: answer.text, inputTokens: null, outputTokens: null,
      };
    },
  };
}
