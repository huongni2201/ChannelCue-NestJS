import crypto from "node:crypto";
import { asError } from "../../../infrastructure/errors.js";
import { stripDiacritics } from "../lib/text.mjs";
import { callReplyApi, askReplyModel } from "./reply-model.mjs";
import { historyRecords, retrievalChunks, stockRecord, orderRecord, ORDER_SOURCE, type ExcludedPassage } from "./reply-trace.mjs";
import { MAX_PASSAGES, type Passage } from "./knowledge-base.mjs";
import {
  addExternal, addNote, addRetrieval, captureEnabled, setMemory, setOutcome, span, withTrace, type SegmentInput,
} from "../../../infrastructure/ai-trace/index.js";
import type { TraceOutcome } from "../../../../shared/ai-inspector.js";
import { parseTaskCommand } from "./owner-report.mjs";
import { expandLinks, imageDataUri } from "../lib/web-content.mjs";
import { DEFAULT_HOLD_REPLY, GROUP_HOLD_REPLY, NO_OWNER_HOLD_REPLY, extractCustomerFacts, findQuickAnswer, isTruncatedAnswer, isWithinHours, otherFieldPage, silencedByConfig, splitMemoryNote } from "./reply-rules.mjs";
export { isTruncatedAnswer, stripThinking } from "./reply-rules.mjs";

/** Chữ dùng để tìm tài liệu: câu cụt thì ghép tin khách nhắn trước đó. Xem trước Prompt dùng chung. */
export function searchQueryFor(text: string, previous: string) {
  const incomingText = text.replace(/https?:\/\/\S+/g, " ").trim().slice(0, MAX_SEARCH_CHARS) || text.slice(0, MAX_SEARCH_CHARS);
  const searchText = isTruncatedAnswer(incomingText) && previous ? `${previous.replace(/https?:\/\/\S+|\[\d ảnh\]/g, " ").slice(0, 300)} ${incomingText}` : incomingText;
  return { incomingText, searchText };
}

/** Một tin trước, có nhãn người gửi như AI thấy (chưa cắt). */
const historyText = (t: { role: string; text: string; source?: string | null }) =>
  (t.role === "staff" ? "[Nhân viên] " : t.source === "drip" ? "[Tin nhắc tự động] " : "") + t.text;

const MAX_HISTORY = 6;

const MAX_CHARS_PER_MESSAGE = 500;

const MAX_SEARCH_CHARS = 1500;
   // phần dùng để tìm tài liệu
const MAX_IMAGES_PER_MESSAGE = 2;

const REPLY_QUIET_MS = 3000;
           // khách ngừng gõ chừng này mới trả lời
const RECENT_IMAGE_MS = 120_000;
         // ảnh vừa gửi gắn vào câu hỏi ngay sau
const SEEN_MESSAGE_MS = 600_000;

// Giá, giao hàng, bảo hành, khuyến mãi, tồn kho: không có nguồn thì tuyệt đối không để AI đoán.
// Ghép ranh giới chữ quanh từng nhóm cụm; chạy trên chữ gốc nên "già", "giả" không khớp "gia".
const words = (body: string) => new RegExp(`(?<!\\p{L})(?:${body})(?!\\p{L})`, "imu");
const NEEDS_SOURCE = words("giá|bao nhiêu|nhiêu tiền|phí|ship|freeship|phiship|giao hàng|bảo hành|đổi trả|hoàn tiền|khuyến mãi|giảm giá|còn hàng|hết hàng|còn (?:size|sz)");
// Cụm không dấu đủ rõ nghĩa để bắt ở mọi tin. "bn" sau lời chào là "bạn", không phải "bao nhiêu".
const NEEDS_SOURCE_PHRASE = words("bao nhieu|bnhiu|bnhieu|nhiu tien|bao tien|phi ship|giao hang|bao hanh|doi tra|hoan tien|khuyen mai|giam gia|con hang|het hang|con (?:size|sz)|(?<!(?:danh|phu) )gia (?:sao|bao|nhiu|ca|the nao)|(?:ib|bao|xin|hoi) gia|(?<!(?:cảm ơn|cam on|chào|chao|ok|hi|dạ|da) )bn (?:tien|tiền|vay|vậy|shop|a|ạ|e|z|mot|\\d)");
// Một tiếng "gia"/"phi"/"bn" chỉ xét khi cả tin không dấu: tin có dấu mà viết thế là chữ khác (Gia Lai, phụ gia, phi lê).
const NEEDS_SOURCE_SINGLE = words("(?<!(?:tham|quoc|chuyen|danh|phu|me|ba|ong|nguoi|tuoi) )gia(?! (?:dinh|cong|truyen|lai|lam|han|vi|su|nhap|tri)(?!\\p{L}))|(?<!(?:hanh|ro) )phi(?! (?:cong|le|thuong)(?!\\p{L}))|(?<!(?:cam on|chao|ok|hi|da|shop) )bn(?=\\s*(?:\\?|$))");
const needsSourceFor = (text: string) => {
  const t = text.normalize("NFC");
  return NEEDS_SOURCE.test(t) || NEEDS_SOURCE_PHRASE.test(t) || (!/\p{M}|đ/iu.test(t.normalize("NFD")) && NEEDS_SOURCE_SINGLE.test(t));
};
const GREETING = /^(?:(?:chao|xin chao|hi|hello|alo|cam on|thanks|tks|ok|oke|da|vang)(?: (?:shop|ad|admin|ban|a|em|anh|chi|nhe|nha))*|(?:shop|ad) oi)$/;
const isGreeting = (text: string) => GREETING.test(stripDiacritics(text.toLowerCase()).replace(/[^a-z]+/g, " ").trim());
const CANCEL_INTENT = /(?<!\p{L})(?:(?:huỷ|hủy|huy)\s+(?:cái\s+)?(?:đơn|don)|không (?:lấy|mua|đặt) nữa)(?!\p{L})/iu;
const CANCEL_LINE = "[ĐƠN HÀNG] Khách muốn huỷ đơn: đơn CHƯA được huỷ, chỉ nhân viên huỷ được. Nói đã ghi nhận và nhân viên sẽ xác nhận.";

