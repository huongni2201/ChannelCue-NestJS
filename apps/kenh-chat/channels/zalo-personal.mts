import fs from "node:fs";
import { imageDataUri, extractImages, downloadImage } from "../lib/web-content.mjs";
import { SentTracker } from "./sent-tracker.mjs";
import { staffReplied, reportSendFailure } from "./shared.mjs";
import type { Channel } from "./channel.mjs";

// ---------------- Zalo cá nhân (zca-js, không chính thức) ----------------
export class ZaloPersonal implements Channel {
  constructor({ id, fileDangNhap, replyEngine, inbox, getConfig, reportError }) {
    // id: "zalo", "zalo2", "zalo3" — mỗi tài khoản một kênh riêng, trả lời đúng tài khoản nhận tin.
    Object.assign(this, { id, fileDangNhap, replyEngine, inbox, getConfig, reportError });
    this.status = "chưa nối";
    this.qr = null;
    this.api = null;
    this.sentTracker = new SentTracker();
    this.botGuiLuc = new Map();   // threadId -> lúc bot vừa gửi (để nhận ra ảnh do chính bot gửi)
  }

  async _client() {
    const m = await import("zca-js");
    return { Zalo: m.Zalo, ThreadType: m.ThreadType, Su: m.LoginQRCallbackEventType };
  }

  // Khởi động lại sau khi máy/VPS bật lại: dùng phiên đã lưu, không cần quét lại.
  async start() {
    if (!fs.existsSync(this.fileDangNhap)) return;
    try {
      const { Zalo } = await this._client();
      const cred = JSON.parse(fs.readFileSync(this.fileDangNhap, "utf8"));
      this._attachListeners(await new Zalo({ selfListen: true }).login(cred));
    } catch (e) {
      this.status = "mất phiên — quét QR lại";
      this.reportError(this.id, "Không mở lại được phiên: " + (e?.message || e));
    }
  }

  async scanQr() {
    const { Zalo, Su } = await this._client();
    this.qr = null;
    this.status = "đang chờ quét QR";
    // selfListen: nghe cả tin chính tài khoản này gửi → biết nhân viên trả lời trên điện thoại.
    new Zalo({ selfListen: true }).loginQR({}, (ev) => {
      if (ev.type === Su.QRCodeGenerated) {
        const img = ev.data.image || "";
        this.qr = img.startsWith("data:") ? img : "data:image/png;base64," + img;
      } else if (ev.type === Su.QRCodeScanned) {
        this.status = "đã quét, chờ xác nhận trên điện thoại";
      } else if (ev.type === Su.QRCodeExpired) {
        this.status = "mã QR hết hạn — bấm hiện lại"; this.qr = null;
      } else if (ev.type === Su.QRCodeDeclined) {
        this.status = "bị từ chối trên điện thoại"; this.qr = null;
      } else if (ev.type === Su.GotLoginInfo) {
        fs.writeFileSync(this.fileDangNhap, JSON.stringify(ev.data), { mode: 0o600 });
      }
    }).then((api) => this._attachListeners(api)).catch((e) => {
      this.status = "lỗi đăng nhập: " + (e?.message || e); this.qr = null;
    });
  }

  async send(contactId, text, kind) {
    if (!this.api) throw new Error("Zalo chưa kết nối.");
    const { ThreadType } = await this._client();
    await this._sendAll(contactId, text, kind === "nhom" ? ThreadType.Group : ThreadType.User);
  }

  // Gửi chữ, rồi từng ảnh mà câu trả lời có link (.jpg/.png…) — Zalo nhận ảnh dạng tệp đính kèm.
  async _sendAll(contactId, text, type, quote) {
    const { chu: compactText, anh: images } = extractImages(text);
    if (compactText) { this.sentTracker.add(contactId, compactText); await this.api.sendMessage({ msg: compactText, quote }, contactId, type); }
    for (const u of images) {
      const a = await downloadImage(u);
      if (!a) { this.reportError(this.id, "Không tải được ảnh để gửi: " + u); continue; }
      await this.api.sendMessage({ msg: "", attachments: [{ data: a.buf, filename: a.ten, metadata: { totalSize: a.buf.length } }] }, contactId, type);
    }
  }

