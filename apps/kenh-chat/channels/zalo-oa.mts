import crypto from "node:crypto";
import { imageDataUri, extractImages } from "../lib/web-content.mjs";
import { SentTracker } from "./sent-tracker.mjs";
import { staffReplied, reportSendFailure } from "./shared.mjs";
import type { WebhookChannel } from "./channel.mjs";

// Lỗi Zalo OA hay gặp, dịch ra việc chủ cần làm.
const LOI_OA = {
  "-213": "người này chưa quan tâm (follow) OA.",
  "-230": "người này không nhắn OA trong 7 ngày qua — Zalo chỉ cho trả lời trong 7 ngày.",
  "-224": "OA chưa mua gói dịch vụ nên Zalo không cho gửi tin tư vấn qua API. Mua gói ở zalo.cloud/oa/pricing (thường là gói Nâng cao trở lên); trong lúc chờ, trả lời tay ở oa.zalo.me — tin khách vẫn về Hộp thư.",
};
// Các lỗi này đúng cho cả OA, không riêng một khách → tạm ngừng gọi AI để đỡ tốn token.
const LOI_OA_CA_KENH = new Set([-224]);
const LOI_TOKEN_OA = {
  "Invalid secret key": "Secret key sai. Lấy ở developers.zalo.me → ứng dụng → Thiết lập chung → Khóa bí mật của ứng dụng (không phải \"OA Secret Key\" ở trang Webhook).",
  "Invalid refresh token.": "Refresh token sai hoặc đã dùng rồi (mỗi refresh token chỉ dùng được một lần). Tạo mới ở API Explorer: chọn đúng ứng dụng, loại OA Access Token.",
};


// ---------------- Zalo OA (API chính thức) ----------------
// Webhook: Zalo gửi POST tới /webhook/zalo-oa. Token truy cập sống ~25 giờ, refresh
// token ~3 tháng và ĐỔI mỗi lần làm mới → phải lưu lại ngay.
export class ZaloOA implements WebhookChannel {
  readonly id = "zalo-oa";

  constructor({ replyEngine, inbox, getConfig, patchConfig, reportError }) {
    Object.assign(this, { replyEngine, inbox, getConfig, patchConfig, reportError });
    this.sentTracker = new SentTracker();
    this.ten = new Map();   // user_id -> tên khách
    this.biChan = null;     // { loi, luc } khi Zalo chặn gửi cả OA (vd -224 chưa mua gói)
    setInterval(() => this.refreshToken().catch(() => {}), 20 * 3600e3).unref();
  }