const ADMITS_UNKNOWN = /chưa có thông tin|không có thông tin|chưa rõ|để em (?:kiểm tra|báo)/iu;

const QUESTION_PATTERN = /\?|(?<!\p{L})(?:không|ko|k|chưa|gì|nào|sao|bao nhiêu|bao lâu|mấy|đâu|có .+ ko)(?!\p{L})/iu;

export const REPLY_LIMITS = { history: MAX_HISTORY, charsPerMessage: MAX_CHARS_PER_MESSAGE, needsSource: needsSourceFor, question: QUESTION_PATTERN };

/** Cho khung thử bot: vì sao bot im hoặc không trả lời thật, và những đoạn đã dùng. */
export type ReplyTrace = { reason?: string; passages?: { source: string; text: string }[]; key?: string; outcome?: string; model?: string };

export class ReplyEngine {
  readonly getConfig: () => Record<string, any>;
  readonly patchConfig: (patch: Record<string, unknown>) => void;
  readonly knowledgeBase: import("./knowledge-base.mjs").KnowledgeBase;
  readonly inbox: import("../domain/inbox.mjs").Inbox;
  readonly logEvent: (event: Record<string, unknown>) => void;
  readonly tickets: ReturnType<typeof import("./tickets.mjs").openTickets>;
  erp!: import("./erp.mjs").Erp;
  sendVia: ((channel: string, id: string, text: string, kind?: string, byStaff?: boolean) => Promise<unknown>) | null;
  apiError: string;
  seenMessages: Map<string, number>;
  quietMs = REPLY_QUIET_MS;
  isPaused: () => boolean = () => false;   // bootstrap gắn công tắc "Dừng khẩn cấp"
  private readonly bursts = new Map<string, { texts: string[]; images: string[]; ids: number[]; since: number; seq: number }>();
  private readonly afterHoursSent = new Map<string, number>();
  private readonly answering = new Map<string, Promise<unknown>>();
  recentImages: Map<string, { images: string[], at: number }>;

  constructor({ getConfig, patchConfig, knowledgeBase, inbox, logEvent, tickets }: Pick<ReplyEngine, "getConfig" | "patchConfig" | "knowledgeBase" | "inbox" | "logEvent" | "tickets">) {
    this.getConfig = getConfig;
    this.patchConfig = patchConfig;
    this.knowledgeBase = knowledgeBase;
    this.inbox = inbox;
    this.logEvent = logEvent;
    this.tickets = tickets;
    this.sendVia = null;          // (channel, contactId, text, kind) => Promise — bootstrap gắn, để gửi tin cho chủ/khách
    this.apiError = "";           // lỗi gần nhất từ RevidAPI (key không thuộc gói Pro…), bảng trạng thái hiển thị
    this.seenMessages = new Map();     // chống xử lý trùng một tin (webhook gửi lại)
    this.recentImages = new Map();   // khoá cuộc -> { images, at }
  }

  isDuplicate(messageId?: string) {
    if (!messageId) return false;
    const now = Date.now();
    for (const [k, t] of this.seenMessages) if (now - t > SEEN_MESSAGE_MS) this.seenMessages.delete(k);
    if (this.seenMessages.has(messageId)) return true;
    this.seenMessages.set(messageId, now);
    return false;
  }

  // Mọi lượt AI đi qua /v1/kenh-chat/* của RevidAPI: cách dựng prompt, chống bịa, mở rộng
  // từ khoá nằm trên máy chủ RevidAPI. Máy này chỉ gửi tin nhắn + vài đoạn tài liệu đã tìm sẵn.
  async callApi(config: Record<string, any>, path: string, body: Record<string, any>, timeoutMs: number, segments?: () => SegmentInput[]) {
    return callReplyApi(config, path, body, timeoutMs, segments);
  }

