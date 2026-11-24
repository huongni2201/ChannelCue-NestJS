import { imageDataUri, extractImages } from "../lib/web-content.mjs";
import { reportSendFailure } from "./shared.mjs";
import { sleep } from "./shared.mjs";
import type { Channel } from "./channel.mjs";

// ---------------- Telegram (long polling, không cần tên miền) ----------------
export class Telegram implements Channel {
  readonly id = "telegram";

  constructor({ replyEngine, inbox, getConfig, reportError }) {
    Object.assign(this, { replyEngine, inbox, getConfig, reportError });
    this.offset = 0;
    this.running = false;
    this.status = "chưa nối";
  }

  async send(contactId, text) {
    const token = this.getConfig().telegram?.token;
    if (!token) throw new Error("Telegram chưa kết nối.");
    await this._sendAll(token, contactId, text);
  }

  async _sendAll(token, contactId, fullText, reply) {
    const { text, images } = extractImages(fullText);
    const callTelegram = async (command, body) => {
      const r = await fetch(`https://api.telegram.org/bot${token}/${command}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: contactId, reply_to_message_id: reply, ...body }),
      });
      const j = await r.json().catch(() => ({}));
      if (!j.ok) throw new Error("Telegram: " + (j.description || r.status));
    };
    if (text) await callTelegram("sendMessage", { text });
    for (const photo of images) await callTelegram("sendPhoto", { photo });
  }

  async start() {
    if (this.running) return;
    this.running = true;
    while (this.running) {
      const token = this.getConfig().telegram?.token;
      if (!token) { this.status = "chưa nối"; await sleep(5000); continue; }
      try {
        const r = await fetch(`https://api.telegram.org/bot${token}/getUpdates?timeout=50&offset=${this.offset}`,
                              { signal: AbortSignal.timeout(60000) });
        const j = await r.json();
        if (!j.ok) { this.status = "token sai"; await sleep(15000); continue; }
        this.status = "đang chạy";
        for (const u of j.result) {
          this.offset = u.update_id + 1;
          const m = u.message;
          if (!m || m.from?.is_bot) continue;
          // Ảnh: m.photo (nhiều cỡ, lấy cỡ vừa ≤ 1280px) + chú thích ở m.caption.
          const messageText = m.text || m.caption || "";
          if (!messageText && !m.photo?.length) continue;
          const isGroup = m.chat.type !== "private";
          const name = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(" ");
          const telegramConfig = this.getConfig().telegram || {};
          const isMentioned = !isGroup || (telegramConfig.replyInGroups && (messageText.includes("@") || (telegramConfig.mentionName && messageText.toLowerCase().includes(telegramConfig.mentionName.toLowerCase()))));
          if (!isMentioned) {
            await this.inbox.recordMessage("telegram", m.chat.id, { role: "khach", text: `${name}: ${m.photo ? "[ảnh] " : ""}${messageText}`, name: m.chat.title, kind: "nhom" });
            continue;
          }
          const images = [];
          if (m.photo?.length) {
            const photoSize = [...m.photo].reverse().find((p) => Math.max(p.width, p.height) <= 1280) || m.photo[0];
            const f = await fetch(`https://api.telegram.org/bot${token}/getFile?file_id=${photoSize.file_id}`).then((r) => r.json()).catch(() => ({}));
            // Link tệp Telegram chứa token bot → luôn tải về đây, không bao giờ gửi link đi.
            const dataUri = f.ok && await imageDataUri(`https://api.telegram.org/file/bot${token}/${f.result.file_path}`);
            if (dataUri) images.push(dataUri);
          }
          const answer = await this.replyEngine.reply("telegram", m.chat.id, messageText, {
            messageId: `tg:${m.chat.id}:${m.message_id}`, senderName: isGroup ? name : null,
            conversationName: isGroup ? m.chat.title : name, kind: isGroup ? "nhom" : "rieng", senderId: isGroup ? m.from?.id : null, images });
          if (answer) await this._sendAll(token, m.chat.id, answer, isGroup ? m.message_id : undefined)
            .catch((err) => reportSendFailure(this.inbox, this.reportError, "telegram", m.chat.id, err.message));
        }
      } catch {
        this.status = "mất mạng, thử lại";
        await sleep(5000);
      }
    }
  }
}

// Khung chat trên website của khách: tin vào bằng POST /web/tin, tin ra (bot + nhân viên trả lời tay)
// nằm trong hộp chờ để khung chat hỏi lại mỗi vài giây. Hộp chỉ giữ trong bộ nhớ, 2 giờ.
