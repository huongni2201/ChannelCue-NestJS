import { extractImages } from "../lib/web-content.mjs";
import type { Channel } from "./channel.mjs";

export class WebChat implements Channel {
  readonly id = "web";

  constructor({ replyEngine, inbox, reportError }) {
    Object.assign(this, { replyEngine, inbox, reportError });
    this.mailboxes = new Map();   // ma khách → [{ id, chu, anh, luc }]
    this.lastMessageId = Date.now();
    this.status = "sẵn sàng";
  }

  async send(contactId, fullText) {
    const { chu: text, anh: images } = extractImages(fullText);
    const list = this.mailboxes.get(contactId) || [];
    list.push({ id: ++this.lastMessageId, chu: text, anh: images, luc: Date.now() });
    this.mailboxes.set(contactId, list.slice(-50));
  }

  pollMessages(contactId, after) {
    const han = Date.now() - 2 * 3600e3;
    for (const [k, list] of this.mailboxes) if (!list.length || list[list.length - 1].luc < han) this.mailboxes.delete(k);
    return (this.mailboxes.get(contactId) || []).filter((t) => t.id > after);
  }

  async receive(contactId, text, name) {
    const ra = await this.replyEngine.reply("web", contactId, text, {
      maTin: `web:${contactId}:${Date.now()}`, tenCuoc: name || `Khách web ${contactId.slice(0, 4)}`, loai: "rieng" });
    if (ra) await this.send(contactId, ra);
  }
}
