import { asError } from "../../../infrastructure/errors.js";
import { http, jsonBody } from "../lib/http.mjs";
// Bộ não chung cho mọi kênh: nhận (kênh, cuộc, chữ) → trả lời bằng RevidAPI.
//
// Giữ token thấp, vì mỗi tin nhắn của khách hàng là một lượt tính tiền:
// - Lịch sử chỉ lấy MAX_HISTORY tin gần nhất trong hộp thư, mỗi tin cắt MAX_CHARS_PER_MESSAGE ký tự.
// - Tài liệu chỉ gửi vài đoạn khớp nhất (knowledge-base.mjs), không gửi cả file.
// - Tìm không ra đoạn nào thì mới nhờ model viết thêm từ khoá đồng nghĩa (~60 token)
//   rồi tìm lại: "ship ra Hà Nội" vẫn tìm thấy "giao hàng các tỉnh".
// - Trả lời giới hạn max_tokens; chỉ dẫn hệ thống ngắn và cố định để cổng cache được.
import { parseTaskCommand } from "./owner-report.mjs";
import { stripDiacritics } from "../lib/text.mjs";
import { expandLinks, imageDataUri } from "../lib/web-content.mjs";

const MAX_HISTORY = 6;
const MAX_CHARS_PER_MESSAGE = 500;
const MAX_SEARCH_CHARS = 1500;   // phần dùng để tìm tài liệu
const MAX_AI_INPUT_CHARS = 3800;    // tin + nội dung link đã đọc
const MAX_IMAGES_PER_MESSAGE = 2;
const MIN_REPLY_GAP_MS = 3000;           // một cuộc tối đa 1 lượt / 3 giây
const RECENT_IMAGE_MS = 120_000;         // ảnh vừa gửi gắn vào câu hỏi ngay sau
const ANSWER_CACHE_MS = 6 * 3600e3;
const SEEN_MESSAGE_MS = 600_000;

// Nhờ model ghi thêm điều mới biết về khách: dòng [[NHO: Khoá=giá trị; ...]] — tách ra, không gửi khách.
const MEMORY_NOTE = /\[\[NHO:([\s\S]*?)\]\]/;
const ADMITS_UNKNOWN = /chưa có thông tin|không có thông tin|chưa rõ|để em (?:kiểm tra|báo)/iu;
const QUESTION_PATTERN = /\?|(?<!\p{L})(?:không|ko|k|chưa|gì|nào|sao|bao nhiêu|bao lâu|mấy|đâu|có .+ ko)(?!\p{L})/iu;

export class ReplyEngine {
  readonly getConfig: () => Record<string, any>;
  readonly patchConfig: (patch: Record<string, unknown>) => void;
  readonly knowledgeBase: import("./knowledge-base.mjs").KnowledgeBase;
  readonly inbox: import("../domain/inbox.mjs").Inbox;
  readonly logEvent: (event: Record<string, unknown>) => void;
  readonly tickets: ReturnType<typeof import("./tickets.mjs").openTickets>;
  erp!: import("./erp.mjs").Erp;
  sendVia: ((channel: string, id: string, text: string, kind?: string) => Promise<unknown>) | null;
  apiError: string;
  seenMessages: Map<string, number>;
  lastReplyAt: Map<string, number>;
  recentImages: Map<string, { images: string[], at: number }>;
  inFlight: Map<string, number>;
  answerCache: Map<string, { text: string, at: number }>;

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
    this.lastReplyAt = new Map();    // chống spam
    this.recentImages = new Map();   // khoá cuộc -> { images, at }
    this.inFlight = new Map();
    this.answerCache = new Map();    // câu hỏi chung (giá, ship, giờ mở cửa…) → câu trả lời, 6 giờ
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
  async callApi(config: Record<string, any>, path: string, body: Record<string, any>, timeoutMs: number) {
    const r = await http.post(config.apiBaseUrl.replace(/\/$/, "") + "/v1/kenh-chat/" + path, body, {
      headers: { Authorization: "Bearer " + config.apiKey },
      timeout: timeoutMs,
    });
    const j = jsonBody(r);
    if (r.status >= 400) { const e = new Error(j?.error?.message || `HTTP ${r.status}`); throw Object.assign(e, { status: r.status }); }
    return {
      text: stripThinking(j?.choices?.[0]?.message?.content),
      tokens: Number(j?.usage?.prompt_tokens || 0) + Number(j?.usage?.completion_tokens || 0),
    };
  }

