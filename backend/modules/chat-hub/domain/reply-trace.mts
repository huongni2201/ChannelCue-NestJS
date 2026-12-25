// Mô tả lượt trả lời của bot cho AI Inspector: chỉ đọc dữ liệu đã có, không đổi gì trong body gửi đi.
import type { ExternalDataRecord, HistoryRecord, RetrievalChunk } from "../../../../shared/ai-inspector.js";
import type { SegmentInput } from "../../../infrastructure/ai-trace/index.js";
import type { Passage } from "./knowledge-base.mjs";

export const STOCK_SOURCE = "Kho hàng";
export const ORDER_SOURCE = "Đơn hàng";
export const PERSONA_SOURCE = "chat-hub.config.persona";
export const LINK_SOURCE = "chat-hub.link";

/** Prompt hệ thống do máy chủ RevidAPI ghép: chỉ ghi là có, không bịa nội dung. */
export const SERVER_PROMPT: SegmentInput = {
  role: "system", category: "system", sourceType: "revidapi.server-prompt", content: "",
  metadata: { observable: false, note: "Máy chủ RevidAPI tự ghép prompt hệ thống; ChannelCue không quan sát được." },
};

export interface ExcludedPassage extends Passage { reason: string }

const ERP_SOURCES: Record<string, string> = { [STOCK_SOURCE]: "chat-hub.erp.products", [ORDER_SOURCE]: "chat-hub.erp.orders" };

const passageSegment = (p: Passage, reason?: string): SegmentInput => ({
  role: null,
  category: ERP_SOURCES[p.source] ? "external_data" : "rag",
  sourceType: ERP_SOURCES[p.source] ?? "chat-hub.knowledge.passage",
  sourceReference: p.source, content: p.text, included: !reason, exclusionReason: reason ?? null,
});

export interface ReplySegmentInput {
  text: string; maxChars: number; linkContext: string; images: number; passages: Passage[]; excluded: ExcludedPassage[];
  persona: string; defaultPersona: string; dataRules: string; profile: string;
  history: unknown; historyLengths: number[]; memory: unknown; senderName?: string | null;
}

/** Theo đúng thứ tự trường trong body: cau, anh, doan, vai_tro, lich_su, ten_nguoi, ghi_nho. */
export function replySegments(t: ReplySegmentInput): SegmentInput[] {
  const history = Array.isArray(t.history) ? (t.history as { role: string; content: string }[]) : [];
  const memory = t.memory && typeof t.memory === "object" && Object.keys(t.memory).length ? JSON.stringify(t.memory) : "";
  return [
    SERVER_PROMPT,
    {
      role: "user", category: "user_message", sourceType: "chat-hub.message", content: t.text.slice(0, t.maxChars),
      truncated: t.text.length > t.maxChars, originalLength: t.text.length,
    },
    ...(t.images ? [{ role: "user", category: "user_message" as const, sourceType: "chat-hub.message.images", content: "", metadata: { images: t.images } }] : []),
    ...t.passages.map((p) => passageSegment(p)),
    ...t.excluded.map((p) => passageSegment(p, p.reason)),
    ...(t.linkContext ? [{
      role: null, category: "external_data" as const, sourceType: LINK_SOURCE, content: t.linkContext.slice(0, t.maxChars),
      truncated: t.linkContext.length > t.maxChars, originalLength: t.linkContext.length,
    }] : []),
    t.persona
      ? { role: null, category: "persona", sourceType: PERSONA_SOURCE, content: t.persona }
      : { role: null, category: "default_instruction", sourceType: "chat-hub.default-persona", content: t.defaultPersona },
    ...(t.dataRules ? [{ role: null, category: "default_instruction" as const, sourceType: "chat-hub.data-rules", content: t.dataRules }] : []),
    ...(t.profile ? [{ role: null, category: "business_rule" as const, sourceType: "chat-hub.config.businessProfile", content: t.profile }] : []),
    ...history.map((h, i): SegmentInput => ({
      role: h.role, category: "history", sourceType: "chat-hub.history", content: h.content,
      truncated: (t.historyLengths[i] ?? 0) > h.content.length, originalLength: t.historyLengths[i] ?? h.content.length,
    })),
    ...(t.senderName ? [{ role: null, category: "customer_profile" as const, sourceType: "chat-hub.sender_name", content: t.senderName }] : []),
    ...(memory ? [{ role: null, category: "memory" as const, sourceType: "chat-hub.customer_memory", content: memory }] : []),
  ];
}

/** Mọi đoạn đã tìm được và số phận của chúng. Công cụ tìm không trả điểm nên để trống. */
export function retrievalChunks(found: Passage[], used: Passage[]): RetrievalChunk[] {
  const kept = new Set(used.map((p) => p.source + "\n" + p.text));
  return found.map((p, i) => {
    const included = p.strong !== false && kept.has(p.source + "\n" + p.text);
    return {
      source: p.source, chunkId: null, content: p.text, score: null, scoreType: null, rank: i + 1, strong: p.strong !== false,
      included, exclusionReason: included ? null : p.strong === false ? "đoạn yếu, không đủ để tự gửi" : "vượt số đoạn tối đa sau khi thêm Kho",
      tokenCount: null, truncated: false,
    };
  });
}

export interface StockProduct { code?: unknown; name?: unknown; salePrice?: unknown; stock?: unknown; unit?: unknown }

export function stockRecord(found: { text: string; _sp: StockProduct[] } | null | undefined, durationMs: number, error: string | null = null): ExternalDataRecord {
  const records = found?._sp.map(({ code, name, salePrice, stock, unit }) => ({ code, name, salePrice, stock, unit })) ?? [];
  return {
    source: STOCK_SOURCE, operation: "findProducts", at: Date.now(), mode: "live", lastSyncedAt: null,
    recordCount: error ? null : records.length, records, fields: ["code", "name", "salePrice", "stock", "unit"], includedText: found?.text ?? null,
    durationMs, status: error ? "error" : found ? "ok" : "empty", error, tokenCount: null,
  };
}

const ROLES: Record<string, HistoryRecord["role"]> = { customer: "customer", bot: "bot", staff: "staff" };

/** Tra đơn của đúng cuộc này (chỉ gọi khi có đơn). */
export function orderRecord(lines: string[]): ExternalDataRecord {
  return {
    source: ORDER_SOURCE, operation: "chatOrders", at: Date.now(), mode: "live", lastSyncedAt: null,
    recordCount: lines.length, records: lines.map((order) => ({ order })), fields: ["order"], includedText: lines.join("\n"),
    durationMs: null, status: "ok", error: null, tokenCount: null,
  };
}

/** `rows` cũ → mới. `sent` = tin đã gửi làm lịch sử, `current` = cụm tin đang trả lời. */
export function historyRecords(rows: { id: number; role: string; text: string; sent_at: number }[], sent: Set<number>, current: Set<number>, maxMessages: number, maxChars: number): HistoryRecord[] {
  const lastCurrent = Math.max(0, ...current);
  return rows.map((row): HistoryRecord => {
    const id = Number(row.id), included = sent.has(id);
    return {
      role: ROLES[row.role] ?? "system", text: row.text, sentAt: Number(row.sent_at) || null, included,
      exclusionReason: included ? null : current.has(id) ? "tin đang trả lời, đã nằm trong câu hỏi"
        : lastCurrent && id > lastCurrent && row.role === "customer" ? "tin tới sau, lượt sau trả lời" : `quá ${maxMessages} tin gần nhất`,
      truncated: included && row.text.length > maxChars,
    };
  });
}
