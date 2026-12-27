import { readSealedJson, writeSealedJson } from "../../../infrastructure/secret-box.js";
import { asError } from "../../../infrastructure/errors.js";
import fs from "node:fs";
import { imageDataUri, extractImages, downloadImage } from "../lib/web-content.mjs";
import { SentTracker } from "./sent-tracker.mjs";
import { staffReplied, reportSendFailure } from "./shared.mjs";
import type { Channel } from "./channel.mjs";

// ---------------- Zalo cá nhân (zca-js, không chính thức) ----------------
const RETRY_MIN_MS = 30_000, RETRY_MAX_MS = 600_000;

// zca-js ném ZcaApiError khi Zalo trả lời nhưng không nhận phiên; lỗi khác là mạng, thử lại được.
const sessionRejected = (e: Error) => e.name === "ZcaApiError" && !e.message.startsWith("Failed to fetch");

export class ZaloPersonal implements Channel {
  readonly id: string;
  readonly sessionFile: string;
  readonly replyEngine: import("../domain/reply-engine.mjs").ReplyEngine;
  readonly inbox: import("../domain/inbox.mjs").Inbox;
  readonly getConfig: () => Record<string, any>;
  readonly reportError: (channel: string, error: string) => void;
  status: string;
  qr: string | null;
  private generation = 0;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private retryDelay = RETRY_MIN_MS;
  sentTracker: SentTracker;
  botSentAt: Map<string, number>;
  api: Awaited<ReturnType<import("zca-js").Zalo["login"]>> | null;

  constructor({ id, sessionFile, replyEngine, inbox, getConfig, reportError }: Pick<ZaloPersonal, "id" | "sessionFile" | "replyEngine" | "inbox" | "getConfig" | "reportError">) {
    // id: "zalo", "zalo2", "zalo3" — mỗi tài khoản một kênh riêng, trả lời đúng tài khoản nhận tin.
    this.id = id;
    this.sessionFile = sessionFile;
    this.replyEngine = replyEngine;
    this.inbox = inbox;
    this.getConfig = getConfig;
    this.reportError = reportError;
    this.status = "chưa nối";
    this.qr = null;
    this.api = null;
    this.sentTracker = new SentTracker();
    this.botSentAt = new Map();   // threadId -> lúc bot vừa gửi (để nhận ra ảnh do chính bot gửi)
  }

  async _client() {
    const zca = await import("zca-js");
    return { Zalo: zca.Zalo, ThreadType: zca.ThreadType, QrEvent: zca.LoginQRCallbackEventType };
  }

  // Khởi động lại sau khi máy/VPS bật lại: dùng phiên đã lưu, không cần quét lại.
  async start() {
    if (!fs.existsSync(this.sessionFile)) return;
    const generation = ++this.generation;
    try {
      const { Zalo } = await this._client();
      const credentials = readSealedJson(this.sessionFile) as import("zca-js").Credentials;
      await this._attachListeners(await new Zalo({ selfListen: true }).login(credentials), generation);
    } catch (e) {
      if (generation !== this.generation) return;
      const error = asError(e);
      this.reportError(this.id, "Không mở lại được phiên: " + error.message);
      if (sessionRejected(error)) { this.status = "mất phiên — quét QR lại"; return; }
      this.status = "mất kết nối mạng — đang thử lại";
      this._scheduleReconnect(generation, this.retryDelay);
      this.retryDelay = Math.min(this.retryDelay * 2, RETRY_MAX_MS);
    }
  }