  // Tìm đoạn tài liệu; ít kết quả thì nhờ máy chủ viết thêm từ khoá đồng nghĩa rồi tìm lại.
  async searchDocuments(config: Record<string, any>, question: string) {
    let passages = await this.knowledgeBase.search(question);
    let tokens = 0;
    if (!passages.length && (await this.knowledgeBase.list()).length) {   // đã có đoạn khớp thì khỏi gọi thêm (nhanh hơn ~3–5 giây)
      try {
        const r = await this.callApi(config, "tu-khoa", { cau: question.slice(0, 300) }, 12000);
        tokens = r.tokens;
        const extraKeywords = r.text.split(/[,\n;]/).map((x) => x.trim()).filter(Boolean).slice(0, 12);
        const expanded = await this.knowledgeBase.search(question, extraKeywords);
        if (expanded.length > passages.length) passages = expanded;
      } catch { /* mở rộng hỏng/chậm thì dùng kết quả cũ — không bắt khách chờ */ }
    }
    // Giá/tồn thật từ bảng Kho của bảng quản lý — đứng đầu, vì khách hỏi giá nhiều nhất.
    const product = await this.erp?.findProducts(question);
    if (product) passages = [{ source: product.source, text: product.text }, ...passages].slice(0, 4);
    return { passages, tokens };
  }

  /**
   * Ghi tin của khách vào hộp thư, rồi trả câu trả lời (hoặc null khi không nên trả lời).
   * `contactId` là mã cuộc trong kênh (threadId Zalo, chat_id Telegram, "page:psid" Fanpage…).
   */
  async reply(channel: string, contactId: string, text: string, { messageId, senderName, conversationName, kind, senderId, images = [] }: {messageId?: string; senderName?: string | null; conversationName?: string | null; kind?: string; senderId?: string | null; images?: string[]} = {}) {
    const config = this.getConfig();
    text = String(text || "").trim();
    images = (images || []).filter(Boolean).slice(0, MAX_IMAGES_PER_MESSAGE);   // data URI hoặc link https của ảnh khách gửi
    if ((!text && !images.length) || this.isDuplicate(messageId)) return null;
    const ownerReply = await this.handleOwnerMessage(channel, contactId, text, conversationName || senderName);
    if (ownerReply !== undefined) return ownerReply;

    const loggedText = [images.length ? `[${images.length} ảnh]` : "", text].filter(Boolean).join(" ");
    const key = await this.inbox.recordMessage(channel, contactId, { role: "khach", text: (senderName ? `${senderName}: ` : "") + loggedText, name: conversationName, kind });

    const blocker = await this.replyBlocker(config, key);
    if (blocker === "silent") return null;
    if (blocker === "after-hours") return await this.recordBotMessage(key, config.afterHoursReply);
    if (!(await this.waitForTurn(key))) return null;
    images = this.attachRecentImages(key, images);

    // Câu hỏi giống câu "hỏi nhanh" đã soạn sẵn → trả ngay, 0 token.
    const quickAnswer = images.length ? null : findQuickAnswer(config.quickReplies, text);
    if (quickAnswer) return await this.recordBotMessage(key, quickAnswer, { tokens: 0, source: "hỏi nhanh" });

    const question = await this.prepareQuestion(text, images, key);
    const cached = question.cacheKey && this.answerCache.get(question.cacheKey);
    if (cached && Date.now() - cached.at < ANSWER_CACHE_MS) return await this.recordBotMessage(key, cached.text, { tokens: 0, source: "nhớ đệm" });

    const { passages, tokens: searchTokens } = question.searchText ? await this.searchDocuments(config, question.searchText) : { passages: [], tokens: 0 };
    const hasKnowledge = (await this.knowledgeBase.list()).length > 0 || ((await this.erp?.listProducts())?.length || 0) > 0;
    // Tài liệu không có gì: đừng để AI đoán. Hỏi chủ, báo khách chờ.
    if (hasKnowledge && !passages.length && QUESTION_PATTERN.test(question.incomingText)
      && await this.reportKnowledgeGap(key, question.incomingText, conversationName || senderName, kind)) {
      return await this.recordBotMessage(key, config.waitingReply || DEFAULT_HOLD_REPLY);
    }

    const { person, memory } = await this.rememberCustomer({ channel, key, senderId, text, displayName: kind === "nhom" ? senderName : conversationName });
    const history = await this.loadHistory(key);
    const turn = { config, channel, contactId, key, text, images, senderName, conversationName, kind, person, memory, history, passages, searchTokens, hasKnowledge, ...question };
    try {
      return await this.answerWithAi(turn);
    } catch (e) {
      return await this.handleAiFailure(turn, asError(e));
    }
  }