  async _attachListeners(api) {
    const { ThreadType } = await this._client();
    this.api = api;
    this.qr = null;
    this.status = "đang chạy";
    try {
      const ctx = api.getContext?.();
      if (ctx?.cookie && !fs.existsSync(this.fileDangNhap)) {
        fs.writeFileSync(this.fileDangNhap, JSON.stringify({ cookie: ctx.cookie, imei: ctx.imei, userAgent: ctx.userAgent }), { mode: 0o600 });
      }
    } catch { /* phiên vẫn chạy, chỉ là không lưu được để mở lại */ }

    api.listener.on("message", async (msg) => {
      try {
        // Chữ thường là string; ảnh (chat.photo) và link (chat.recommended) là object — trước đây
        // bị bỏ qua im lặng nên khách gửi ảnh/link không bao giờ được trả lời.
        const c = msg.data?.content;
        let text = "", images = [];
        if (typeof c === "string") text = c;
        else if (c && typeof c === "object" && (c.href || c.thumb)) {
          const messageType = String(msg.data.msgType || "");
          if (/photo|image/i.test(messageType)) {
            text = [c.title, c.description].find((x) => x && typeof x === "string" && !/^https?:/.test(x)) || "";
            if (!msg.isSelf) { const d = await imageDataUri(c.href || c.thumb, { giuLink: true }); if (d) images = [d]; }
          } else if (c.href) text = [c.title, c.href].filter((x) => x && typeof x === "string").join(" ");
        }
        if (!text && !images.length && !(msg.isSelf && c && typeof c === "object")) return;
        const isGroup = msg.type === ThreadType.Group;
        const kind = isGroup ? "nhom" : "rieng";
        if (msg.isSelf) {
          // Tin "của mình" mà không phải do chương trình gửi → nhân viên trả lời trên điện thoại.
          // Ảnh/tệp nhân viên gửi từ điện thoại cũng là nhân viên đang trả lời (ảnh bot gửi đi
          // không có chữ — bỏ qua tin không chữ đến trong 20 giây sau lượt bot).
          if (typeof c === "string") { if (!this.sentTracker.consumeIfOwn(msg.threadId, text)) await staffReplied(this.inbox, this.id, msg.threadId, text); }
          else if (Date.now() - (this.botGuiLuc.get(msg.threadId) || 0) > 20000) await staffReplied(this.inbox, this.id, msg.threadId, text || "[ảnh/tệp]");
          return;
        }
        const ch = this.getConfig().zalo || {};
        if (isGroup && !ch.traLoiNhom) {
          await this.inbox.recordMessage(this.id, msg.threadId, { vai: "khach", chu: `${msg.data.dName}: ${text}`, loai: kind });
          return;
        }
        // Trong nhóm chỉ trả lời khi được gọi tên, tránh "spam" cả nhóm và tốn tiền.
        const goiTen = !isGroup || !ch.tenGoi || text.toLowerCase().includes(ch.tenGoi.toLowerCase());
        if (!goiTen) {
          await this.inbox.recordMessage(this.id, msg.threadId, { vai: "khach", chu: `${msg.data.dName}: ${text}`, loai: kind });
          return;
        }
        const ra = await this.replyEngine.reply(this.id, msg.threadId, text, {
          maTin: this.id + ":" + msg.data.msgId, tenNguoi: isGroup ? msg.data.dName : null,
          tenCuoc: isGroup ? null : msg.data.dName, loai: kind, maNguoi: isGroup ? msg.data.uidFrom : null, anh: images });
        if (ra) {
          this.botGuiLuc.set(msg.threadId, Date.now());
          await this._sendAll(msg.threadId, ra, msg.type, isGroup ? msg.data : undefined)
            .catch((e) => reportSendFailure(this.inbox, this.reportError, this.id, msg.threadId, "Zalo: " + (e?.message || e)));
        }
      } catch (e) { this.reportError(this.id, "Lỗi xử lý tin: " + (e?.message || e)); }
    });
    api.listener.on("closed", () => {
      this.status = "mất kết nối (có thể do mở Zalo Web) — đang nối lại";
      setTimeout(() => this.start(), 30000);
    });
    api.listener.on("error", (e) => this.reportError(this.id, "Listener lỗi: " + (e?.message || e)));
    api.listener.start();
  }

  stop() {
    try { this.api?.listener?.stop(); } catch { /* đã dừng */ }
    this.api = null;
    if (fs.existsSync(this.fileDangNhap)) fs.unlinkSync(this.fileDangNhap);
    this.status = "chưa nối";
  }
}