  // Tìm đoạn tài liệu; ít kết quả thì nhờ máy chủ viết thêm từ khoá đồng nghĩa rồi tìm lại.
  async searchDocuments(config: Record<string, any>, question: string, originalQuery: string | null = null): Promise<{ passages: Passage[]; tokens: number; found?: Passage[] }> {
    const startedAt = Date.now();
    let passages: Passage[] = await this.knowledgeBase.search(question);
    // Giá/tồn thật từ bảng Kho của bảng quản lý — đứng đầu, vì khách hỏi giá nhiều nhất.
    const product = await this.findStock(question);
    let tokens = 0;
    let keywords: string[] = [];
    // Đoạn yếu không được dùng để tự gửi, nên chỉ có đoạn yếu cũng thử mở rộng. Chế độ tìm local không gọi AI.
    const strong = (list: { strong?: boolean }[]) => list.filter((p) => p.strong !== false).length;
    if (!product && !isGreeting(question) && !strong(passages) && !this.knowledgeBase.offline && (await this.knowledgeBase.list()).length) {   // đã có đoạn khớp thì khỏi gọi thêm (nhanh hơn ~3–5 giây)
      try {
        const r = await this.callApi(config, "tu-khoa", { cau: question.slice(0, 300) }, 12000);
        tokens = r.tokens;
        const extraKeywords = r.text.split(/[,\n;]/).map((x) => x.trim()).filter(Boolean).slice(0, 12);
        const expanded = await this.knowledgeBase.search(question, extraKeywords);
        keywords = extraKeywords;
        if (strong(expanded) > strong(passages)) passages = expanded;
      } catch { /* mở rộng hỏng/chậm thì dùng kết quả cũ — không bắt khách chờ */ }
    }
    let found: Passage[] = passages;
    if (product) {
      found = [{ source: product.source, text: product.text, labelled: true, strong: true }, ...passages];
      passages = found.slice(0, 4);
    }
    addRetrieval({
      originalQuery, searchQuery: question, rewrittenKeywords: keywords, method: this.knowledgeBase.offline ? "hybrid" : "fts",
      topK: MAX_PASSAGES, durationMs: Date.now() - startedAt, error: null, chunks: captureEnabled() ? retrievalChunks(found, passages) : [],
    });
    // `found` chỉ có khi khác `passages` (đã chèn Kho rồi cắt bớt).
    return { passages, tokens, ...(found !== passages && { found }) };
  }

  // Tra Kho như cũ (lỗi vẫn ném ra); chỉ thêm việc ghi lại kết quả cho AI Inspector.
  private async findStock(question: string) {
    if (!this.erp) return undefined;
    const startedAt = Date.now();
    try {
      const product = await span("stock", "Đọc Kho", () => this.erp.findProducts(question));
      if (captureEnabled()) addExternal(stockRecord(product, Date.now() - startedAt));
      return product;
    } catch (caught) {
      addExternal(stockRecord(null, Date.now() - startedAt, asError(caught).message));
      throw caught;
    }
  }

  /**
   * Ghi tin của khách vào hộp thư, rồi trả câu trả lời (hoặc null khi không nên trả lời).
   * `contactId` là mã cuộc trong kênh (threadId Zalo, chat_id Telegram, "page:psid" Fanpage…).
   */
  async reply(channel: string, contactId: string, text: string, options: {sentAt?: number; trace?: ReplyTrace; onQueued?: () => void; messageId?: string; senderName?: string | null; conversationName?: string | null; kind?: string; senderId?: string | null; images?: string[]} = {}) {
    const trace = options.trace ?? {};
    const sent = await this.handleIncoming(channel, contactId, text, { ...options, trace });
    // Chỉ tin khách đã vào hộp thư mới có khoá cuộc; lỗi ghi nhật ký không được làm mất câu trả lời.
    if (trace.key) await this.inbox.recordDecision?.({ conversation: trace.key, messageId: options.messageId, outcome: trace.outcome ?? (sent ? "tra-loi" : "im"), reason: trace.reason, sources: trace.passages?.map((p) => p.source), model: trace.model })
      ?.catch((e) => this.logEvent({ channel: channel, error: "Không ghi được nhật ký quyết định: " + asError(e).message }));
    return sent;
  }

  private async handleIncoming(channel: string, contactId: string, text: string, { messageId, senderName, conversationName, kind, senderId, images = [], onQueued, sentAt, trace = {} }: {sentAt?: number; trace?: ReplyTrace; onQueued?: () => void; messageId?: string; senderName?: string | null; conversationName?: string | null; kind?: string; senderId?: string | null; images?: string[]}) {
    const config = this.getConfig();
    text = String(text || "").trim();
    images = (images || []).filter(Boolean).slice(0, MAX_IMAGES_PER_MESSAGE);   // data URI hoặc link https của ảnh khách gửi
    if ((!text && !images.length) || this.isDuplicate(messageId)) return null;   // RAM: hai lượt cùng lúc; DB: gửi lại sau khi mở lại app
    if (messageId && await this.inbox.hasSeen(messageId)) return null;
    const ownerReply = await this.handleOwnerMessage(channel, contactId, text, conversationName || senderName);
    if (ownerReply !== undefined) {
      if (messageId) await this.inbox.markSeen(messageId);
      return ownerReply;
    }

    const sender = senderId ? String(senderId) : senderName;
    const loggedText = [images.length ? `[${images.length} ảnh]` : "", text].filter(Boolean).join(" ");
    let savedId: number | undefined;
    const key = await this.inbox.recordMessage(channel, contactId, { role: "customer", text: (senderName ? `${senderName}: ` : "") + loggedText, name: conversationName, kind, sender, messageId, at: sentAt, onSaved: (id) => { savedId = id; } });
    trace.key = key;

    const blocker = await this.replyBlocker(key);
    if (blocker === "silent") {
      trace.reason = otherFieldPage(key) ? "Page này thuộc lĩnh vực khác hoặc chưa gán lĩnh vực nên bot không trả lời."
        : this.getConfig().enabled ? "Cuộc này đang do người phụ trách hoặc nằm trong danh sách bỏ qua." : "Bot đang tắt.";
      return null;
    }
    if (blocker === "after-hours") {
      trace.outcome = "ngoai-gio";
      trace.reason = `Ngoài giờ hoạt động (${config.activeHours}): ${config.afterHoursReply ? "khách chỉ nhận câu ngoài giờ." : "câu ngoài giờ đang trống nên bot im."}`;
      // Mỗi cuộc một lần trong 6 giờ, không lặp lại câu ngoài giờ cho từng tin.
      if (Date.now() - (this.afterHoursSent.get(key) ?? 0) < 6 * 3600_000) {
        trace.reason = "Ngoài giờ hoạt động: khách đã nhận câu ngoài giờ trong 6 giờ qua.";
        return null;
      }
      this.afterHoursSent.set(key, Date.now());
      return await this.recordBotMessage(key, config.afterHoursReply);
    }
    // Nhóm: mỗi người một cụm và một chỗ nhớ ảnh, không thì SĐT/email của người này vào hồ sơ người kia.
    const from = sender ? `${key}\n${sender}` : key;
    const pending = this.collectBurst(from, text, images, channel === "sandbox" ? 0 : this.quietMs, savedId);
    onQueued?.();
    const burst = await pending;
    if (!burst) { trace.outcome = "gop"; return null; }   // có tin mới hơn: lượt của tin đó trả lời cả cụm
    // Trả lời lần lượt trong một cuộc, để câu sau không vượt câu trước.
    const run = (this.answering.get(key) ?? Promise.resolve()).catch(() => {}).then(async () => {
      if ((await this.replyBlocker(key)) === "silent") return null;   // nhân viên vừa nhận cuộc trong lúc đợi
      return this.respond({ channel, contactId, key, from, config, burst, senderName, conversationName, kind, senderId, trace });
    });
    this.answering.set(key, run);
    return await run.finally(() => { if (this.answering.get(key) === run) this.answering.delete(key); });
  }