  // null = được trả lời; "silent" = bot im (tắt, nhân viên đang trả tay, đã giao người, nằm trong danh sách bỏ qua); "after-hours" = ngoài giờ làm việc.
  async replyBlocker(config: Record<string, any>, key: string) {
    if (!config.enabled) return "silent";
    if (await this.inbox.isTakenOver(key)) return "silent";           // nhân viên đang trả lời tay
    if (config.botSilentWhenAssigned && (await this.inbox.getConversation(key))?.assignee) return "silent";   // cuộc đã có người phụ trách
    if ((config.ignoreList || []).includes(key)) return "silent";
    if (!isWithinHours(config.activeHours)) return "after-hours";
    return null;
  }

  // Khách hay gửi ảnh rồi gõ ngay "cái này giá sao": tin thứ hai trước đây bị bỏ vì chống spam.
  // Nay chờ cho đủ 3 giây rồi vẫn trả lời; chỉ bỏ khi dồn quá nhiều tin (trả false).
  async waitForTurn(key: string) {
    const wait = MIN_REPLY_GAP_MS - (Date.now() - (this.lastReplyAt.get(key) || 0));
    if (wait > 0) {
      if ((this.inFlight.get(key) || 0) >= 2) return false;
      this.inFlight.set(key, (this.inFlight.get(key) || 0) + 1);
      await new Promise((r) => setTimeout(r, wait));
      this.inFlight.set(key, (this.inFlight.get(key) ?? 1) - 1);
    }
    this.lastReplyAt.set(key, Date.now());
    return true;
  }

  // Tin có ảnh thì nhớ lại; tin chữ ngay sau đó (trong 2 phút) nhận ảnh vừa gửi.
  attachRecentImages(key: string, images: string[]) {
    if (images.length) { this.recentImages.set(key, { images, at: Date.now() }); return images; }
    const recent = this.recentImages.get(key);
    if (recent && recent.at > Date.now() - RECENT_IMAGE_MS) { this.recentImages.delete(key); return recent.images; }
    return images;
  }

  // Dựng câu hỏi gửi AI: đọc link, thêm ảnh từ link, chữ để tìm tài liệu, khoá đệm.
  // `images` được thêm ảnh lấy từ link (mutate tại chỗ, như cũ).
  async prepareQuestion(text: string, images: string[], key: string) {
    // Link trong tin: đọc trang ngay trên máy này rồi ghép vào tin gửi AI (trước đây AI chỉ thấy chữ URL).
    const linked = await expandLinks(text).catch(() => ({ text, images: [] }));
    for (const url of linked.images) if (images.length < MAX_IMAGES_PER_MESSAGE) { const dataUri = await imageDataUri(url, { keepLink: true }); if (dataUri) images.push(dataUri); }
    const incomingText = text.replace(/https?:\/\/\S+/g, " ").trim().slice(0, MAX_SEARCH_CHARS) || text.slice(0, MAX_SEARCH_CHARS);
    // Câu cụt ("cái này còn ko", "size M thì sao") không đủ từ để tìm: ghép tin khách vừa nhắn trước đó.
    const previous = (await this.inbox.recentMessages(key, 4)).slice(0, -1).reverse().find((t) => t.role === "khach")?.text || "";
    const searchText = isTruncatedAnswer(incomingText) && previous ? `${previous.replace(/https?:\/\/\S+|\[\d ảnh\]/g, " ").slice(0, 300)} ${incomingText}` : incomingText;
    // Câu hỏi chung, không ảnh/link, không phụ thuộc câu trước → dùng lại câu trả lời cũ, 0 token.
    const cacheKey = !images.length && !linked.images.length && linked.text === text && !isTruncatedAnswer(incomingText)
      ? stripDiacritics(incomingText.toLowerCase()).replace(/[^a-z0-9]+/g, " ").trim() + "|" + (await this.knowledgeBase.list()).map((d) => d.name + d.chars).join(",") + "|" + (await this.erp?.catalogVersion() || 0)
      : null;
    return { linkedText: linked.text, incomingText, searchText, cacheKey };
  }

