import { extractImages } from "../lib/web-content.mjs";
import { openReminded } from "../domain/reminded.mjs";
import type { Channel } from "./channel.mjs";

// shortcut: trần chung cả khung chat, đếm trong RAM (khởi động lại là tính lại); shop đông hơn thì đưa vào cấu hình.
const MAX_WEB_MESSAGES_PER_DAY = 500;
const MAX_PER_VISITOR_PER_DAY = 100;
const REPLY_WINDOW_MS = 24 * 3600e3;   // khung chat không có đăng nhập: không trả lại lịch sử cũ hơn

export class WebChat implements Channel {
  private day = "";
  private usedToday = 0;
  private usedByIp = new Map<string, number>();
  readonly id = "web";

  readonly replyEngine: import("../domain/reply-engine.mjs").ReplyEngine;
  readonly inbox: import("../domain/inbox.mjs").Inbox;
  readonly reportError: (channel: string, error: string) => void;
  status: string;

  constructor({ replyEngine, inbox, reportError }: Pick<WebChat, "replyEngine" | "inbox" | "reportError">) {
    this.replyEngine = replyEngine;
    this.inbox = inbox;
    this.reportError = reportError;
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

  /** Không đẩy gì: mọi nơi gọi send() đều ghi tin vào hộp thư, khung chat hỏi lấy từ đó. */
  async send() {}

  /** Câu trả lời khung chat chưa có, dạng widget đọc: { id, chu, anh }. */
  async pollMessages(contactId: string, after: number) {
    const rows = await this.inbox.repliesSince(`web:${contactId}`, after, Date.now() - REPLY_WINDOW_MS);
    return rows.map((r) => {
      const { text, images } = extractImages(r.text);
      return { id: Number(r.id), text: text, image: images };
    });
  }

  /** `messageId` do widget sinh: trình duyệt gửi lại cùng mã thì không trả lời lần nữa, kể cả sau khi mở lại app. */
  async receive(contactId: string, text: string, name?: string, messageId?: string) {
    if (messageId && !(await openReminded(this.inbox.db).add("web", `${contactId}:${messageId}`))) return;
    await this.replyEngine.reply("web", contactId, text, {
      messageId: `web:${contactId}:${messageId || Date.now()}`, conversationName: name || `Khách web ${contactId.slice(0, 4)}`, kind: "separate" });
  }
}
