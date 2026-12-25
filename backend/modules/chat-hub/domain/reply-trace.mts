// Mô tả lượt trả lời của bot cho AI Inspector: chỉ đọc dữ liệu đã có, không đổi gì trong body gửi đi.
import type { ExternalDataRecord, HistoryRecord, RetrievalChunk } from "../../../../shared/ai-inspector.js";
import type { SegmentInput } from "../../../infrastructure/ai-trace/index.js";
import type { Passage } from "./knowledge-base.mjs";

export const STOCK_SOURCE = "Kho hàng";
export const PERSONA_SOURCE = "chat-hub.config.persona";

/** Prompt hệ thống do máy chủ RevidAPI ghép: chỉ ghi là có, không bịa nội dung. */
export const SERVER_PROMPT: SegmentInput = {
  role: "system", category: "system", sourceType: "revidapi.server-prompt", content: "",
  metadata: { observable: false, note: "Máy chủ RevidAPI tự ghép prompt hệ thống; ChannelCue không quan sát được." },
};

export interface ExcludedPassage extends Passage { reason: string }

const passageSegment = (p: Passage, reason?: string): SegmentInput => ({
  role: null,
  category: p.source === STOCK_SOURCE ? "external_data" : "rag",
  sourceType: p.source === STOCK_SOURCE ? "chat-hub.erp.products" : "chat-hub.knowledge.passage",
  sourceReference: p.source, content: p.text, included: !reason, exclusionReason: reason ?? null,
});

export interface ReplySegmentInput {
  linkedText: string; maxChars: number; images: number; passages: Passage[]; excluded: ExcludedPassage[];
  persona: string; profile: string; profileLength: number;
  history: unknown; historyLengths: number[]; memory: unknown; senderName?: string | null;
}

/** Theo đúng thứ tự trường trong body: cau, anh, doan, vai_tro, lich_su, ten_nguoi, ghi_nho. */
export function replySegments(t: ReplySegmentInput): SegmentInput[] {
  const history = Array.isArray(t.history) ? (t.history as { role: string; content: string }[]) : [];
  const memory = t.memory && typeof t.memory === "object" && Object.keys(t.memory).length ? JSON.stringify(t.memory) : "";
  return [
    SERVER_PROMPT,
    {
      role: "user", category: "user_message", sourceType: "chat-hub.message", content: t.linkedText.slice(0, t.maxChars),
      truncated: t.linkedText.length > t.maxChars, originalLength: t.linkedText.length,
    },
    ...(t.images ? [{ role: "user", category: "user_message" as const, sourceType: "chat-hub.message.images", content: "", metadata: { images: t.images } }] : []),
    ...t.passages.map((p) => passageSegment(p)),
    ...t.excluded.map((p) => passageSegment(p, p.reason)),
    { role: null, category: "persona", sourceType: PERSONA_SOURCE, content: t.persona },
    ...(t.profile ? [{
      role: null, category: "business_rule" as const, sourceType: "chat-hub.config.businessProfile", content: t.profile,
      truncated: t.profileLength > t.profile.length, originalLength: t.profileLength,
    }] : []),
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

export interface StockProduct { ma?: unknown; ten?: unknown; giaBan?: unknown; ton?: unknown; dvt?: unknown }

export function stockRecord(found: { text: string; _sp: StockProduct[] } | null | undefined, durationMs: number, error: string | null = null): ExternalDataRecord {
  const records = found?._sp.map(({ ma, ten, giaBan, ton, dvt }) => ({ ma, ten, giaBan, ton, dvt })) ?? [];
  return {
    source: STOCK_SOURCE, operation: "findProducts", at: Date.now(), mode: "live", lastSyncedAt: null,
    recordCount: error ? null : records.length, records, fields: ["ma", "ten", "giaBan", "ton", "dvt"], includedText: found?.text ?? null,
    durationMs, status: error ? "error" : found ? "ok" : "empty", error, tokenCount: null,
  };
}

const ROLES: Record<string, HistoryRecord["role"]> = { khach: "customer", bot: "bot", nhan_vien: "staff" };

/** `rows` cũ → mới, tin cuối là tin đang trả lời (không gửi trong lịch sử). */
export function historyRecords(rows: { role: string; text: string; sent_at: number }[], maxMessages: number, maxChars: number): HistoryRecord[] {
  return rows.map((row, i): HistoryRecord => {
    const current = i === rows.length - 1;
    const old = i < rows.length - 1 - maxMessages;
    return {
      role: ROLES[row.role] ?? "system", text: row.text, sentAt: Number(row.sent_at) || null, included: !current && !old,
      exclusionReason: current ? "tin đang trả lời, đã nằm trong câu hỏi" : old ? `quá ${maxMessages} tin gần nhất` : null,
      truncated: !current && !old && row.text.length > maxChars,
    };
  });
}