  // Tài liệu thiếu: ghi bài học "thieu" để chủ bổ sung, rồi hỏi chủ. Trả true khi đã báo được chủ.
  async reportKnowledgeGap(key: string, question: string, name?: string | null, kind?: string) {
    await this.inbox.saveLesson(question, "", "thieu", key);   // chủ bổ sung → bot học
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

  // Lịch sử từ hộp thư, bỏ tin vừa ghi.
  async loadHistory(key: string) {
    return (await this.inbox.recentMessages(key, MAX_HISTORY + 1)).slice(0, -1).map((t) => ({
      role: t.role === "khach" ? "user" : "assistant", content: t.text.slice(0, MAX_CHARS_PER_MESSAGE),
    }));
  }

  // Khách chờ tối đa ~12 giây: nguồn đôi khi trễ 30 giây+. Quá hạn thì thử một lần bằng
  // model dự phòng do chủ bot chọn (Cách trả lời → Nâng cao).
  async askModel(turn: Record<string, any>) {
    const { config, images, senderName, channel, memory, history, passages, hasKnowledge, linkedText } = turn;
    const body = (model: string) => ({
      cau: linkedText.slice(0, MAX_AI_INPUT_CHARS), anh: images.length ? images : undefined, doan: passages.map((d: { text: string }) => d.text), co_tai_lieu: hasKnowledge, vai_tro: config.persona, lich_su: history,
      ten_nguoi: senderName || undefined, ghi_nho: memory, kenh: channel, model, max_tokens: Math.max(config.maxOutputTokens || 800, 600),
    });
    try {
      return await this.callApi(config, "tra-loi", body(config.model), (config.timeoutSeconds || 12) * 1000);
    } catch (caught) {
      const e = asError(caught);
      if (e.status || !config.fallbackModel || config.fallbackModel === config.model) throw e;
      return await this.callApi(config, "tra-loi", body(config.fallbackModel), 30000);
    }
  }

  // Gọi AI rồi ghi kết quả: nhớ thêm về khách, báo chỗ tài liệu thiếu, đệm câu trả lời, ghi tin bot.
  async answerWithAi(turn: Record<string, any>) {
    const { key, person, memory, passages, searchTokens, hasKnowledge, incomingText, cacheKey, conversationName, senderName, kind } = turn;
    const r = await this.askModel(turn);
    const { text: answer, facts } = splitMemoryNote(r.text);
    if (Object.keys(facts).length) await this.inbox.saveMemory(person, facts);
    this.apiError = "";
    if (!answer) return null;
    // Tìm thấy đoạn nhưng không đúng ý → vẫn là chỗ tài liệu thiếu.
    if (hasKnowledge && passages.length && ADMITS_UNKNOWN.test(answer)) await this.reportKnowledgeGap(key, incomingText, conversationName || senderName, kind);
    // Chỉ đệm câu không nhắc tên/thông tin riêng của khách.
    if (cacheKey && passages.length && !Object.values(memory || {}).some((v) => v && answer.includes(String(v)))) {
      if (this.answerCache.size > 300) this.answerCache.delete(this.answerCache.keys().next().value!);
      this.answerCache.set(cacheKey, { text: answer, at: Date.now() });
    }
    return await this.recordBotMessage(key, answer, { tokens: r.tokens + searchTokens, source: [...new Set(passages.map((d: { source: string }) => d.source))].join(", ") });
  }

  async handleAiFailure(turn: Record<string, any>, e: import("../../../infrastructure/errors.js").TaskError) {
    const { config, channel, contactId, key, text } = turn;
    this.logEvent({ kenh: channel, cuoc: contactId, vao: text, loi: e.message });
    if (e.status === 403) { this.apiError = e.message; return null; }   // key không thuộc gói Pro: bot im, panel báo
    return e.status === 402 ? null : await this.recordBotMessage(key, config.onErrorReply);
  }

  // Bot không trả lời được → gửi câu hỏi cho chủ qua Zalo/Telegram cá nhân, kèm số vé #NNNN.
  // Trả true khi đã báo được chủ.
  async askOwner(key: string, question: string, name?: string | null, kind?: string) {
    const config = this.getConfig(), ownerChannel = config.ownerChannel;
    if (!config.askOwnerWhenUnsure || !ownerChannel?.channel || !this.sendVia || kind === "nhom") return false;
    // Khách hỏi dồn nhiều câu: một vé đang mở cho cuộc này trong 10 phút thì gộp vào, không báo chủ liên tục.
    const { ticketNo } = await this.tickets.create(key, question, name);
    const [channel] = key.split(":");
    const channelName = { zalo: "Zalo", zalo2: "Zalo 2", zalo3: "Zalo 3", "zalo-oa": "Zalo OA", fb: "Fanpage", telegram: "Telegram", web: "Web" }[channel] || channel;
    try {
      await this.sendVia(ownerChannel.channel, ownerChannel.contactId, `#${ticketNo} · ${name || "Khách"} (${channelName}) hỏi:\n${question.slice(0, 600)}\n\nTrả lời khách: gõ #${ticketNo} rồi nội dung.`);
      return true;
    } catch (caught) {
      const e = asError(caught);
      this.logEvent({ kenh: "chu", loi: "Không báo được chủ: " + e.message });
      return false;
    }
  }

  // Tin đến từ cuộc chat của chủ (hoặc mã nối chủ). Trả undefined khi KHÔNG phải tin của chủ.
  async handleOwnerMessage(channel: string, contactId: string, text: string, name?: string | null) {
    const config = this.getConfig();
    if (config.ownerCode && text.trim().toUpperCase() === config.ownerCode && this.patchConfig) {
      this.patchConfig({ ownerChannel: { channel, contactId: String(contactId), name: name || "", linkedAt: Date.now() } });
      return "Đã nối. Từ giờ câu khách hỏi mà bot chưa trả lời được sẽ gửi về đây kèm số #. Trả lời khách bằng cách gõ: #số nội dung";
    }
    const ownerChannel = config.ownerChannel, isOwner = ownerChannel && ownerChannel.channel === channel && ownerChannel.contactId === String(contactId);
    // Nhân viên tự nối: "#toi NV01" (mã nhân viên trên bảng Nhân sự). Sau đó dùng #ds, #xong cho việc của mình.
    const linkCommand = this.erp && /^#\s?t[oôố]i\s+(\S+)$/i.exec(text.trim());
    if (linkCommand && !isOwner) {
      const employee = (await this.erp.readAll("revidapi-nhansu", "nhanVien")).find((n) => String(n.ma || "").toUpperCase() === linkCommand[1].toUpperCase());
      if (!employee) return `Không thấy nhân viên mã ${linkCommand[1]}. Hỏi chủ mã của mình trên bảng Nhân sự.`;
      this.patchConfig({ staffChannels: { ...(config.staffChannels || {}), [employee.id]: { channel, contactId: String(contactId), linkedAt: Date.now() } } });
      return `Chào ${employee.ten}. Từ giờ việc chủ giao và nhắc hạn sẽ gửi về đây. Gõ #ds xem việc của mình, #xong <mã> khi xong.`;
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
    return this.sendVia(customerChannel, customerIdParts.join(":"), answer, conversation?.kind).then(async () => {
      await this.inbox.recordMessage(customerChannel, customerIdParts.join(":"), { role: "nhan_vien", text: answer, source: "Chủ shop" });
      // Hộp thư tự ghép hỏi–đáp cho bot học khi trả lời trong 30 phút; quá thì ghép theo vé.
      if (Date.now() - ticket.created_at >= 30 * 60e3) await this.inbox.saveLesson(ticket.question, answer, "cho", ticket.conversation_key);
      await this.tickets.close(ticketNo);
      return `Đã gửi cho ${ticket.customer_name || "khách"} (#${ticketNo}). Câu này đã vào mục chờ duyệt để bot học.`;
    }).catch((e) => `Chưa gửi được cho khách #${ticketNo}: ${e.message}`);
  }

  // Sau lệnh việc: báo người được giao (chủ giao) hoặc báo chủ (nhân viên đóng việc). Lỗi gửi không chặn câu trả lời.
  async notifyTask(result: string | Record<string, any>, staffId: string | false | undefined, config: Record<string, any>) {
    if (typeof result === "string") return result;
    const task = result.viec, assigneeChannel = !staffId && task.nguoiId && (config.staffChannels || {})[task.nguoiId], ownerChannel = config.ownerChannel;
    if (assigneeChannel && /^Đã tạo/.test(result.tra)) this.sendVia?.(assigneeChannel.channel, assigneeChannel.contactId, `📌 Việc mới từ chủ: ${task.ten}${task.han ? " (hạn " + task.han.split("-").reverse().slice(0, 2).join("/") + ")" : ""}. Xong gõ: #xong ${String(task.id).slice(-4)}`).catch(() => {});
    if (staffId && ownerChannel?.channel) this.sendVia?.(ownerChannel.channel, ownerChannel.contactId, `✅ ${(await this.erp.readAll("revidapi-nhansu", "nhanVien")).find((n) => n.id === staffId)?.ten || "Nhân viên"} báo xong: ${task.ten}`).catch(() => {});
    return result.tra + (assigneeChannel ? " Đã báo cho người nhận." : !staffId && task.nguoiId && /^Đã tạo/.test(result.tra) ? " (Người này chưa nối chat nên chưa được báo.)" : "");
  }

  async recordBotMessage(key: string, text: string, extra = {}) {
    if (!text) return null;
    const [channel, ...contactId] = key.split(":");
    await this.inbox.recordMessage(channel, contactId.join(":"), { role: "bot", text, ...extra });
    return text;
  }
}

const DEFAULT_HOLD_REPLY = "Dạ câu này em xin phép kiểm tra lại rồi báo anh/chị ngay ạ.";

function findQuickAnswer(quickReplies: {when: string; reply: string}[], text: string) {
  const normalized = stripDiacritics(text.toLowerCase()).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  for (const quick of quickReplies || []) {
    const keywords = String(quick.when || "").split("|").map((x) => stripDiacritics(x.toLowerCase()).trim()).filter(Boolean);
    if (keywords.some((t) => normalized === t || normalized.includes(t))) return quick.reply;
  }
  return null;
}

// Tự ghi SĐT, email, tên tự xưng, địa chỉ khi khách nhắn. Khoá là khoá dữ liệu (tiếng Việt) lưu trong customer_memory.
function extractCustomerFacts(text: string) {
  const facts: Record<string, string> = {};
  const phone = /(?:\+?84|0)(?:[\s.-]?\d){9}\b/.exec(text); if (phone) facts["SĐT"] = phone[0].replace(/[\s.-]/g, "");
  const email = /[\w.+-]+@[\w-]+\.[\w.]+/.exec(text); if (email) facts["Email"] = email[0];
  const name = /(?:tên (?:em|anh|chị|mình|tôi) là|(?:em|anh|chị|mình|tôi) tên(?: là)?)\s+([\p{L} ]{2,30}?)(?=[,.!?\n]|$)/iu.exec(text);
  if (name) facts["Tên"] = name[1].trim();
  const addressMatch = /(?:địa chỉ(?: (?:em|anh|chị|mình|của \S+))?(?: là)?|giao (?:về|tới|đến|cho \S+ ở)|ship (?:về|tới|đến)|nhà (?:em|anh|chị|mình) ở)[:\s]+([^\n]{6,160})/i.exec(text);
  if (addressMatch) {
    const address = addressMatch[1].replace(/[\s,.!]*(?:nhé|nha|nhá|ạ|nhe|đó|nhen|với|giúp (?:em|mình)|luôn)?[\s.!?]*$/iu, "").trim();
    // Chỉ nhận khi giống địa chỉ thật (có số nhà hoặc đơn vị hành chính) và không phải câu hỏi
    // ("giao về đâu em nhớ không") — nếu không sẽ ghi đè địa chỉ đúng đã lưu.
    const isQuestion = /\?|(?<!\p{L})(?:đâu|gì|nào|không|ko|chưa|nhớ)(?!\p{L})/iu.test(address);
    const looksLikeAddress = /\d|(?<!\p{L})(?:đường|phố|phường|xã|quận|huyện|tp|thành phố|tỉnh|thôn|ấp|ngõ|hẻm|kiệt)(?!\p{L})/iu.test(address);
    if (address.length >= 6 && !isQuestion && looksLikeAddress) facts["Địa chỉ"] = address;
  }
  return facts;
}

// Tách dòng [[NHO: Khoá=giá trị; ...]] khỏi câu trả lời: { text (đã bỏ dòng ghi nhớ), facts }.
function splitMemoryNote(answer: string) {
  const note = MEMORY_NOTE.exec(answer);
  const text = answer.replace(/\[\[NHO:[\s\S]*?(?:\]\]|$)/g, "").trim();
  const facts: Record<string, string> = {};
  if (note) {
    for (const pair of note[1].split(";")) {
      const [rawKey, ...rawValue] = pair.split("="); const factKey = rawKey?.trim(), factValue = rawValue.join("=").trim();
      if (factKey && factValue && factKey.length <= 30 && !/^(?:không|chưa|n\/a|null|-)$/i.test(factValue)) facts[factKey] = factValue;
    }
  }
  return { text, facts };
}

// "08:00-22:00" theo giờ Việt Nam; trống = cả ngày.
function isWithinHours(hours: string) {
  const m = /^(\d\d):(\d\d)-(\d\d):(\d\d)$/.exec(String(hours || "").trim());
  if (!m) return true;
  const vnNow = new Date(Date.now() + 7 * 3600e3);
  const minutes = vnNow.getUTCHours() * 60 + vnNow.getUTCMinutes();
  const start = +m[1] * 60 + +m[2], end = +m[3] * 60 + +m[4];
  return start <= end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

// Câu ngắn hoặc chỉ trỏ ("cái này", "mẫu đó", "còn ko") — nghĩa nằm ở tin trước.
export function isTruncatedAnswer(text: string) {
  const t = String(text || "").trim();
  return t.length < 18 || /(?<!\p{L})(?:cái (?:này|đó|kia)|mẫu (?:này|đó|kia)|nó|loại (?:này|đó)|sp này)(?!\p{L})/iu.test(t);
}

// Một số model ghi lời tự nghĩ vào câu trả lời ("Người dùng hỏi phí ship - tôi sẽ trả lời ngắn gọn",
// "I'll keep it brief"). Bỏ các đoạn đầu kiểu đó, không bao giờ gửi cho khách.
export function stripThinking(text: string) {
  let s = String(text || "").replace(/<think>[\s\S]*?(?:<\/think>|$)/g, "").trim();
  const THINKING_PREFIX = /^(?:(?:người dùng|khách(?: hàng)?|user|the user)\s+(?:hỏi|muốn|đang|vừa|is|wants|asked|asks)|(?:tôi|mình|em) (?:sẽ|cần|nên) (?:trả lời|viết|giữ|kiểm tra)|i(?:'ll| will| should| need to| must)\b|let me\b|okay[,.]|ok[,.] |so the user\b|i'm going to\b)/iu;
  for (let i = 0; i < 3; i++) {
    const [head, ...rest] = s.split(/\n+/);
    if (!rest.length || !THINKING_PREFIX.test(head.trim())) break;
    s = rest.join("\n").trim();
  }
  // Câu tự nghĩ dính liền đầu đoạn: "I'll keep it brief. Dạ, ..." → cắt tới câu đầu tiên.
  s = s.replace(/^(?:(?:[Nn]gười dùng|[Tt]he user|[Uu]ser)[^.\n]{0,160}?[.\n]\s*|[Ii](?:'ll| will| should)[^.\n]{0,120}[.]\s*)+(?=\p{Lu})/u, "");
  // Zalo/FB hiện chữ thường: bỏ dấu markdown model hay chèn (**đậm**, # tiêu đề, `mã`).
  s = s.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/__([^_]+)__/g, "$1").replace(/^#{1,6}\s+/gm, "").replace(/`([^`]+)`/g, "$1");
  return s.trim();
}
