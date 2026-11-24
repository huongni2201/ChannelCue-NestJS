import { extractImages } from "../lib/web-content.mjs";
import type { Channel } from "./channel.mjs";

export class WebChat implements Channel {
  readonly id = "web";

  constructor({ replyEngine, inbox, reportError }) {
    Object.assign(this, { replyEngine, inbox, reportError });
    this.mailboxes = new Map();   // mã khách → [{ id, chu, anh, luc }] (hình dạng widget đọc qua /web/poll)
    this.lastMessageId = Date.now();
    this.status = "sẵn sàng";
  }

  async send(contactId, fullText) {
    const { text, images } = extractImages(fullText);
    const mailbox = this.mailboxes.get(contactId) || [];
    mailbox.push({ id: ++this.lastMessageId, chu: text, anh: images, luc: Date.now() });
    this.mailboxes.set(contactId, mailbox.slice(-50));
  }

  pollMessages(contactId, after) {
    const cutoff = Date.now() - 2 * 3600e3;
    for (const [k, mailbox] of this.mailboxes) if (!mailbox.length || mailbox[mailbox.length - 1].luc < cutoff) this.mailboxes.delete(k);
    return (this.mailboxes.get(contactId) || []).filter((t) => t.id > after);
  }

  async receive(contactId, text, name) {
    const answer = await this.replyEngine.reply("web", contactId, text, {
      messageId: `web:${contactId}:${Date.now()}`, conversationName: name || `Khách web ${contactId.slice(0, 4)}`, kind: "rieng" });
    if (answer) await this.send(contactId, answer);
  }
}