  private _scheduleReconnect(generation: number, delay: number) {
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => { if (generation === this.generation) void this.start(); }, delay);
  }

  async scanQr() {
    const generation = ++this.generation;
    clearTimeout(this.reconnectTimer);
    const old = this.api;
    this.api = null;
    try { old?.listener.stop(); } catch { /* đã dừng */ }
    const { Zalo, QrEvent } = await this._client();
    if (generation !== this.generation) return;
    this.qr = null;
    this.status = "đang chờ quét QR";
    // selfListen: nghe cả tin chính tài khoản này gửi → biết nhân viên trả lời trên điện thoại.
    new Zalo({ selfListen: true }).loginQR({}, (ev) => {
      if (generation !== this.generation) return;
      if (ev.type === QrEvent.QRCodeGenerated) {
        const img = ev.data.image || "";
        this.qr = img.startsWith("data:") ? img : "data:image/png;base64," + img;
      } else if (ev.type === QrEvent.QRCodeScanned) {
        this.status = "đã quét, chờ xác nhận trên điện thoại";
      } else if (ev.type === QrEvent.QRCodeExpired) {
        this.status = "mã QR hết hạn — bấm hiện lại"; this.qr = null;
      } else if (ev.type === QrEvent.QRCodeDeclined) {
        this.status = "bị từ chối trên điện thoại"; this.qr = null;
      } else if (ev.type === QrEvent.GotLoginInfo) {
        writeSealedJson(this.sessionFile, ev.data);
      }
    }).then((api) => this._attachListeners(api, generation)).catch((e) => {
      if (generation !== this.generation) return;
      this.status = "lỗi đăng nhập: " + asError(e).message; this.qr = null;
    });
  }

  async send(contactId: string, text: string, kind: string) {
    if (!this.api) throw new Error("Zalo chưa kết nối.");
    const { ThreadType } = await this._client();
    await this._sendAll(contactId, text, kind === "group" ? ThreadType.Group : ThreadType.User);
  }

  // Gửi chữ, rồi từng ảnh mà câu trả lời có link (.jpg/.png…) — Zalo nhận ảnh dạng tệp đính kèm.
  async _sendAll(contactId: string, text: string, type: import("zca-js").ThreadType, quote?: import("zca-js").SendMessageQuote) {
    if (!this.api) throw new Error("Zalo chưa kết nối.");
    const { text: compactText, images } = extractImages(text);
    if (compactText) { this.sentTracker.add(contactId, compactText); await this.api.sendMessage({ msg: compactText, quote }, contactId, type); }
    for (const u of images) {
      const a = await downloadImage(u);
      if (!a) { this.reportError(this.id, "Không tải được ảnh để gửi: " + u); continue; }
      await this.api.sendMessage({ msg: "", attachments: [{ data: a.buf, filename: a.name, metadata: { totalSize: a.buf.length } }] }, contactId, type)
        .catch((e) => { throw compactText ? Object.assign(e, { unsure: true }) : e; });   // chữ đã đi: không phải "chưa gửi"
    }
  }

  async _attachListeners(api: NonNullable<ZaloPersonal["api"]>, generation = this.generation) {
    const { ThreadType } = await this._client();
    if (generation !== this.generation) { try { api.listener.stop(); } catch { /* listener chưa chạy */ } return; }
    this.api = api;
    this.qr = null;
    this.status = "đang chạy";
    this.retryDelay = RETRY_MIN_MS;
    try {
      const ctx = api.getContext?.();
      if (ctx?.cookie && !fs.existsSync(this.sessionFile)) {
        writeSealedJson(this.sessionFile, { cookie: ctx.cookie, imei: ctx.imei, userAgent: ctx.userAgent });
      }
    } catch { /* phiên vẫn chạy, chỉ là không lưu được để mở lại */ }

    api.listener.on("message", async (msg) => {
      if (generation !== this.generation || this.api !== api) return;
      try {
        // Chữ thường là string; ảnh (chat.photo) và link (chat.recommended) là object — trước đây
        // bị bỏ qua im lặng nên khách gửi ảnh/link không bao giờ được trả lời.
        const c = msg.data?.content;
        let text = "", images: string[] = [];
        if (typeof c === "string") text = c;
        else if (c && typeof c === "object" && (c.href || c.thumb)) {
          const messageType = String(msg.data.msgType || "");
          if (/photo|image/i.test(messageType)) {
            text = [c.title, c.description].find((x): x is string => typeof x === "string" && !!x && !/^https?:/.test(x)) || "";
            if (!msg.isSelf) { const dataUri = await imageDataUri(String(c.href || c.thumb || ""), { keepLink: true }); if (dataUri) images = [dataUri]; }
          } else if (c.href) text = [c.title, c.href].filter((x) => x && typeof x === "string").join(" ");
        }
        if (!text && !images.length && !(msg.isSelf && c && typeof c === "object")) return;
        const isGroup = msg.type === ThreadType.Group;
        const kind = isGroup ? "group" : "separate";
        if (msg.isSelf) {
          // Tin "của mình" mà không phải do chương trình gửi → nhân viên trả lời trên điện thoại.
          // Ảnh/tệp nhân viên gửi từ điện thoại cũng là nhân viên đang trả lời (ảnh bot gửi đi
          // không có chữ — bỏ qua tin không chữ đến trong 20 giây sau lượt bot).
          if (typeof c === "string") { if (!this.sentTracker.consumeIfOwn(msg.threadId, text)) await staffReplied(this.inbox, this.id, msg.threadId, text); }
          else if (Date.now() - (this.botSentAt.get(msg.threadId) || 0) > 20000) await staffReplied(this.inbox, this.id, msg.threadId, text || "[ảnh/tệp]");
          return;
        }
        const zaloConfig = this.getConfig().zalo || {};
        if (isGroup && !zaloConfig.replyInGroups) {
          await this.inbox.recordMessage(this.id, msg.threadId, { role: "customer", text: `${msg.data.dName}: ${text}`, kind, sender: String(msg.data.uidFrom) });
          return;
        }
        // Trong nhóm chỉ trả lời khi được gọi tên, tránh "spam" cả nhóm và tốn tiền.
        const isMentioned = !isGroup || !zaloConfig.mentionName || text.toLowerCase().includes(zaloConfig.mentionName.toLowerCase());
        if (!isMentioned) {
          await this.inbox.recordMessage(this.id, msg.threadId, { role: "customer", text: `${msg.data.dName}: ${text}`, kind, sender: String(msg.data.uidFrom) });
          return;
        }
        const answer = await this.replyEngine.reply(this.id, msg.threadId, text, {
          messageId: this.id + ":" + msg.data.msgId, senderName: isGroup ? msg.data.dName : null,
          conversationName: isGroup ? null : msg.data.dName, kind, senderId: isGroup ? msg.data.uidFrom : null, images });
        if (answer && generation === this.generation && this.api === api) {
          this.botSentAt.set(msg.threadId, Date.now());
          await this._sendAll(msg.threadId, answer, msg.type, isGroup ? msg.data : undefined)
            .catch((e) => reportSendFailure(this.inbox, this.reportError, this.id, msg.threadId, "Zalo: " + asError(e).message));
        }
      } catch (e) { this.reportError(this.id, "Lỗi xử lý tin: " + asError(e).message); }
    });
    api.listener.on("closed", () => {
      if (generation !== this.generation || this.api !== api) return;
      this.status = "mất kết nối (có thể do mở Zalo Web) — đang nối lại";
      this._scheduleReconnect(generation, RETRY_MIN_MS);
    });
    api.listener.on("error", (e) => this.reportError(this.id, "Listener lỗi: " + asError(e).message));
    api.listener.start();
  }

  /** Tắt app: chỉ ngắt, giữ phiên để lần sau tự nối lại. */
  stop() {
    this.generation++;
    clearTimeout(this.reconnectTimer);
    this.qr = null;
    try { this.api?.listener?.stop(); } catch { /* đã dừng */ }
    this.api = null;
    this.status = "chưa nối";
  }

  /** Người dùng bấm ngắt kết nối: đăng xuất, xoá phiên. */
  disconnect() {
    this.stop();
    if (fs.existsSync(this.sessionFile)) fs.unlinkSync(this.sessionFile);
  }
}
