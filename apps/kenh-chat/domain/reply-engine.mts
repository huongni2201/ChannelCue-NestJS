// Bộ não chung cho mọi kênh: nhận (kênh, cuộc, chữ) → trả lời bằng RevidAPI.
//
// Giữ token thấp, vì mỗi tin nhắn của khách hàng là một lượt tính tiền:
// - Lịch sử chỉ lấy LICH_SU_TOI_DA tin gần nhất trong hộp thư, mỗi tin cắt CHU_MOI_TIN ký tự.
// - Tài liệu chỉ gửi vài đoạn khớp nhất (kho-tai-lieu.mjs), không gửi cả file.
// - Tìm không ra đoạn nào thì mới nhờ model viết thêm từ khoá đồng nghĩa (~60 token)
//   rồi tìm lại: "ship ra Hà Nội" vẫn tìm thấy "giao hàng các tỉnh".
// - Trả lời giới hạn max_tokens; chỉ dẫn hệ thống ngắn và cố định để cổng cache được.
import { parseTaskCommand } from "./owner-report.mjs";
import fs from "node:fs";
import { stripDiacritics } from "../lib/text.mjs";
import { expandLinks, imageDataUri } from "../lib/web-content.mjs";

const MAX_HISTORY = 6;
const MAX_CHARS_PER_MESSAGE = 500;
const MAX_SEARCH_CHARS = 1500;   // phần dùng để tìm tài liệu
const MAX_AI_INPUT_CHARS = 3800;    // tin + nội dung link đã đọc

export class ReplyEngine {
  constructor({ getConfig, patchConfig, knowledgeBase, inbox, logEvent, tickets }) {
    Object.assign(this, { getConfig, patchConfig, knowledgeBase, inbox, logEvent, tickets });
    this.sendVia = null;          // (kenh, ma, chu, loai) => Promise — server.mjs gắn, để gửi tin cho chủ/khách
    this.seenMessages = new Map();     // chống xử lý trùng một tin (webhook gửi lại)
    this.lastReplyAt = new Map();    // chống spam: một cuộc tối đa 1 lượt / 3 giây
    this.recentImages = new Map();
    this.inFlight = new Map();
    this.answerCache = new Map();    // câu hỏi chung (giá, ship, giờ mở cửa…) → câu trả lời, 6 giờ  // khoá cuộc -> { anh, luc }: ảnh vừa gửi, gắn vào câu hỏi ngay sau
  }

  isDuplicate(messageId) {
    if (!messageId) return false;
    const bay = Date.now();
    for (const [k, t] of this.seenMessages) if (bay - t > 600000) this.seenMessages.delete(k);
    if (this.seenMessages.has(messageId)) return true;
    this.seenMessages.set(messageId, bay);
    return false;
  }

