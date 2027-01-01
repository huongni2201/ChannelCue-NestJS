import crypto from "node:crypto";
import { imageDataUri, extractImages } from "../lib/web-content.mjs";
import { SentTracker } from "./sent-tracker.mjs";
import { maybeSent } from "../../../infrastructure/errors.js";
import { staffReplied, reportSendFailure, sendImages, sendText } from "./shared.mjs";
import type { WebhookChannel } from "./channel.mjs";
import { openIncoming, type Incoming } from "../domain/incoming.mjs";
import { http, jsonBody, isTimeout } from "../lib/http.mjs";

/** Số ký tự tối đa của một tin Zalo OA. */
const MAX_TEXT = 2000;

// Lỗi Zalo OA hay gặp, dịch ra việc chủ cần làm.
const OA_ERRORS: Record<string, string> = {
  "-213": "người này chưa quan tâm (follow) OA.",
  "-230": "người này không nhắn OA trong 7 ngày qua — Zalo chỉ cho trả lời trong 7 ngày.",
  "-224": "OA chưa mua gói dịch vụ nên Zalo không cho gửi tin tư vấn qua API. Mua gói ở zalo.cloud/oa/pricing (thường là gói Nâng cao trở lên); trong lúc chờ, trả lời tay ở oa.zalo.me — tin khách vẫn về Hộp thư.",
};
// Các lỗi này đúng cho cả OA, không riêng một khách → tạm ngừng gọi AI để đỡ tốn token.
const OA_WIDE_ERRORS = new Set([-224]);
const OA_TOKEN_ERRORS: Record<string, string> = {
  "Invalid secret key": "Secret key sai. Lấy ở developers.zalo.me → ứng dụng → Thiết lập chung → Khóa bí mật của ứng dụng (không phải \"OA Secret Key\" ở trang Webhook).",
  "Invalid refresh token.": "Refresh token sai hoặc đã dùng rồi (mỗi refresh token chỉ dùng được một lần). Tạo mới ở API Explorer: chọn đúng ứng dụng, loại OA Access Token.",
};


// ---------------- Zalo OA (API chính thức) ----------------
// Webhook: Zalo gửi POST tới /webhook/zalo-oa. Token truy cập sống ~25 giờ, refresh
// token ~3 tháng và ĐỔI mỗi lần làm mới → phải lưu lại ngay.
export class ZaloOA implements WebhookChannel {
  readonly id = "zalo-oa";

  readonly replyEngine: import("../domain/reply-engine.mjs").ReplyEngine;
  readonly inbox: import("../domain/inbox.mjs").Inbox;
  readonly getConfig: () => Record<string, any>;
  readonly patchConfig: (patch: Record<string, unknown>) => void;
  readonly reportError: (channel: string, error: string) => void;
  sentTracker: SentTracker;
  customerNames: Map<string, string | null>;
  tokenError?: string;
  blocked: { error: string, at: number } | null;

  private readonly incoming: Incoming;

  constructor({ replyEngine, inbox, getConfig, patchConfig, reportError, incoming = openIncoming() }: Pick<ZaloOA, "replyEngine" | "inbox" | "getConfig" | "patchConfig" | "reportError"> & { incoming?: Incoming }) {
    this.incoming = incoming;
    incoming.on("zalo-oa", (event, onSaved) => this.handleWebhook(event, onSaved));
    this.replyEngine = replyEngine;
    this.inbox = inbox;
    this.getConfig = getConfig;
    this.patchConfig = patchConfig;
    this.reportError = reportError;
    this.sentTracker = new SentTracker();
    this.customerNames = new Map();   // user_id -> tên khách
    this.blocked = null;     // { error, at } khi Zalo chặn gửi cả OA (vd -224 chưa mua gói)
    setInterval(() => this.refreshToken().catch(() => {}), 20 * 3600e3).unref();
  }

  // Zalo ký webhook: X-ZEvent-Signature = "mac=" + sha256(appId + thân gốc + timestamp + OA Secret Key).
  // Khoá này ở trang Webhook của ứng dụng, khác "Khóa bí mật của ứng dụng".
  verifySignature(body: Buffer, signature: unknown) {
    const oa = this.getConfig().zaloOA || {};
    if (!oa.oaSecretKey) return false;   // chưa nhập thì không kiểm được → từ chối; trang quản trị có cảnh báo
    let ts = "";
    try { ts = String(JSON.parse(body.toString() || "{}").timestamp ?? ""); } catch { return false; }
    const expected = "mac=" + crypto.createHash("sha256").update(String(oa.appId || "") + body.toString() + ts + oa.oaSecretKey).digest("hex");
    return typeof signature === "string" && signature.length === expected.length && crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  }

