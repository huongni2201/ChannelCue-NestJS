import { extractImages } from "../lib/web-content.mjs";
import type { Channel } from "./channel.mjs";

export class WebChat implements Channel {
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