  // Zalo ký webhook: X-ZEvent-Signature = "mac=" + sha256(appId + thân gốc + timestamp + OA Secret Key).
  // Khoá này ở trang Webhook của ứng dụng, khác "Khóa bí mật của ứng dụng".
  verifySignature(body, signature) {
    const oa = this.getConfig().zaloOA || {};
    if (!oa.oaSecretKey) return true;   // chưa nhập thì không kiểm được — trang quản trị có cảnh báo
    let ts = "";
    try { ts = String(JSON.parse(body.toString() || "{}").timestamp ?? ""); } catch { return false; }
    const dung = "mac=" + crypto.createHash("sha256").update(String(oa.appId || "") + body.toString() + ts + oa.oaSecretKey).digest("hex");
    return !!signature && signature.length === dung.length && crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(dung));
  }

  get status() {
    const oa = this.getConfig().zaloOA || {};
    if (oa.accessToken) return this.isBlocked() ? "lỗi: Zalo chặn gửi" : "đang chạy";
    return this.loiToken ? "lỗi token" : "chưa nối";
  }

  // Bị chặn cả OA thì 6 giờ thử gửi lại một lần (chủ có thể vừa mua gói).
  isBlocked() { return this.biChan && Date.now() - this.biChan.luc < 6 * 3600e3; }
  get loi() { return this.loiToken || (this.isBlocked() ? this.biChan.loi : ""); }

  async fetchCustomerName(contactId) {
    if (this.ten.has(contactId)) return this.ten.get(contactId);
    let name = null;
    try {
      const r = await fetch("https://openapi.zalo.me/v3.0/oa/user/detail?data=" + encodeURIComponent(JSON.stringify({ user_id: contactId })), {
        headers: { access_token: this.getConfig().zaloOA?.accessToken || "" }, signal: AbortSignal.timeout(8000) });
      const j = await r.json();
      name = j?.data?.display_name || null;
    } catch { /* không có tên thì panel hiện mã */ }
    this.ten.set(contactId, name);
    return name;
  }

  async refreshToken() {
    const oa = this.getConfig().zaloOA || {};
    if (!oa.appId || !oa.secretKey || !oa.refreshToken) {
      if (oa.refreshToken) this.loiToken = "Thiếu " + (!oa.appId ? "App ID" : "Secret key") + " — điền ở Kết nối kênh → Zalo OA.";
      return;
    }
    const r = await fetch("https://oauth.zaloapp.com/v4/oa/access_token", {
      method: "POST", signal: AbortSignal.timeout(15000),
      headers: { secret_key: oa.secretKey, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ app_id: oa.appId, grant_type: "refresh_token", refresh_token: oa.refreshToken }),
    });
    const j = await r.json().catch(() => ({}));
    if (!j.access_token) {
      const goc = String(j.error_description || j.error_name || "HTTP " + r.status);
      this.loiToken = LOI_TOKEN_OA[goc] || "Zalo từ chối làm mới token: " + goc;
      this.reportError("zalo-oa", "Làm mới token thất bại: " + goc);
      return;
    }
    this.loiToken = "";
    this.patchConfig({ zaloOA: { ...oa, accessToken: j.access_token, refreshToken: j.refresh_token || oa.refreshToken, lamMoiLuc: Date.now() } });
  }

  async send(contactId, fullText) {
    const { chu: text, anh: images } = extractImages(fullText);
    if (text) await this._sendRaw(contactId, { text: text.slice(0, 2000) }, text);
    // Ảnh: tin dạng template media, Zalo tự tải từ link công khai.
    for (const url of images) await this._sendRaw(contactId, { attachment: { type: "template", payload: { template_type: "media", elements: [{ media_type: "image", url }] } } });
  }

  async _sendRaw(contactId, message, text) {
    const oa = this.getConfig().zaloOA || {};
    if (text) this.sentTracker.add(contactId, text);
    const goi = () => fetch("https://openapi.zalo.me/v3.0/oa/message/cs", {
      method: "POST",
      headers: { access_token: this.getConfig().zaloOA?.accessToken || oa.accessToken, "Content-Type": "application/json" },
      body: JSON.stringify({ recipient: { user_id: contactId }, message }),
    }).then((r) => r.json()).catch(() => ({ error: -1, message: "mất mạng" }));
    if (!this.getConfig().zaloOA?.accessToken) await this.refreshToken();
    if (!this.getConfig().zaloOA?.accessToken) throw new Error(this.loiToken || "Chưa có access token — dán Refresh token ở Kết nối kênh → Zalo OA.");
    let j = await goi();
    if (j.error === -216 || j.error === -124) {   // token hết hạn
      await this.refreshToken();
      if (this.loiToken) throw new Error(this.loiToken);
      j = await goi();
    }
    if (LOI_OA_CA_KENH.has(j.error)) this.biChan = { loi: LOI_OA[j.error], luc: Date.now() };
    else if (!j.error) this.biChan = null;
    if (j.error) throw new Error(LOI_OA[j.error] ? `Zalo OA (${j.error}): ${LOI_OA[j.error]}` : `Zalo OA (${j.error}): ${j.message || "lỗi không rõ"}`);
  }

  async handleWebhook(body) {
    const text = body?.message?.text;
    if (body?.event_name === "oa_send_text") {
      // OA gửi đi: do chương trình, hoặc nhân viên trả lời trong trang quản lý OA.
      const contactId = body.recipient?.id;
      if (contactId && text && !this.sentTracker.consumeIfOwn(contactId, text)) await staffReplied(this.inbox, "zalo-oa", contactId, text);
      return;
    }
    // Ảnh và link khách gửi tới OA là sự kiện riêng — trước đây chỉ nhận user_send_text.
    let images = [], incomingText = text || "";
    const dk = body?.message?.attachments || [];
    if (body?.event_name === "user_send_image") {
      for (const a of dk.slice(0, 2)) { const d = a?.payload?.url && await imageDataUri(a.payload.url, { giuLink: true }); if (d) images.push(d); }
    } else if (body?.event_name === "user_send_link") {
      incomingText = [incomingText, ...dk.map((a) => a?.payload?.url)].filter(Boolean).join(" ");
    } else if (body?.event_name !== "user_send_text") return;
    if (!incomingText && !images.length) return;
    const contactId = body.sender?.id;
    const conversationName = await this.fetchCustomerName(contactId);
    if (this.isBlocked()) {
      // Gửi không được thì gọi AI chỉ tốn tiền — vẫn lưu tin để nhân viên trả lời tay.
      await this.inbox.recordMessage("zalo-oa", contactId, { vai: "khach", chu: (images.length ? "[ảnh] " : "") + incomingText, ten: conversationName });
      return;
    }
    const ra = await this.replyEngine.reply("zalo-oa", contactId, incomingText, { maTin: "oa:" + body.message?.msg_id, tenCuoc: conversationName, anh: images });
    if (ra) await this.send(contactId, ra).catch((e) => reportSendFailure(this.inbox, this.reportError, "zalo-oa", contactId, e.message));
  }
}
