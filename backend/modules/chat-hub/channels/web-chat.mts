import { extractImages } from "../lib/web-content.mjs";
import type { Channel } from "./channel.mjs";

// shortcut: trần chung cả khung chat, đếm trong RAM (khởi động lại là tính lại); shop đông hơn thì đưa vào cấu hình.
const MAX_WEB_MESSAGES_PER_DAY = 500;
const MAX_PER_VISITOR_PER_DAY = 100;

export class WebChat implements Channel {
  private day = "";
  private usedToday = 0;
  private usedByIp = new Map<string, number>();
  readonly id = "web";

  readonly replyEngine: import("../domain/reply-engine.mjs").ReplyEngine;
  readonly inbox: import("../domain/inbox.mjs").Inbox;
  readonly reportError: (channel: string, error: string) => void;
  mailboxes: Map<string, Record<string, any>[]>;
  lastMessageId: number;
  status: string;

  constructor({ replyEngine, inbox, reportError }: Pick<WebChat, "replyEngine" | "inbox" | "reportError">) {
    this.replyEngine = replyEngine;
    this.inbox = inbox;
    this.reportError = reportError;
    this.mailboxes = new Map();   // mã khách → [{ id, chu, anh, luc }] (hình dạng widget đọc qua /web/poll)
    this.lastMessageId = Date.now();
    this.status = "sẵn sàng";
  }

  /** Chặn script đốt tiền AI bằng nhiều IP/mã khách: đếm chung mọi tin trong ngày. */
  allowToday(ip: string, now = Date.now()) {
    const today = new Date(now).toLocaleDateString("sv-SE");
    if (today !== this.day) { this.day = today; this.usedToday = 0; this.usedByIp.clear(); }
    // Một máy không được dùng hết lượt chung của mọi khách.
    const mine = (this.usedByIp.get(ip) || 0) + 1;
    if (mine > MAX_PER_VISITOR_PER_DAY) return false;
    this.usedByIp.set(ip, mine);
    return this.usedToday++ < MAX_WEB_MESSAGES_PER_DAY;
  }

  async send(contactId: string, fullText: string) {
    const { text, images } = extractImages(fullText);
    const mailbox = this.mailboxes.get(contactId) || [];
    mailbox.push({ id: ++this.lastMessageId, chu: text, anh: images, luc: Date.now() });
    this.mailboxes.set(contactId, mailbox.slice(-50));
  }

  pollMessages(contactId: string, after: number) {
    const cutoff = Date.now() - 2 * 3600e3;
    for (const [k, mailbox] of this.mailboxes) if (!mailbox.length || mailbox[mailbox.length - 1].luc < cutoff) this.mailboxes.delete(k);
    return (this.mailboxes.get(contactId) || []).filter((t) => t.id > after);
  }

  async receive(contactId: string, text: string, name?: string) {
    const answer = await this.replyEngine.reply("web", contactId, text, {
      messageId: `web:${contactId}:${Date.now()}`, conversationName: name || `Khách web ${contactId.slice(0, 4)}`, kind: "rieng" });
    if (answer) await this.send(contactId, answer);
  }
}
