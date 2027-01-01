import { http, jsonBody } from "../lib/http.mjs";
import { imageDataUri, extractImages } from "../lib/web-content.mjs";
import { reportSendFailure, sendImages, sendText } from "./shared.mjs";
import { sleep } from "./shared.mjs";
import type { Channel } from "./channel.mjs";
import { openIncoming, type Incoming } from "../domain/incoming.mjs";

/** Số ký tự tối đa của một tin Telegram. */
const MAX_TEXT = 4096;

// ---------------- Telegram (long polling, không cần tên miền) ----------------
// Token dạng "<id bot>:<bí mật>": đổi bí mật vẫn là một bot, đổi id là bot khác.
const botOf = (token: unknown) => String(token ?? "").split(":")[0];

export class Telegram implements Channel {
  readonly id = "telegram";

  readonly replyEngine: import("../domain/reply-engine.mjs").ReplyEngine;
  readonly inbox: import("../domain/inbox.mjs").Inbox;
  readonly getConfig: () => Record<string, any>;
  readonly reportError: (channel: string, error: string) => void;
  offset: number;
  polledToken: string;
  username: string;
  running: boolean;
  private chats = new Map<string, Promise<void>>();
  status: string;

  private readonly incoming: Incoming;

  constructor({ replyEngine, inbox, getConfig, reportError, incoming = openIncoming() }: Pick<Telegram, "replyEngine" | "inbox" | "getConfig" | "reportError"> & { incoming?: Incoming }) {
    this.incoming = incoming;
    incoming.on("telegram", (m, onSaved) => this.queueByChat(m, onSaved));
    this.replyEngine = replyEngine;
    this.inbox = inbox;
    this.getConfig = getConfig;
    this.reportError = reportError;
    this.offset = 0;
    this.polledToken = "";
    this.username = "";
    this.running = false;
    this.status = "chưa nối";
  }

  async send(contactId: string, text: string) {
    const token = this.getConfig().telegram?.token;
    if (!token) throw new Error("Telegram chưa kết nối.");
    await this._sendAll(token, contactId, text);
  }

  async _sendAll(token: string, contactId: string, fullText: string, reply?: unknown) {
    const { text, images } = extractImages(fullText);
    const callTelegram = async (command: string, body: Record<string, any>) => {
      const r = await http.post(`https://api.telegram.org/bot${token}/${command}`, { chat_id: contactId, reply_to_message_id: reply, ...body });
      const j = jsonBody(r);
      if (!j.ok) throw new Error("Telegram: " + (j.description || r.status));
    };
    await sendText(text, MAX_TEXT, (part) => callTelegram("sendMessage", { text: part }));
    await sendImages(this.inbox, this.reportError, "telegram", contactId, images, !!text, (photo) => callTelegram("sendPhoto", { photo }));
  }

  // Mỗi cuộc một chuỗi riêng: một khách chờ AI không chặn khách khác, tin trong cuộc vẫn đúng thứ tự.
  /** Trả về lời hứa xong khi tin này xử lý xong (khác với lúc hàng đợi của cuộc được nhả). */
  private queueByChat(m: Record<string, any>, onSaved: () => void) {
    const chat = String(m.chat.id);
    return new Promise<void>((resolve, reject) => {
      const next: Promise<void> = (this.chats.get(chat) ?? Promise.resolve())
        // Nhả hàng đợi ngay khi bộ trả lời đã nhận tin, để tin kế kịp gộp cùng cụm.
        .then(() => new Promise<void>((release) => {
          this.handleMessage(m, () => { onSaved(); release(); }).then(resolve, reject).finally(release);
        }))
        .finally(() => { if (this.chats.get(chat) === next) this.chats.delete(chat); });
      this.chats.set(chat, next);
    });
  }