  get status() {
    const oa = this.getConfig().zaloOA || {};
    if (oa.accessToken) return this.isBlocked() ? "lỗi: Zalo chặn gửi" : "đang chạy";
    return this.tokenError ? "lỗi token" : "chưa nối";
  }

  // Bị chặn cả OA thì 6 giờ thử gửi lại một lần (chủ có thể vừa mua gói).
  isBlocked() { return this.blocked && Date.now() - this.blocked.at < 6 * 3600e3; }
  get error() { return this.tokenError || (this.isBlocked() ? this.blocked?.error : ""); }

  async fetchCustomerName(contactId: string) {
    if (this.customerNames.has(contactId)) return this.customerNames.get(contactId);
    let name = null;
    try {
      const r = await http.get("https://openapi.zalo.me/v3.0/oa/user/detail", {
        params: { data: JSON.stringify({ user_id: contactId }) },
        headers: { access_token: this.getConfig().zaloOA?.accessToken || "" }, timeout: 8000 });
      name = r.data?.data?.display_name || null;
    } catch { /* không có tên thì panel hiện mã */ }
    this.customerNames.set(contactId, name);
    return name;
  }

  private refreshing: Promise<void> | null = null;

  // Refresh token dùng một lần: các lượt gọi cùng lúc phải chung một lần làm mới.
  refreshToken() {
    return this.refreshing ??= this.doRefresh().finally(() => { this.refreshing = null; });
  }

  private async doRefresh(): Promise<void> {
    const oa = this.getConfig().zaloOA || {};
    if (!oa.appId || !oa.secretKey || !oa.refreshToken) {
      if (oa.refreshToken) this.tokenError = "Thiếu " + (!oa.appId ? "App ID" : "Secret key") + " — điền ở Kết nối kênh → Zalo OA.";
      return;
    }
    const r = await http.post("https://oauth.zaloapp.com/v4/oa/access_token",
      new URLSearchParams({ app_id: oa.appId, grant_type: "refresh_token", refresh_token: oa.refreshToken }),
      { timeout: 15000, headers: { secret_key: oa.secretKey } });
    const j = jsonBody(r);
    // Đọc lại sau khi chờ: chủ có thể vừa lưu thông tin khác. Đổi rồi thì bỏ kết quả cũ, làm mới theo thông tin đang lưu.
    const now = this.getConfig().zaloOA || {};
    if (now.appId !== oa.appId || now.refreshToken !== oa.refreshToken || (!j.access_token && now.secretKey !== oa.secretKey)) return this.doRefresh();
    if (!j.access_token) {
      const rawError = String(j.error_description || j.error_name || "HTTP " + r.status);
      this.tokenError = OA_TOKEN_ERRORS[rawError] || "Zalo từ chối làm mới token: " + rawError;
      this.reportError("zalo-oa", "Làm mới token thất bại: " + rawError);
      return;
    }
    this.tokenError = "";
    this.patchConfig({ zaloOA: { ...now, accessToken: j.access_token, refreshToken: j.refresh_token || oa.refreshToken, refreshedAt: Date.now() } });
  }

  async send(contactId: string, fullText: string) {
    const { text, images } = extractImages(fullText);
    await sendText(text, MAX_TEXT, (part) => this._sendRaw(contactId, { text: part }, part));
    // Ảnh: tin dạng template media, Zalo tự tải từ link công khai.
    await sendImages(this.inbox, this.reportError, "zalo-oa", contactId, images, !!text, (url) => this._sendRaw(contactId, { attachment: { type: "template", payload: { template_type: "media", elements: [{ media_type: "image", url }] } } }));
  }