  private async respond(args: Record<string, any>) {
    const { channel, key } = args;
    const incomingMessageId = captureEnabled() ? await this.inbox.lastCustomerMessageId(key).catch(() => null) : null;
    return withTrace({ botId: "chat-hub", source: "chat-hub.reply", executionType: "reply", channel, conversationId: key, incomingMessageId }, () => this.runTurn(args));
  }

  // Ghi kết cục của lượt theo câu có thật sự được ghi/gửi hay không.
  private async finishWith(outcome: TraceOutcome, sending: Promise<string | null>) {
    const sent = await span("save_reply", "Ghi tin bot", () => sending);
    setOutcome(sent ? outcome : "silent");
    return sent;
  }

  // Trả độ dài trước khi cắt của từng tin lịch sử đã gửi; kèm ghi bộ nhớ cho AI Inspector.
  private async traceContext(key: string, past: { id: number; role: string; text: string; source?: string | null }[], ids: number[], person: string, memory: Record<string, string>, senderName: string | null | undefined, channel: string) {
    if (!captureEnabled()) return [];
    const lengths = past.map((t) => historyText(t).length);
    try {
      const rows = await this.inbox.recentMessagesForTrace(key, 30);
      const history = historyRecords(rows, new Set(past.map((t) => t.id)), new Set(ids), MAX_HISTORY, MAX_CHARS_PER_MESSAGE);
      setMemory({
        summary: null, customerMemory: memory,
        customerProfile: { "Người gửi": person, "Kênh": channel, ...(senderName ? { "Tên": senderName } : {}) },
        messagesBefore: rows.length, messagesAfter: past.length,
        budget: `${MAX_HISTORY} tin gần nhất, ${MAX_CHARS_PER_MESSAGE} ký tự mỗi tin; không gồm tin đang trả lời`, history,
      });
    } catch { /* ghi nhận lỗi không được làm mất câu trả lời */ }
    return lengths;
  }