  // Mọi lượt AI đi qua /v1/kenh-chat/* của RevidAPI: cách dựng prompt, chống bịa, mở rộng
  // từ khoá nằm trên máy chủ RevidAPI. Máy này chỉ gửi tin nhắn + vài đoạn tài liệu đã tìm sẵn.
  async callApi(config, path, body, timeoutMs) {
    const r = await fetch(config.coSo.replace(/\/$/, "") + "/v1/kenh-chat/" + path, {
      method: "POST",
      headers: { Authorization: "Bearer " + config.khoa, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j?.error?.message || `HTTP ${r.status}`); e.ma = r.status; throw e; }
    return {
      chu: stripThinking(j?.choices?.[0]?.message?.content),
      token: Number(j?.usage?.prompt_tokens || 0) + Number(j?.usage?.completion_tokens || 0),
    };
  }

  // Tìm đoạn tài liệu; ít kết quả thì nhờ máy chủ viết thêm từ khoá đồng nghĩa rồi tìm lại.
  async searchDocuments(config, cau) {
    let doan = await this.knowledgeBase.search(cau);
    let token = 0;
    if (!doan.length && (await this.knowledgeBase.list()).length) {   // đã có đoạn khớp thì khỏi gọi thêm (nhanh hơn ~3–5 giây)
      try {
        const r = await this.callApi(config, "tu-khoa", { cau: cau.slice(0, 300) }, 12000);
        token = r.token;
        const extra = r.chu.split(/[,\n;]/).map((x) => x.trim()).filter(Boolean).slice(0, 12);
        const moi = await this.knowledgeBase.search(cau, extra);
        if (moi.length > doan.length) doan = moi;
      } catch { /* mở rộng hỏng/chậm thì dùng kết quả cũ — không bắt khách chờ */ }
    }
    // Giá/tồn thật từ bảng Kho của bảng quản lý — đứng đầu, vì khách hỏi giá nhiều nhất.
    const hang = await this.erp?.findProducts(cau);
    if (hang) doan = [{ nguon: hang.nguon, chu: hang.chu }, ...doan].slice(0, 4);
    return { doan, token };
  }

  /**
   * Ghi tin của khách vào hộp thư, rồi trả câu trả lời (hoặc null khi không nên trả lời).
   * `ma` là mã cuộc trong kênh (threadId Zalo, chat_id Telegram, "page:psid" Fanpage…).
   */
  async reply(channel, contactId, text, { maTin: messageId, tenNguoi: senderName, tenCuoc: conversationName, loai: kind, maNguoi: senderId, anh: images = [] } = {}) {
    const config = this.getConfig();
    text = String(text || "").trim();
    images = (images || []).filter(Boolean).slice(0, 2);   // data URI hoặc link https của ảnh khách gửi
    if ((!text && !images.length) || this.isDuplicate(messageId)) return null;
    const ownerReply = await this.handleOwnerMessage(channel, contactId, text, conversationName || senderName);
    if (ownerReply !== undefined) return ownerReply;
    const loggedText = [images.length ? `[${images.length} ảnh]` : "", text].filter(Boolean).join(" ");
    const key = await this.inbox.recordMessage(channel, contactId, { vai: "khach", chu: (senderName ? `${senderName}: ` : "") + loggedText, ten: conversationName, loai: kind });

    if (!config.bat) return null;
    if (await this.inbox.isTakenOver(key)) return null;           // nhân viên đang trả lời tay
    if (config.botImKhiGiao && (await this.inbox.getConversation(key))?.giao) return null;   // cuộc đã có người phụ trách
    if ((config.boQua || []).includes(key)) return null;
    if (!isWithinHours(config.gio)) return await this.recordBotMessage(key, config.ngoaiGio);

    // Khách hay gửi ảnh rồi gõ ngay "cái này giá sao": tin thứ hai trước đây bị bỏ vì chống spam.
    // Nay chờ cho đủ 3 giây rồi vẫn trả lời; chỉ bỏ khi dồn quá nhiều tin.
    const cho = 3000 - (Date.now() - (this.lastReplyAt.get(key) || 0));
    if (cho > 0) {
      if ((this.inFlight.get(key) || 0) >= 2) return null;
      this.inFlight.set(key, (this.inFlight.get(key) || 0) + 1);
      await new Promise((r) => setTimeout(r, cho));
      this.inFlight.set(key, this.inFlight.get(key) - 1);
    }
    this.lastReplyAt.set(key, Date.now());
    if (images.length) this.recentImages.set(key, { anh: images, luc: Date.now() });
    else if (this.recentImages.get(key)?.luc > Date.now() - 120000) { images = this.recentImages.get(key).anh; this.recentImages.delete(key); }

    // Câu hỏi giống câu "hỏi nhanh" đã soạn sẵn → trả ngay, 0 token.
    const quickAnswer = images.length ? null : findQuickAnswer(config.hoiNhanh, text);
    if (quickAnswer) return await this.recordBotMessage(key, quickAnswer, { token: 0, nguon: "hỏi nhanh" });

    // Link trong tin: đọc trang ngay trên máy này rồi ghép vào tin gửi AI (trước đây AI chỉ thấy chữ URL).
    const lk = await expandLinks(text).catch(() => ({ chu: text, anh: [] }));
    for (const u of lk.anh) if (images.length < 2) { const d = await imageDataUri(u, { giuLink: true }); if (d) images.push(d); }
    const incomingText = text.replace(/https?:\/\/\S+/g, " ").trim().slice(0, MAX_SEARCH_CHARS) || text.slice(0, MAX_SEARCH_CHARS);
    // Câu cụt ("cái này còn ko", "size M thì sao") không đủ từ để tìm: ghép tin khách vừa nhắn trước đó.
    const previous = (await this.inbox.recentMessages(key, 4)).slice(0, -1).reverse().find((t) => t.vai === "khach")?.chu || "";
    const searchText = isTruncatedAnswer(incomingText) && previous ? `${previous.replace(/https?:\/\/\S+|\[\d ảnh\]/g, " ").slice(0, 300)} ${incomingText}` : incomingText;
    // Câu hỏi chung, không ảnh/link, không phụ thuộc câu trước → dùng lại câu trả lời cũ, 0 token.
    const cacheKey = !images.length && !lk.anh.length && lk.chu === text && !isTruncatedAnswer(incomingText) ? stripDiacritics(incomingText.toLowerCase()).replace(/[^a-z0-9]+/g, " ").trim() + "|" + (await this.knowledgeBase.list()).map((d) => d.ten + d.kyTu).join(",") + "|" + (await this.erp?.catalogVersion() || 0) : null;
    const daDem = cacheKey && this.answerCache.get(cacheKey);
    if (daDem && Date.now() - daDem.luc < 6 * 3600e3) return await this.recordBotMessage(key, daDem.chu, { token: 0, nguon: "nhớ đệm" });
    const { doan, token: searchTokens } = searchText ? await this.searchDocuments(config, searchText, channel) : { doan: [], token: 0 };
    const coKho = (await this.knowledgeBase.list()).length > 0 || ((await this.erp?.listProducts())?.length || 0) > 0;
    const laCauHoi = /\?|(?<!\p{L})(?:không|ko|k|chưa|gì|nào|sao|bao nhiêu|bao lâu|mấy|đâu|có .+ ko)(?!\p{L})/iu.test(incomingText);
    if (coKho && !doan.length && laCauHoi) {
      await this.inbox.saveLesson(incomingText, "", "thieu", key);   // chủ bổ sung → bot học
      // Tài liệu không có gì: đừng để AI đoán. Hỏi chủ, báo khách chờ.
      if (await this.askOwner(key, incomingText, conversationName || senderName, kind)) return await this.recordBotMessage(key, config.cauCho || DEFAULT_HOLD_REPLY);
    }
    // Bộ nhớ theo NGƯỜI: Fanpage psid / Zalo uid / Telegram id. Nhóm: người gửi; 1-1: chính cuộc chat.
    const person = senderId ? `${channel}:${senderId}` : key;
    // Bộ nhớ khách: tự ghi SĐT, email, tên tự xưng khi khách nhắn; nhân viên sửa thêm trong hộp thư.
    const captured = {};
    const phone = /(?:\+?84|0)(?:[\s.-]?\d){9}\b/.exec(text); if (phone) captured["SĐT"] = phone[0].replace(/[\s.-]/g, "");
    const mail = /[\w.+-]+@[\w-]+\.[\w.]+/.exec(text); if (mail) captured["Email"] = mail[0];
    const name = /(?:tên (?:em|anh|chị|mình|tôi) là|(?:em|anh|chị|mình|tôi) tên(?: là)?)\s+([\p{L} ]{2,30}?)(?=[,.!?\n]|$)/iu.exec(text);
    if (name) captured["Tên"] = name[1].trim();
    const dc = /(?:địa chỉ(?: (?:em|anh|chị|mình|của \S+))?(?: là)?|giao (?:về|tới|đến|cho \S+ ở)|ship (?:về|tới|đến)|nhà (?:em|anh|chị|mình) ở)[:\s]+([^\n]{6,160})/i.exec(text);
    if (dc) {
      const s = dc[1].replace(/[\s,.!]*(?:nhé|nha|nhá|ạ|nhe|đó|nhen|với|giúp (?:em|mình)|luôn)?[\s.!?]*$/iu, "").trim();
      // Chỉ nhận khi giống địa chỉ thật (có số nhà hoặc đơn vị hành chính) và không phải câu hỏi
      // ("giao về đâu em nhớ không") — nếu không sẽ ghi đè địa chỉ đúng đã lưu.
      const laHoi = /\?|(?<!\p{L})(?:đâu|gì|nào|không|ko|chưa|nhớ)(?!\p{L})/iu.test(s);
      const giongDiaChi = /\d|(?<!\p{L})(?:đường|phố|phường|xã|quận|huyện|tp|thành phố|tỉnh|thôn|ấp|ngõ|hẻm|kiệt)(?!\p{L})/iu.test(s);
      if (s.length >= 6 && !laHoi && giongDiaChi) captured["Địa chỉ"] = s;
    }
    const cu = await this.inbox.readMemory(person);
    const displayName = kind === "nhom" ? senderName : conversationName;
    if (!captured["Tên"] && !cu["Tên"] && displayName) captured["Tên"] = String(displayName).replace(/ · .*$/, "");
    const memory = Object.keys(captured).length ? await this.inbox.saveMemory(person, captured) : cu;
    // Lịch sử từ hộp thư, bỏ tin vừa ghi.
    const ls = (await this.inbox.recentMessages(key, MAX_HISTORY + 1)).slice(0, -1).map((t) => ({
      role: t.vai === "khach" ? "user" : "assistant", content: t.chu.slice(0, MAX_CHARS_PER_MESSAGE),
    }));
    const body = (model) => ({
      cau: lk.chu.slice(0, MAX_AI_INPUT_CHARS), anh: images.length ? images : undefined, doan: doan.map((d) => d.chu), co_tai_lieu: coKho, vai_tro: config.vaiTro, lich_su: ls,
      ten_nguoi: senderName || undefined, ghi_nho: memory, kenh: channel, model, max_tokens: Math.max(config.toiDaRa || 800, 600),
    });

    try {
      // Khách chờ tối đa ~12 giây: nguồn đôi khi trễ 30 giây+. Quá hạn thì thử một lần bằng
      // model dự phòng do chủ bot chọn (Cách trả lời → Nâng cao).
      let r;
      try {
        r = await this.callApi(config, "tra-loi", body(config.model), (config.hanGiay || 12) * 1000);
      } catch (e) {
        if (e.ma || !config.modelDuPhong || config.modelDuPhong === config.model) throw e;
        r = await this.callApi(config, "tra-loi", body(config.modelDuPhong), 30000);
      }
      // Máy chủ cho model ghi thêm điều mới biết về khách vào dòng [[NHO: Khoá=giá trị; ...]] — tách ra, không gửi khách.
      const m = /\[\[NHO:([\s\S]*?)\]\]/.exec(r.chu);
      r.chu = r.chu.replace(/\[\[NHO:[\s\S]*?(?:\]\]|$)/g, "").trim();
      if (m) {
        const extra = {};
        for (const cap of m[1].split(";")) {
          const [k, ...v] = cap.split("="); const kk = k?.trim(), vv = v.join("=").trim();
          if (kk && vv && kk.length <= 30 && !/^(?:không|chưa|n\/a|null|-)$/i.test(vv)) extra[kk] = vv;
        }
        if (Object.keys(extra).length) await this.inbox.saveMemory(person, extra);
      }
      this.loiGoi = "";
      if (!r.chu) return null;
      if (coKho && doan.length && /chưa có thông tin|không có thông tin|chưa rõ|để em (?:kiểm tra|báo)/iu.test(r.chu))
      { await this.inbox.saveLesson(incomingText, "", "thieu", key);   // tìm thấy đoạn nhưng không đúng ý → vẫn là chỗ tài liệu thiếu
        await this.askOwner(key, incomingText, conversationName || senderName, kind); }
      // Chỉ đệm câu không nhắc tên/thông tin riêng của khách.
      if (cacheKey && doan.length && !Object.values(memory || {}).some((v) => v && r.chu.includes(String(v)))) {
        if (this.answerCache.size > 300) this.answerCache.delete(this.answerCache.keys().next().value);
        this.answerCache.set(cacheKey, { chu: r.chu, luc: Date.now() });
      }
      return await this.recordBotMessage(key, r.chu, { token: r.token + searchTokens, nguon: [...new Set(doan.map((d) => d.nguon))].join(", ") });
    } catch (e) {
      this.logEvent({ kenh: channel, cuoc: contactId, vao: text, loi: e.message });
      if (e.ma === 403) { this.loiGoi = e.message; return null; }   // key không thuộc gói Pro: bot im, panel báo
      return e.ma === 402 ? null : await this.recordBotMessage(key, config.khiLoi);
    }
  }

  // Bot không trả lời được → gửi câu hỏi cho chủ qua Zalo/Telegram cá nhân, kèm số vé #NNNN.
  // Trả true khi đã báo được chủ.
  async askOwner(key, question, name, kind) {
    const config = this.getConfig(), bc = config.baoChu;
    if (!config.chuyenChu || !bc?.kenh || !this.sendVia || kind === "nhom") return false;
    // Khách hỏi dồn nhiều câu: một vé đang mở cho cuộc này trong 10 phút thì gộp vào, không báo chủ liên tục.
    const { so: count } = await this.tickets.create(key, question, name);
    const [channel] = key.split(":");
    const channelName = { zalo: "Zalo", zalo2: "Zalo 2", zalo3: "Zalo 3", "zalo-oa": "Zalo OA", fb: "Fanpage", telegram: "Telegram", web: "Web" }[channel] || channel;
    try {
      await this.sendVia(bc.kenh, bc.ma, `#${count} · ${name || "Khách"} (${channelName}) hỏi:\n${question.slice(0, 600)}\n\nTrả lời khách: gõ #${count} rồi nội dung.`);
      return true;
    } catch (e) {
      this.logEvent({ kenh: "chu", loi: "Không báo được chủ: " + e.message });
      return false;
    }
  }

  // Tin đến từ cuộc chat của chủ (hoặc mã nối chủ). Trả undefined khi KHÔNG phải tin của chủ.
  async handleOwnerMessage(channel, contactId, text, name) {
    const config = this.getConfig();
    if (config.maChu && text.trim().toUpperCase() === config.maChu && this.patchConfig) {
      this.patchConfig({ baoChu: { kenh: channel, ma: String(contactId), ten: name || "", luc: Date.now() } });
      return "Đã nối. Từ giờ câu khách hỏi mà bot chưa trả lời được sẽ gửi về đây kèm số #. Trả lời khách bằng cách gõ: #số nội dung";
    }
    const bc = config.baoChu, isOwner = bc && bc.kenh === channel && bc.ma === String(contactId);
    // Nhân viên tự nối: "#toi NV01" (mã nhân viên trên bảng Nhân sự). Sau đó dùng #ds, #xong cho việc của mình.
    const toi = this.erp && /^#\s?t[oôố]i\s+(\S+)$/i.exec(text.trim());
    if (toi && !isOwner) {
      const nv = (await this.erp.readAll("revidapi-nhansu", "nhanVien")).find((n) => String(n.ma || "").toUpperCase() === toi[1].toUpperCase());
      if (!nv) return `Không thấy nhân viên mã ${toi[1]}. Hỏi chủ mã của mình trên bảng Nhân sự.`;
      this.patchConfig({ nvKenh: { ...(config.nvKenh || {}), [nv.id]: { kenh: channel, ma: String(contactId), luc: Date.now() } } });
      return `Chào ${nv.ten}. Từ giờ việc chủ giao và nhắc hạn sẽ gửi về đây. Gõ #ds xem việc của mình, #xong <mã> khi xong.`;
    }
    const staffId = !isOwner && Object.entries(config.nvKenh || {}).find(([, k]) => k.kenh === channel && k.ma === String(contactId))?.[0];
    if (!isOwner && !staffId) return undefined;
    const result = this.erp ? await parseTaskCommand(this.erp, text, Date.now(), staffId || null) : null;
    if (result) return await this.notifyTask(result, staffId, config);
    if (!isOwner) return /^#/.test(text.trim()) ? "Gõ #ds xem việc của mình, #xong <mã> khi xong." : undefined;
    const m = /^#\s?(\d{3,6})\s+([\s\S]+)$/.exec(text.trim());
    if (!m) return /^#/.test(text.trim()) ? "Gõ đúng dạng: #số nội dung (ví dụ: #1001 Dạ bên em có ship COD ạ)" : null;
    const v = await this.tickets.get(m[1]);
    if (!v) return `Không thấy vé #${m[1]} (vé chỉ giữ 3 ngày).`;
    const traLoi = m[2].trim();
    const [customerChannel, ...customerIdParts] = v.khoa.split(":");
    const c = await this.inbox.getConversation(v.khoa);
    return this.sendVia(customerChannel, customerIdParts.join(":"), traLoi, c?.loai).then(async () => {
      await this.inbox.recordMessage(customerChannel, customerIdParts.join(":"), { vai: "nhan_vien", chu: traLoi, nguon: "Chủ shop" });
      // Hộp thư tự ghép hỏi–đáp cho bot học khi trả lời trong 30 phút; quá thì ghép theo vé.
      if (Date.now() - v.luc >= 30 * 60e3) await this.inbox.saveLesson(v.hoi, traLoi, "cho", v.khoa);
      await this.tickets.close(m[1]);
      return `Đã gửi cho ${v.ten || "khách"} (#${m[1]}). Câu này đã vào mục chờ duyệt để bot học.`;
    }).catch((e) => `Chưa gửi được cho khách #${m[1]}: ${e.message}`);
  }

  // Sau lệnh việc: báo người được giao (chủ giao) hoặc báo chủ (nhân viên đóng việc). Lỗi gửi không chặn câu trả lời.
  async notifyTask(result, staffId, config) {
    if (typeof result === "string") return result;
    const v = result.viec, k = !staffId && v.nguoiId && (config.nvKenh || {})[v.nguoiId], bc = config.baoChu;
    if (k && /^Đã tạo/.test(result.tra)) this.sendVia?.(k.kenh, k.ma, `📌 Việc mới từ chủ: ${v.ten}${v.han ? " (hạn " + v.han.split("-").reverse().slice(0, 2).join("/") + ")" : ""}. Xong gõ: #xong ${String(v.id).slice(-4)}`).catch(() => {});
    if (staffId && bc?.kenh) this.sendVia?.(bc.kenh, bc.ma, `✅ ${(await this.erp.readAll("revidapi-nhansu", "nhanVien")).find((n) => n.id === staffId)?.ten || "Nhân viên"} báo xong: ${v.ten}`).catch(() => {});
    return result.tra + (k ? " Đã báo cho người nhận." : !staffId && v.nguoiId && /^Đã tạo/.test(result.tra) ? " (Người này chưa nối chat nên chưa được báo.)" : "");
  }

  async recordBotMessage(key, text, extra = {}) {
    if (!text) return null;
    const [channel, ...contactId] = key.split(":");
    await this.inbox.recordMessage(channel, contactId.join(":"), { vai: "bot", chu: text, ...extra });
    return text;
  }
}

const DEFAULT_HOLD_REPLY = "Dạ câu này em xin phép kiểm tra lại rồi báo anh/chị ngay ạ.";

function findQuickAnswer(list, text) {
  const c = stripDiacritics(text.toLowerCase()).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  for (const h of list || []) {
    const tu = String(h.khi || "").split("|").map((x) => stripDiacritics(x.toLowerCase()).trim()).filter(Boolean);
    if (tu.some((t) => c === t || c.includes(t))) return h.tra;
  }
  return null;
}

// "08:00-22:00" theo giờ Việt Nam; trống = cả ngày.
function isWithinHours(hour) {
  const m = /^(\d\d):(\d\d)-(\d\d):(\d\d)$/.exec(String(hour || "").trim());
  if (!m) return true;
  const vn = new Date(Date.now() + 7 * 3600e3);
  const minutes = vn.getUTCHours() * 60 + vn.getUTCMinutes();
  const a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
  return a <= b ? minutes >= a && minutes < b : minutes >= a || minutes < b;
}

// Câu ngắn hoặc chỉ trỏ ("cái này", "mẫu đó", "còn ko") — nghĩa nằm ở tin trước.
export function isTruncatedAnswer(c) {
  const t = String(c || "").trim();
  return t.length < 18 || /(?<!\p{L})(?:cái (?:này|đó|kia)|mẫu (?:này|đó|kia)|nó|loại (?:này|đó)|sp này)(?!\p{L})/iu.test(t);
}

// Một số model ghi lời tự nghĩ vào câu trả lời ("Người dùng hỏi phí ship - tôi sẽ trả lời ngắn gọn",
// "I'll keep it brief"). Bỏ các đoạn đầu kiểu đó, không bao giờ gửi cho khách.
export function stripThinking(text) {
  let s = String(text || "").replace(/<think>[\s\S]*?(?:<\/think>|$)/g, "").trim();
  const THINKING_PREFIX = /^(?:(?:người dùng|khách(?: hàng)?|user|the user)\s+(?:hỏi|muốn|đang|vừa|is|wants|asked|asks)|(?:tôi|mình|em) (?:sẽ|cần|nên) (?:trả lời|viết|giữ|kiểm tra)|i(?:'ll| will| should| need to| must)\b|let me\b|okay[,.]|ok[,.] |so the user\b|i'm going to\b)/iu;
  for (let i = 0; i < 3; i++) {
    const [head, ...con] = s.split(/\n+/);
    if (!con.length || !THINKING_PREFIX.test(head.trim())) break;
    s = con.join("\n").trim();
  }
  // Câu tự nghĩ dính liền đầu đoạn: "I'll keep it brief. Dạ, ..." → cắt tới câu đầu tiên.
  s = s.replace(/^(?:(?:[Nn]gười dùng|[Tt]he user|[Uu]ser)[^.\n]{0,160}?[.\n]\s*|[Ii](?:'ll| will| should)[^.\n]{0,120}[.]\s*)+(?=\p{Lu})/u, "");
  // Zalo/FB hiện chữ thường: bỏ dấu markdown model hay chèn (**đậm**, # tiêu đề, `mã`).
  s = s.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/__([^_]+)__/g, "$1").replace(/^#{1,6}\s+/gm, "").replace(/`([^`]+)`/g, "$1");
  return s.trim();
}