  private async handleMessage(m: Record<string, any>, onQueued?: () => void) {
    const token = this.getConfig().telegram?.token;
    // Tin giữ từ bản cũ không ghi bot: coi là của bot đang nối.
    const bot: string = m.channelcue_bot ?? botOf(token);
    // Ảnh: m.photo (nhiều cỡ, lấy cỡ vừa ≤ 1280px) + chú thích ở m.caption.
    const messageText = m.text || m.caption || "";
    const isGroup = m.chat.type !== "private";
    const name = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(" ");
    // Tin gửi cho bot đã bị thay: chỉ ghi lại, không trả lời bằng bot khác.
    if (botOf(token) !== bot) {
      await this.inbox.recordMessage("telegram", m.chat.id, { role: "customer", text: (isGroup ? `${name}: ` : "") + (messageText || "[ảnh hoặc tệp]"), name: isGroup ? m.chat.title : name, messageId: `tg:${m.chat.id}:${m.message_id}`, ...(isGroup ? { kind: "group", sender: String(m.from?.id ?? name) } : {}) });
      if (!isGroup) await reportSendFailure(this.inbox, this.reportError, "telegram", m.chat.id, "tin này gửi cho bot Telegram cũ, app đã đổi sang bot khác");
      return;
    }
    if (!messageText && !m.photo?.length) {
      const labels: Record<string, string> = { voice: "[tin thoại]", audio: "[tệp âm thanh]", video: "[video]", video_note: "[video]", document: "[tệp]", location: "[vị trí]", contact: "[danh thiếp]", sticker: "[sticker]" };
      const kind = Object.keys(labels).find((k) => m[k]);
      if (kind) await this.inbox.recordMessage("telegram", m.chat.id, { role: "customer", text: isGroup ? `${name}: ${labels[kind]}` : labels[kind], name: isGroup ? m.chat.title : name, ...(isGroup ? { kind: "group", sender: String(m.from?.id ?? name) } : {}) });
      return;
    }
    const telegramConfig = this.getConfig().telegram || {};
    const isMentioned = !isGroup || (telegramConfig.replyInGroups && ((this.username && messageText.toLowerCase().includes("@" + this.username.toLowerCase())) || (this.username && m.reply_to_message?.from?.username === this.username) || (telegramConfig.mentionName && messageText.toLowerCase().includes(telegramConfig.mentionName.toLowerCase()))));
    if (!isMentioned) {
      await this.inbox.recordMessage("telegram", m.chat.id, { role: "customer", text: `${name}: ${m.photo ? "[ảnh] " : ""}${messageText}`, name: m.chat.title, kind: "group", sender: String(m.from?.id ?? name), messageId: `tg:${m.chat.id}:${m.message_id}` });
      return;
    }
    const images: string[] = [];
    if (m.photo?.length) {
      const photoSize = [...m.photo].reverse().find((p) => Math.max(p.width, p.height) <= 1280) || m.photo[0];
      const f = await http.get(`https://api.telegram.org/bot${token}/getFile`, { params: { file_id: photoSize.file_id } }).then(jsonBody, () => ({}));
      // Link tệp Telegram chứa token bot → luôn tải về đây, không bao giờ gửi link đi.
      const dataUri = f.ok && await imageDataUri(`https://api.telegram.org/file/bot${token}/${f.result.file_path}`);
      if (dataUri) images.push(dataUri);
    }
    if (!messageText && !images.length) {
      await this.inbox.recordMessage("telegram", m.chat.id, { role: "customer", text: isGroup ? `${name}: [ảnh không tải được]` : "[ảnh không tải được]", name: isGroup ? m.chat.title : name, messageId: `tg:${m.chat.id}:${m.message_id}`, ...(isGroup ? { kind: "group", sender: String(m.from?.id ?? name) } : {}) });
      return;
    }
    const answer = await this.replyEngine.reply("telegram", m.chat.id, messageText, {
      messageId: `tg:${m.chat.id}:${m.message_id}`, senderName: isGroup ? name : null,
      conversationName: isGroup ? m.chat.title : name, kind: isGroup ? "group" : "separate", senderId: isGroup ? m.from?.id : null, images, onQueued });
    if (!answer) return;
    // Đọc lại: chủ có thể đã đổi bot trong lúc AI soạn.
    const current = this.getConfig().telegram?.token;
    if (botOf(current) !== bot) return reportSendFailure(this.inbox, this.reportError, "telegram", m.chat.id, "bot Telegram đã đổi trong lúc soạn câu trả lời");
    await this._sendAll(current, m.chat.id, answer, isGroup ? m.message_id : undefined)
      .catch((err) => reportSendFailure(this.inbox, this.reportError, "telegram", m.chat.id, err.message));
  }

  async start() {
    if (this.running) return;
    this.running = true;
    while (this.running) {
      const token = this.getConfig().telegram?.token;
      if (!token) { this.status = "chưa nối"; await sleep(5000); continue; }
      try {
        // update_id là dãy riêng của từng bot: đổi token thì đọc lại từ đầu.
        if (token !== this.polledToken) { this.polledToken = token; this.offset = 0; this.username = ""; }
        // Trong nhóm cần username của bot để biết khi nào được gọi tên.
        if (!this.username && this.getConfig().telegram?.replyInGroups) {
          const me = (await http.get(`https://api.telegram.org/bot${token}/getMe`, { timeout: 15000 })).data;
          this.username = String(me?.result?.username || "");
        }
        const j = (await http.get(`https://api.telegram.org/bot${token}/getUpdates`, { params: { timeout: 50, offset: this.offset }, timeout: 60000 })).data;
        if (!j.ok) { this.status = "token sai"; await sleep(15000); continue; }
        this.status = "đang chạy";
        for (const u of j.result) {
          const m = u.message;
          if (m && !m.from?.is_bot) {
            // Tăng offset là báo Telegram "đã nhận": ghi tin xuống đĩa trước.
            const handle = await this.incoming.accept("telegram", [{ ...m, channelcue_bot: botOf(token) }]);
            void handle().catch((err) => this.reportError("telegram", err.message));
          }
          this.offset = u.update_id + 1;
        }
      } catch {
        this.status = "mất mạng, thử lại";
        await sleep(5000);
      }
    }
  }
}

// Khung chat trên website của khách: tin vào bằng POST /web/messages, tin ra (bot + nhân viên trả lời tay)
// nằm trong hộp chờ để khung chat hỏi lại mỗi vài giây. Hộp chỉ giữ trong bộ nhớ, 2 giờ.