  private async runTurn({ channel, contactId, key, from, config, burst, senderName, conversationName, kind, senderId, trace }: Record<string, any>) {
    const text: string = burst.text;
    const images = this.attachRecentImages(from, burst.images);
    const cancelling = CANCEL_INTENT.test(text);
    if (cancelling) await this.flagForStaff(key, "khách muốn huỷ đơn — " + text);

    // Câu hỏi giống câu "hỏi nhanh" đã soạn sẵn → trả ngay, 0 token.
    const quickAnswer = images.length || burst.count > 1 ? null : findQuickAnswer(config.quickReplies, text);
    if (quickAnswer) { trace.outcome = "cau-co-san"; return await this.finishWith("quick_answer", this.recordBotMessage(key, quickAnswer, { tokens: 0, source: "hỏi nhanh" })); }

    const past = await this.pastMessages(key, burst.ids);
    const question = await span("question_prep", "Chuẩn bị câu hỏi", () => this.prepareQuestion(text, images, past));
    const orders = kind === "group" ? [] : (await this.erp?.chatOrders(key).catch(() => [])) ?? [];   // nhóm: không lộ đơn của người khác
    if (orders.length && captureEnabled()) addExternal(orderRecord(orders));
    const orderLines = [...orders.map((o) => "[ĐƠN HÀNG] " + o), ...(cancelling ? [CANCEL_LINE] : [])];
    let searchFailed = false;
    const noResult: { passages: Passage[]; tokens: number; found?: Passage[] } = { passages: [], tokens: 0 };
    const found = question.searchText ? await span("retrieval", "Tìm tài liệu", () => this.searchDocuments(config, question.searchText, question.incomingText)).catch((e) => {
      searchFailed = true;
      addNote("Tìm tài liệu lỗi: " + asError(e).message.slice(0, 200));
      this.logEvent({ channel: channel, conversation: contactId, input: text, error: "Tìm tài liệu: " + asError(e).message });
      return noResult;
    }) : noResult;
    // Kênh Chat tự gửi: bằng chứng yếu không được vào câu trả lời, chỉ có yếu thì coi như thiếu kiến thức.
    const documents = await this.knowledgeBase.list();
    // Kèm ngày lưu để AI biết bản nào mới khi hai tài liệu nói trái nhau.
    const passages: Passage[] = found.passages.filter((p) => p.strong !== false).map((p) => ({ ...p, savedAt: documents.find((d) => d.name === p.source)?.saved_at }));
    trace.passages = passages.map(({ source, text }) => ({ source, text }));
    const excluded: ExcludedPassage[] = (found.found ?? found.passages).filter((p) => !passages.some((used) => used.source === p.source && used.text === p.text))
      .map((p) => ({ ...p, reason: p.strong === false ? "đoạn yếu, không đủ để tự gửi" : "vượt số đoạn tối đa sau khi thêm Kho" }));
    const searchTokens = found.tokens;
    const hasKnowledge = documents.length > 0 || ((await this.erp?.listProducts())?.length || 0) > 0;
    // Tài liệu không có gì: đừng để AI đoán. Hỏi chủ, báo khách chờ.
    const needsSource = needsSourceFor(question.incomingText);
    const aboutOrder = orderLines.length > 0 && /đơn|don/i.test(question.incomingText);
    if (!passages.length && !aboutOrder && (needsSource || (hasKnowledge && QUESTION_PATTERN.test(question.incomingText)))) {
      // Tìm kiếm hỏng thì không kết luận là thiếu tài liệu.
      const told = !searchFailed && await this.reportKnowledgeGap(key, question.incomingText, conversationName || senderName, kind);
      if (told || needsSource) {
        if (!told) await this.flagForStaff(key, question.incomingText);
        trace.outcome = "cau-cho";
        trace.reason = searchFailed ? "Tìm tài liệu bị lỗi nên bot không hỏi AI, chỉ gửi câu chờ." : "Không có đoạn tài liệu đủ khớp nên bot không hỏi AI, chỉ gửi câu chờ.";
        return await this.finishWith("hold", this.recordBotMessage(key, config.waitingReply || (told ? DEFAULT_HOLD_REPLY : kind === "group" ? GROUP_HOLD_REPLY : NO_OWNER_HOLD_REPLY)));
      }
    }
    for (const line of orderLines) passages.push({ source: ORDER_SOURCE, text: line, labelled: true });

    const { person, memory } = await span("memory", "Đọc bộ nhớ khách", () => this.rememberCustomer({ channel, key, senderId, text, displayName: kind === "group" ? senderName : conversationName }));
    const history = this.toHistory(past);
    const historyLengths = await this.traceContext(key, past, burst.ids, person, memory, senderName, channel);
    const turn = { config, channel, contactId, key, text, images, senderName, conversationName, kind, person, memory, history, historyLengths, passages, excluded, searchTokens, hasKnowledge, trace, ...question };
    try {
      return await this.answerWithAi(turn);
    } catch (e) {
      return await this.handleAiFailure(turn, asError(e));
    }
  }

  // null = được trả lời; "silent" = bot im (tắt, Page lĩnh vực khác, nhân viên đang trả tay, đã giao người, nằm trong danh sách bỏ qua); "after-hours" = ngoài giờ làm việc.
  // Luôn đọc cấu hình hiện hành: lưu cấu hình tạo đối tượng mới, bản lấy từ đầu lượt đã cũ.
  async replyBlocker(key: string) {
    const config = this.getConfig();
    if (!config.enabled || (this.isPaused() && !key.startsWith("sandbox:"))) return "silent";   // "thu" = khung thử bot, không gửi cho ai
    if (otherFieldPage(key)) return "silent";
    if (await this.inbox.isTakenOver(key)) return "silent";           // nhân viên đang trả lời tay
    const assignee = config.botSilentWhenAssigned ? (await this.inbox.getConversation(key))?.assignee : null;
    if (silencedByConfig(config, key, assignee)) return "silent";
    if (!isWithinHours(config.activeHours)) return "after-hours";
    return null;
  }

  // Khách hay nhắn liền vài tin: đợi ngừng gõ rồi trả lời một lần cho cả cụm (tối đa 5 nhịp đợi).
  private async collectBurst(key: string, text: string, images: string[], quietMs: number, messageId?: number) {
    const burst = this.bursts.get(key) ?? { texts: [], images: [], ids: [], since: Date.now(), seq: 0 };
    this.bursts.set(key, burst);
    burst.texts.push(text);
    burst.images.push(...images);
    if (messageId !== undefined) burst.ids.push(messageId);
    const seq = ++burst.seq;
    await new Promise((resolve) => setTimeout(resolve, Math.min(quietMs, Math.max(0, burst.since + quietMs * 5 - Date.now()))));
    if (this.bursts.get(key) !== burst || burst.seq !== seq) return null;
    this.bursts.delete(key);
    return { text: burst.texts.filter(Boolean).join("\n"), images: burst.images.slice(-MAX_IMAGES_PER_MESSAGE), count: burst.texts.length, ids: burst.ids };
  }