  async _sendRaw(contactId: string, message: Record<string, any>, text?: string) {
    const oa = this.getConfig().zaloOA || {};
    if (text) this.sentTracker.add(contactId, text);
    const post = () => http.post("https://openapi.zalo.me/v3.0/oa/message/cs",
      { recipient: { user_id: contactId }, message },
      { headers: { access_token: this.getConfig().zaloOA?.accessToken || oa.accessToken } },
    ).then((r) => (r.data && typeof r.data === "object" ? r.data : { error: -1, message: "phản hồi lạ", unsure: true }), (e) => { if (isTimeout(e)) throw e; return { error: -1, message: "mất mạng", unsure: maybeSent(e) }; });
    if (!this.getConfig().zaloOA?.accessToken) await this.refreshToken();
    if (!this.getConfig().zaloOA?.accessToken) throw new Error(this.tokenError || "Chưa có access token — dán Refresh token ở Kết nối kênh → Zalo OA.");
    let j = await post();
    if (j.error === -216 || j.error === -124) {   // token hết hạn
      await this.refreshToken();
      if (this.tokenError) throw new Error(this.tokenError);
      j = await post();
    }
    if (OA_WIDE_ERRORS.has(j.error)) this.blocked = { error: OA_ERRORS[j.error], at: Date.now() };
    else if (!j.error) this.blocked = null;
    if (j.error) throw Object.assign(new Error(OA_ERRORS[j.error] ? `Zalo OA (${j.error}): ${OA_ERRORS[j.error]}` : `Zalo OA (${j.error}): ${j.message || "lỗi không rõ"}`), j.unsure ? { unsure: true } : {});
  }

  /** Ghi tin xuống đĩa rồi mới trả về hàm xử lý. */
  accept(body: Record<string, any>) { return this.incoming.accept("zalo-oa", [body]); }

  async handleWebhook(body: Record<string, any>, onSaved?: () => void) {
    const text = body?.message?.text;
    if (body?.event_name === "oa_send_text") {
      // OA gửi đi: do chương trình, hoặc nhân viên trả lời trong trang quản lý OA.
      const contactId = body.recipient?.id;
      if (contactId && text && !this.sentTracker.consumeIfOwn(contactId, text)) await staffReplied(this.inbox, "zalo-oa", contactId, text);
      return;
    }
    // Ảnh và link khách gửi tới OA là sự kiện riêng — trước đây chỉ nhận user_send_text.
    let images: string[] = [], incomingText = text || "";
    const attachments = body?.message?.attachments || [];
    if (body?.event_name === "user_send_image") {
      for (const a of attachments.slice(0, 2)) { const dataUri = a?.payload?.url && await imageDataUri(a.payload.url, { keepLink: true }); if (dataUri) images.push(dataUri); }
    } else if (body?.event_name === "user_send_link") {
      incomingText = [incomingText, ...attachments.map((a: Record<string, any>) => a?.payload?.url)].filter(Boolean).join(" ");
    } else if (body?.event_name !== "user_send_text") {
      const label = ({ user_send_audio: "[tin thoại]", user_send_video: "[video]", user_send_file: "[tệp]", user_send_location: "[vị trí]", user_send_sticker: "[sticker]", user_send_gif: "[ảnh động]" } as Record<string, string>)[body?.event_name];
      if (label && body.sender?.id) await this.inbox.recordMessage("zalo-oa", body.sender.id, { role: "customer", text: label, name: await this.fetchCustomerName(body.sender.id) });
      return;
    }
    if (!incomingText && !images.length) {
      if (body.event_name === "user_send_image" && body.sender?.id) await this.inbox.recordMessage("zalo-oa", body.sender.id, { role: "customer", text: "[ảnh không tải được]", name: await this.fetchCustomerName(body.sender.id) });
      return;
    }
    const contactId = body.sender?.id;
    const conversationName = await this.fetchCustomerName(contactId);
    const messageId = body.message?.msg_id ? "oa:" + body.message.msg_id : undefined;
    if (this.isBlocked()) {
      // Gửi không được thì gọi AI chỉ tốn tiền — vẫn lưu tin để nhân viên trả lời tay.
      await this.inbox.recordMessage("zalo-oa", contactId, { role: "customer", text: (images.length ? "[ảnh] " : "") + incomingText, name: conversationName, messageId });
      return;
    }
    const answer = await this.replyEngine.reply("zalo-oa", contactId, incomingText, { messageId, conversationName, images, onQueued: onSaved });
    if (answer) await this.send(contactId, answer).catch((e) => reportSendFailure(this.inbox, this.reportError, "zalo-oa", contactId, e.message));
  }
}