  // Tin có ảnh thì nhớ lại; tin chữ ngay sau đó (trong 2 phút) nhận ảnh vừa gửi.
  attachRecentImages(key: string, images: string[]) {
    if (images.length) {
      // Ảnh dạng data URI khá nặng: bỏ mục quá hạn của mọi cuộc.
      for (const [other, item] of this.recentImages) if (item.at <= Date.now() - RECENT_IMAGE_MS) this.recentImages.delete(other);
      this.recentImages.set(key, { images, at: Date.now() });
      return images;
    }
    const recent = this.recentImages.get(key);
    if (recent && recent.at > Date.now() - RECENT_IMAGE_MS) { this.recentImages.delete(key); return recent.images; }
    return images;
  }

  // Dựng câu hỏi gửi AI: đọc link, thêm ảnh từ link, chữ để tìm tài liệu.
  // `images` được thêm ảnh lấy từ link (mutate tại chỗ, như cũ).
  async prepareQuestion(text: string, images: string[], past: { role: string; text: string }[]) {
    // Link trong tin: đọc trang ngay trên máy này rồi ghép vào tin gửi AI (trước đây AI chỉ thấy chữ URL).
    const linked = await expandLinks(text).catch(() => ({ text, images: [] }));
    for (const url of linked.images) if (images.length < MAX_IMAGES_PER_MESSAGE) { const dataUri = await imageDataUri(url, { keepLink: true }); if (dataUri) images.push(dataUri); }
    // Câu cụt ("cái này còn ko", "size M thì sao") không đủ từ để tìm: ghép tin khách vừa nhắn trước đó.
    const previous = past.slice(-3).reverse().find((t) => t.role === "customer")?.text || "";
    const { incomingText, searchText } = searchQueryFor(text, previous);
    return { linkContext: linked.text === text ? "" : linked.text.slice(text.length).trim(), incomingText, searchText };
  }

  // Tài liệu thiếu: ghi bài học "thieu" để chủ bổ sung, rồi hỏi chủ. Trả true khi đã báo được chủ.
  async reportKnowledgeGap(key: string, question: string, name?: string | null, kind?: string) {
    await this.inbox.saveLesson(question, "", "missing", key);   // chủ bổ sung → bot học
    return await this.askOwner(key, question, name, kind);
  }

  // Bộ nhớ theo NGƯỜI: Fanpage psid / Zalo uid / Telegram id. Nhóm: người gửi; 1-1: chính cuộc chat.
  // Tự ghi SĐT, email, tên, địa chỉ khách tự xưng; nhân viên sửa thêm trong hộp thư.
  async rememberCustomer({ channel, key, senderId, text, displayName }: { channel: string; key: string; senderId?: string | null; text: string; displayName?: string | null }) {
    const person = senderId ? `${channel}:${senderId}` : key;
    const captured = extractCustomerFacts(text);
    const stored = await this.inbox.readMemory(person);
    if (!captured["Tên"] && !stored["Tên"] && displayName) captured["Tên"] = String(displayName).replace(/ · .*$/, "");
    const memory = Object.keys(captured).length ? await this.inbox.saveMemory(person, captured) : stored;
    return { person, memory };
  }

  // Tin trước cụm đang trả lời: bỏ chính cụm đó và tin khách tới sau nó (lượt sau trả lời), giữ câu bot vừa gửi.
  async pastMessages(key: string, ids: number[]) {
    const last = Math.max(0, ...ids);
    return (await this.inbox.recentMessages(key, MAX_HISTORY + ids.length + 5))
      .filter((m) => !ids.includes(m.id) && !(last && m.role === "customer" && m.id > last)).slice(-MAX_HISTORY);
  }

  toHistory(past: { role: string; text: string; source?: string | null }[]) {
    return past.map((t) => ({
      role: t.role === "customer" ? "user" : "assistant",
      content: historyText(t).slice(0, MAX_CHARS_PER_MESSAGE),
    }));
  }

  // Khách không được trả lời đúng: để lại ghi chú trong cuộc chat cho người vào xử lý.
  async flagForStaff(key: string, reason: string) {
    await this.inbox.addNote(key, "⚠ Cần người trả lời: " + reason.slice(0, 200), "bot").catch(() => {});
  }

  // Khách chờ tối đa ~12 giây: nguồn đôi khi trễ 30 giây+. Quá hạn thì thử một lần bằng
  // model dự phòng do chủ bot chọn (Cách trả lời → Nâng cao).
  async askModel(turn: Record<string, any>) {
    return askReplyModel(turn as Parameters<typeof askReplyModel>[0], (...args) => this.callApi(...args));
  }

  // Gọi AI rồi ghi kết quả: nhớ thêm về khách, báo chỗ tài liệu thiếu, ghi tin bot.
  async answerWithAi(turn: Record<string, any>) {
    const { key, person, passages, searchTokens, hasKnowledge, incomingText, conversationName, senderName, kind } = turn;
    const r = await span("model_call", "Gọi model", () => this.askModel(turn));
    turn.trace.model = r.model;
    // AI nghĩ mất vài giây: nhân viên có thể vừa tiếp quản hoặc bot vừa bị tắt.
    if ((await this.replyBlocker(key)) === "silent") {
      addNote("Nhân viên tiếp quản hoặc bot bị tắt trong lúc AI nghĩ: câu trả lời bị bỏ, không gửi.");
      setOutcome("silent");
      return null;
    }
    const { text: answer, facts } = splitMemoryNote(r.text);
    if (Object.keys(facts).length) await this.inbox.saveMemory(person, facts);
    if (!key.startsWith("sandbox:")) this.apiError = "";
    // Tìm thấy đoạn nhưng không đúng ý → vẫn là chỗ tài liệu thiếu.
    if (hasKnowledge && passages.length && ADMITS_UNKNOWN.test(answer)) await this.reportKnowledgeGap(key, incomingText, conversationName || senderName, kind);
    setOutcome("ai", answer);
    return await this.finishWith("ai", this.recordBotMessage(key, answer, { tokens: r.tokens + searchTokens, source: [...new Set(passages.map((d: { source: string }) => d.source))].join(", ") }));
  }

  async handleAiFailure(turn: Record<string, any>, e: import("../../../infrastructure/errors.js").TaskError) {
    const { config, channel, contactId, key, text } = turn;
    this.logEvent({ channel: channel, conversation: contactId, input: text, error: e.message });
    turn.trace.outcome = "error";
    turn.trace.reason = "Gọi AI bị lỗi: " + e.message;
    // Khung thử không có khách nào đang chờ nên không báo động.
    if (!key.startsWith("sandbox:")) this.apiError = "AI không trả lời được khách: " + e.message;   // bảng trạng thái và Cảnh báo hiện cho chủ
    if ((await this.replyBlocker(key)) === "silent") { setOutcome("silent"); return null; }
    addNote(`Lỗi khi trả lời: ${String(e.message).slice(0, 200)}`);
    // Hết tiền (402) hoặc key không thuộc gói Pro (403): không nhắn gì cho khách.
    if (e.status === 402 || e.status === 403) setOutcome("error");
    const sent = e.status === 402 || e.status === 403 ? null : await this.finishWith("fallback_reply", this.recordBotMessage(key, config.onErrorReply));
    // Ghi sau câu báo lỗi: tin cuối là "loi" thì hộp thư vẫn coi khách đang chờ người trả lời.
    await this.inbox.recordMessage(channel, contactId, { role: "error", text: `Bot chưa trả lời được câu này (${e.message}). Cần người trả lời khách.` });
    return sent;
  }

  // Bot không trả lời được → gửi câu hỏi cho chủ qua Zalo/Telegram cá nhân, kèm số vé #NNNN.
  // Trả true khi đã báo được chủ.
  async askOwner(key: string, question: string, name?: string | null, kind?: string) {
    const config = this.getConfig(), ownerChannel = config.ownerChannel;
    if (!config.askOwnerWhenUnsure || !ownerChannel?.channel || !this.sendVia || kind === "group") return false;
    // Khách hỏi dồn nhiều câu: trong 10 phút dùng chung một số vé. Câu nào cũng báo chủ, để không sót câu khách hỏi thêm.
    const { ticketNo } = await this.tickets.create(key, question, name);
    const [channel] = key.split(":");
    const channelName = { zalo: "Zalo", zalo2: "Zalo 2", zalo3: "Zalo 3", "zalo-oa": "Zalo OA", fb: "Fanpage", telegram: "Telegram", web: "Web" }[channel] || channel;
    try {
      await this.sendVia(ownerChannel.channel, ownerChannel.contactId, `#${ticketNo} · ${name || "Khách"} (${channelName}) hỏi:\n${question.slice(0, 600)}\n\nTrả lời khách: gõ #${ticketNo} rồi nội dung.`);
      return true;
    } catch (caught) {
      const e = asError(caught);
      this.logEvent({ channel: "owner", error: "Không báo được chủ: " + e.message });
      return false;
    }
  }

  // Tin đến từ cuộc chat của chủ (hoặc mã nối chủ). Trả undefined khi KHÔNG phải tin của chủ.
  async handleOwnerMessage(channel: string, contactId: string, text: string, name?: string | null) {
    const config = this.getConfig();
    // Khung chat web ai cũng vào được: không cho nối chủ/nhân viên từ đó.
    if (channel !== "web" && config.ownerCode && text.trim().toUpperCase() === config.ownerCode && this.patchConfig) {
      this.patchConfig({ ownerChannel: { channel, contactId: String(contactId), name: name || "", linkedAt: Date.now() } });
      return "Đã nối. Từ giờ câu khách hỏi mà bot chưa trả lời được sẽ gửi về đây kèm số #. Trả lời khách bằng cách gõ: #số nội dung";
    }
    const ownerChannel = config.ownerChannel, isOwner = ownerChannel && ownerChannel.channel === channel && ownerChannel.contactId === String(contactId);
    // Chủ cấp mã nối dùng một lần cho nhân viên: "#ma NV01". Nhân viên gửi "#toi NV01 <mã>", sau đó dùng #ds, #xong.
    const codeRequest = isOwner && this.erp && /^#\s?m[aã]\s+(\S+)$/i.exec(text.trim());
    if (codeRequest) {
      const employee = await this.findEmployee(codeRequest[1]);
      if (!employee) return `Không thấy nhân viên mã ${codeRequest[1]}.`;
      const code = crypto.randomBytes(4).toString("hex").toUpperCase();
      this.patchConfig({ staffCodes: { ...(config.staffCodes || {}), [employee.id]: code } });
      return `Gửi cho ${employee.name}, dùng một lần: #toi ${employee.code} ${code}`;
    }
    const linkCommand = this.erp && channel !== "web" && /^#\s?t[oôố]i\s+(\S+)(?:\s+(\S+))?$/i.exec(text.trim());
    if (linkCommand && !isOwner) {
      const employee = await this.findEmployee(linkCommand[1]);
      const code = employee && config.staffCodes?.[employee.id];
      if (!code || code !== linkCommand[2]?.toUpperCase()) return "Cần mã nối. Nhờ chủ shop nhắn bot: #ma <mã nhân viên>.";
      const { [employee.id]: _used, ...staffCodes } = config.staffCodes;
      this.patchConfig({ staffCodes, staffChannels: { ...(config.staffChannels || {}), [employee.id]: { channel, contactId: String(contactId), linkedAt: Date.now() } } });
      return `Chào ${employee.name}. Từ giờ việc chủ giao và nhắc hạn sẽ gửi về đây. Gõ #ds xem việc của mình, #xong <mã> khi xong.`;
    }
    const staffId = !isOwner && Object.entries<{channel: string; contactId: string}>(config.staffChannels || {}).find(([, k]) => k.channel === channel && k.contactId === String(contactId))?.[0];
    if (!isOwner && !staffId) return undefined;
    const result = this.erp ? await parseTaskCommand(this.erp, text, Date.now(), staffId || null) : null;
    if (result) return await this.notifyTask(result, staffId, config);
    if (!isOwner) return /^#/.test(text.trim()) ? "Gõ #ds xem việc của mình, #xong <mã> khi xong." : undefined;
    const ticketReply = /^#\s?(\d{3,6})\s+([\s\S]+)$/.exec(text.trim());
    if (!ticketReply) return /^#/.test(text.trim()) ? "Gõ đúng dạng: #số nội dung (ví dụ: #1001 Dạ bên em có ship COD ạ)" : null;
    const [, ticketNo, rawAnswer] = ticketReply;
    const ticket = await this.tickets.get(ticketNo);
    if (!ticket) return `Không thấy vé #${ticketNo} (vé chỉ giữ 3 ngày).`;
    const answer = rawAnswer.trim();
    const [customerChannel, ...customerIdParts] = ticket.conversation_key.split(":");
    const conversation = await this.inbox.getConversation(ticket.conversation_key);
    if (!this.sendVia) return false;
    return this.sendVia(customerChannel, customerIdParts.join(":"), answer, conversation?.kind, true).then(async () => {
      await this.inbox.recordMessage(customerChannel, customerIdParts.join(":"), { role: "staff", text: answer, source: "Chủ shop" });
      // Hộp thư tự ghép hỏi–đáp cho bot học khi trả lời trong 30 phút; quá thì ghép theo vé.
      if (Date.now() - ticket.created_at >= 30 * 60e3) await this.inbox.saveLesson(ticket.question, answer, "pending", ticket.conversation_key);
      await this.tickets.close(ticketNo);
      return `Đã gửi cho ${ticket.customer_name || "khách"} (#${ticketNo}). Câu này đã vào mục chờ duyệt để bot học.`;
    }).catch((e) => `Chưa gửi được cho khách #${ticketNo}: ${e.message}`);
  }

  async findEmployee(staffCode: string) {
    return (await this.erp.readAll("revidapi-hr", "staff")).find((n) => String(n.code || "").toUpperCase() === staffCode.toUpperCase());
  }

  // Sau lệnh việc: báo người được giao (chủ giao) hoặc báo chủ (nhân viên đóng việc). Lỗi gửi không chặn câu trả lời.
  async notifyTask(result: string | Record<string, any>, staffId: string | false | undefined, config: Record<string, any>) {
    if (typeof result === "string") return result;
    const task = result.task, assigneeChannel = !staffId && task.assigneeId && (config.staffChannels || {})[task.assigneeId], ownerChannel = config.ownerChannel;
    if (assigneeChannel && /^Đã tạo/.test(result.answer)) this.sendVia?.(assigneeChannel.channel, assigneeChannel.contactId, `📌 Việc mới từ chủ: ${task.name}${task.deadline ? " (hạn " + task.deadline.split("-").reverse().slice(0, 2).join("/") + ")" : ""}. Xong gõ: #xong ${String(task.id).slice(-4)}`).catch(() => {});
    if (staffId && ownerChannel?.channel) this.sendVia?.(ownerChannel.channel, ownerChannel.contactId, `✅ ${(await this.erp.readAll("revidapi-hr", "staff")).find((n) => n.id === staffId)?.name || "Nhân viên"} báo xong: ${task.name}`).catch(() => {});
    return result.answer + (assigneeChannel ? " Đã báo cho người nhận." : !staffId && task.assigneeId && /^Đã tạo/.test(result.answer) ? " (Người này chưa nối chat nên chưa được báo.)" : "");
  }

  async recordBotMessage(key: string, text: string, extra = {}) {
    // Chốt chặn cuối: bot có thể vừa bị tắt trong lúc tìm tài liệu hay gọi AI.
    if (!text || (await this.replyBlocker(key)) === "silent") return null;
    const [channel, ...contactId] = key.split(":");
    await this.inbox.recordMessage(channel, contactId.join(":"), { role: "bot", text, ...extra });
    return text;
  }
}
