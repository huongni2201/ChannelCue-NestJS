import { asError } from "../../../infrastructure/errors.js";
import { http, jsonBody } from "../lib/http.mjs";
import { FACEBOOK_GRAPH } from "../lib/facebook-graph.mjs";
import crypto from "node:crypto";
import { imageDataUri, extractImages } from "../lib/web-content.mjs";
import { staffReplied, reportSendFailure, sendImages, sendText } from "./shared.mjs";
import type { WebhookChannel } from "./channel.mjs";
import { openIncoming, type Incoming } from "../domain/incoming.mjs";
import { TAKEOVER_MINUTES } from "../domain/inbox.mjs";

/** Số ký tự tối đa của một tin Messenger. */
const MAX_TEXT = 2000;

// ---------------- Facebook Fanpage (Messenger) ----------------
// Gắn vào mọi tin app này gửi; Meta trả lại nguyên trong tin vọng, nên nhận ra được cả khi vọng về trước lúc lệnh gửi trả xong.
const OWN_MESSAGE = "channelcue";
const BAD_TOKEN_CODE = 190;   // Graph: token hết hạn, bị thu hồi hoặc sai
// Trả lời tức thì / tin vắng mặt của Meta đi từ hộp thư Trang và không có dấu gì riêng: chỉ nhận ra được
// qua app_id hộp thư (tài liệu Meta ghi hai giá trị) và việc nó tới ngay khi khách mở cuộc chat.
const INBOX_APP_IDS = ["26390203743090", "263902037430900"];
const AUTO_REPLY_MS = 5000;
const NEW_CONVERSATION_MS = 4 * 3600e3;   // khách im chừng này rồi nhắn lại = mở cuộc mới
const echoId = (echo: Record<string, any>) => String(echo.message.mid ?? echo.timestamp);

export class FacebookPage implements WebhookChannel {
  readonly id = "fb";

  readonly replyEngine: import("../domain/reply-engine.mjs").ReplyEngine;
  readonly inbox: import("../domain/inbox.mjs").Inbox;
  readonly getConfig: () => Record<string, any>;
  readonly reportError: (channel: string, error: string) => void;
  customerNames: Map<string, string>;
  private readonly incoming: Incoming;
  private resubscribeTimer?: ReturnType<typeof setTimeout>;
  private running = false;
  private lastSubscribeError = "";
  private readonly badTokenPages = new Set<string>();   // Page ID có token bị Meta từ chối ở lần gọi gần nhất
  // shortcut: chỉ nhớ trong RAM, sau khởi động lại tin đầu của mỗi khách được coi là mở cuộc; đọc từ DB nếu cần chính xác hơn.
  private readonly customerTimes = new Map<string, { last: number; opened: number }>();

  constructor({ replyEngine, inbox, getConfig, reportError, incoming = openIncoming() }: Pick<FacebookPage, "replyEngine" | "inbox" | "getConfig" | "reportError"> & { incoming?: Incoming }) {
    this.incoming = incoming;
    incoming.on("fb", (event, onSaved) => this.handleWebhook(event, onSaved), (events) => this.lookAhead(events));
    this.replyEngine = replyEngine;
    this.inbox = inbox;
    this.getConfig = getConfig;
    this.reportError = reportError;
    this.customerNames = new Map();   // psid -> tên khách (đỡ gọi Graph nhiều lần)
  }

  get status() {
    const pages: Record<string, any>[] = this.getConfig().facebook?.pages || [];
    if (!pages.length) return "chưa nối";
    const bad = pages.filter((p) => this.badTokenPages.has(String(p.id))).map((p) => p.name || p.name || p.id);
    return bad.length ? "lỗi token: " + bad.join(", ") : "đang chạy";   // màn Cảnh báo bắt chữ "lỗi"
  }

  // Theo khách: mã các tin vọng của nhân viên đang chờ xử lý trong gói hiện tại.
  private readonly staffWaiting = new Map<string, Set<string>>();

  private noteCustomer(contactId: string, at: number) {
    const previous = this.customerTimes.get(contactId);
    this.customerTimes.set(contactId, { last: at, opened: previous && at - previous.last < NEW_CONVERSATION_MS ? previous.opened : at });
  }

  private isMetaAutoReply(contactId: string, echo: Record<string, any>) {
    const sinceOpened = echo.timestamp - (this.customerTimes.get(contactId)?.opened ?? NaN);
    return INBOX_APP_IDS.includes(String(echo.message.app_id)) && sinceOpened >= 0 && sinceOpened <= AUTO_REPLY_MS;
  }

  // Tin Trang gửi đi mà không phải của app này = người khác đã trả lời (nhân viên ở hộp thư Trang, bot hay app khác).
  private async handleEcho(pageId: string, echo: Record<string, any>, text: string) {
    const { metadata, mid } = echo.message;
    const contactId = `${pageId}:${echo.recipient.id}`;
    try {
      if (metadata === OWN_MESSAGE || (mid && this.replyEngine.isDuplicate("fbecho:" + mid))) return;
      if (this.isMetaAutoReply(contactId, echo)) {
        await this.inbox.recordMessage("fb", contactId, { role: "bot", text, source: "tự động Meta", at: echo.timestamp });
        return;
      }
      // Tin về trễ thì thời gian bot nghỉ vẫn tính từ lúc người ta trả lời.
      const minutes = echo.timestamp ? Math.min(TAKEOVER_MINUTES, TAKEOVER_MINUTES - (Date.now() - echo.timestamp) / 60e3) : TAKEOVER_MINUTES;
      await staffReplied(this.inbox, "fb", contactId, text, minutes, echo.timestamp);
    } finally {
      // Chỉ gỡ cờ của đúng tin này và sau khi đã ghi tiếp quản; tin vọng khác trong lô không được gỡ thay.
      const waiting = this.staffWaiting.get(contactId);
      if (waiting?.delete(echoId(echo)) && !waiting.size) this.staffWaiting.delete(contactId);
    }
  }

  /** Lỗi khác 190 không nói gì về token nên giữ nguyên trạng thái; không lỗi thì token dùng được. */
  private noteToken(pageId: unknown, error?: { code?: number }) {
    if (error?.code === BAD_TOKEN_CODE) this.badTokenPages.add(String(pageId));
    else if (!error) this.badTokenPages.delete(String(pageId));
  }

  // Meta huỷ đăng ký Trang khi webhook lỗi liên tục chừng 1 giờ (máy tắt qua đêm, đường hầm rớt) và không tự bật lại.
  async start() {
    this.running = true;
    await this.resubscribe();
  }

  stop() {
    this.running = false;
    clearTimeout(this.resubscribeTimer);
  }

  private async resubscribe() {
    const pages = (this.getConfig().facebook?.pages || []).filter((t: { token?: string }) => t.token);
    const error = (await Promise.all(pages.map((t: Record<string, any>) => this.findPage(t)))).filter(Boolean).join(" · ");
    if (error && error !== this.lastSubscribeError) this.reportError("fb", error);
    this.lastSubscribeError = error;
    // Lỗi (thường là mạng chưa lên lúc mới bật máy) thì thử lại sớm.
    if (this.running) this.resubscribeTimer = setTimeout(() => void this.resubscribe(), error ? 5 * 60e3 : 3600e3).unref();
  }

  verifyWebhook(q: URLSearchParams) {
    const facebookConfig = this.getConfig().facebook || {};
    return q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === facebookConfig.verifyToken ? q.get("hub.challenge") : null;
  }

  verifySignature(body: Buffer, signature: unknown) {
    const appSecret = this.getConfig().facebook?.appSecret;
    if (!appSecret) return false;   // chưa nhập App Secret thì không kiểm được → từ chối, không nhận tin giả
    const expected = "sha256=" + crypto.createHmac("sha256", appSecret).update(body).digest("hex");
    return typeof signature === "string" && signature.length === expected.length && crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  }

  findConfiguredPage(pageId: string) { return (this.getConfig().facebook?.pages || []).find((t: { id: string }) => String(t.id) === String(pageId)); }

  // Kiểm token đúng Trang và đăng ký Trang vào webhook của app (subscribed_apps). Thiếu bước
  // đăng ký này Facebook không gửi tin nào về dù Callback URL đã xác minh — lỗi hay gặp nhất.
  async findPage(t: Record<string, any>) {
    try {
      const me = jsonBody(await http.get(FACEBOOK_GRAPH + "me", { params: { fields: "id,name", access_token: t.token } }));
      if (me.error) { this.noteToken(t.id, me.error); return `Trang ${t.name || t.id}: token không dùng được — ${me.error.message}`; }
      if (String(me.id) !== String(t.id)) return `Trang ${t.name || t.id}: token này là của "${me.name}" (ID ${me.id}), không phải Page ID đã nhập. Cần Page Access Token, không phải User token.`;
      this.noteToken(t.id);
      const subscription = jsonBody(await http.post(`${FACEBOOK_GRAPH}${t.id}/subscribed_apps`, null, { params: { subscribed_fields: "messages,messaging_postbacks,message_echoes,standby", access_token: t.token } }));
      this.noteToken(t.id, subscription.error);
      if (!subscription.success) return `Trang ${me.name}: chưa đăng ký nhận tin được — ${subscription.error?.message || "không rõ"}. Token cần quyền pages_messaging và pages_manage_metadata.`;
      return null;
    } catch (caught) { const e = asError(caught); return `Trang ${t.name || t.id}: không gọi được Facebook — ${e.message}`; }
  }

  async fetchCustomerName(page: Record<string, any>, psid: string) {
    if (this.customerNames.has(psid)) return this.customerNames.get(psid);
    try {
      const j = jsonBody(await http.get(`${FACEBOOK_GRAPH}${psid}`, { params: { fields: "name", access_token: page.token } }));
      if (j.name) { this.customerNames.set(psid, j.name); return j.name; }
    } catch { /* không có quyền đọc tên thì để trống */ }
    return null;
  }

  /** `byStaff`: tin do người gõ — chỉ loại này được dùng thẻ HUMAN_AGENT. */
  async send(contactId: string, fullText: string, _kind?: string, byStaff = false) {
    const { text, images } = extractImages(fullText);
    await sendText(text, MAX_TEXT, (part) => this._sendRaw(contactId, { text: part }, byStaff));
    await sendImages(this.inbox, this.reportError, "fb", contactId, images, !!text, (url) => this._sendRaw(contactId, { attachment: { type: "image", payload: { url, is_reusable: false } } }, byStaff));
  }

  async _sendRaw(contactId: string, message: Record<string, any>, byStaff = false) {
    const [pageId, psid] = String(contactId).split(":");
    const page = this.findConfiguredPage(pageId);
    if (!page) throw new Error("Không còn Trang " + pageId + " trong cấu hình.");
    const post = (extra: Record<string, any>) => http.post(`${FACEBOOK_GRAPH}${page.id}/messages`,
      { recipient: { id: psid }, message: { ...message, metadata: OWN_MESSAGE }, ...extra }, { params: { access_token: page.token } },
    ).then((r) => ({ ok: r.status < 400, j: jsonBody(r) }));
    // Trong 24 giờ kể từ tin cuối của khách: gửi thường. Quá 24 giờ Meta chỉ cho gửi kèm thẻ
    // HUMAN_AGENT (7 ngày) — chính sách Meta chỉ dành cho người thật trả lời, và cần app được duyệt quyền,
    // nên chỉ dùng cho tin người gõ, khi gửi thường bị từ chối.
    let r = await post({ messaging_type: "RESPONSE" });
    if (!r.ok && byStaff && [10, 551, 2018278].includes(r.j?.error?.code ?? r.j?.error?.error_subcode)) {
      r = await post({ messaging_type: "MESSAGE_TAG", tag: "HUMAN_AGENT" });
    }
    this.noteToken(page.id, r.ok ? undefined : r.j?.error ?? {});
    if (!r.ok) {
      const error = r.j?.error?.message || "lỗi không rõ";
      throw new Error(/24|window|outside/i.test(error)
        ? "Fanpage: đã quá 24 giờ từ tin cuối của khách — " + (byStaff
          ? "Meta chỉ cho trả lời tiếp khi app có quyền Human Agent. Trả lời trong Meta Business Suite."
          : "bot không được tự gửi. Nhân viên trả lời khách từ Hộp thư.")
        : "Fanpage: " + error);
    }
  }

  // Sự kiện trong một gói được xử lý lần lượt (mỗi cái có thể chờ AI), nên xem trước cả gói:
  // giờ của mọi khách, và cuộc nào nhân viên đã trả lời rồi.
  private lookAhead(bodies: Record<string, any>[]) {
    const events = bodies.flatMap((body) => body?.entry || []).flatMap((e: Record<string, any>) => [...(e.messaging || []), ...(e.standby || [])].map((m: Record<string, any>) => ({ pageId: e.id, m })));
    for (const { pageId, m } of events) if (m.sender && (m.message ? !m.message.is_echo : m.postback)) this.noteCustomer(`${pageId}:${m.sender.id}`, m.timestamp);
    for (const { pageId, m } of events) {
      if (!m.message?.is_echo || m.message.metadata === OWN_MESSAGE) continue;
      const contactId = `${pageId}:${m.recipient.id}`;
      // Tin vọng cũ, trả lời cho câu trước đó, không giữ chân tin khách mới.
      const old = m.timestamp && Date.now() - m.timestamp >= TAKEOVER_MINUTES * 60e3;
      if (old && !(m.timestamp >= (this.customerTimes.get(contactId)?.last ?? Infinity))) continue;
      if (!this.isMetaAutoReply(contactId, m)) this.staffWaiting.set(contactId, (this.staffWaiting.get(contactId) ?? new Set()).add(echoId(m)));
    }
  }

  /** Ghi từng tin xuống đĩa rồi mới trả về hàm xử lý. */
  accept(body: Record<string, any>) {
    this.lookAhead([body]);
    return this.incoming.accept("fb", (body?.entry || []).flatMap(({ messaging = [], standby = [], ...e }: Record<string, any>) => [
      ...messaging.map((m: unknown) => ({ entry: [{ ...e, messaging: [m] }] })),
      ...standby.map((m: unknown) => ({ entry: [{ ...e, standby: [m] }] })),
    ]));
  }

  async handleWebhook(body: Record<string, any>, onSaved?: () => void) {
    for (const e of body?.entry || []) {
      const page = this.findConfiguredPage(e.id);
      if (!page) continue;
      // standby: app khác đang giữ cuộc chat (Handover Protocol) → chỉ ghi lại, không bao giờ trả lời.
      const standby = new Set<unknown>(e.standby || []);
      for (const m of [...(e.messaging || []), ...(e.standby || [])]) {
        // Ảnh: attachments type=image; link chia sẻ: type=fallback có payload.url.
        // Khách bấm "Bắt đầu" / nút menu: coi tiêu đề nút là tin nhắn.
        if (m.postback && !m.message) m.message = { text: m.postback.title || m.postback.payload, mid: "pb:" + m.timestamp + ":" + m.sender?.id };
        // Ghi trước mọi await: tin vọng tự động có thể tới khi tin khách còn đang xử lý.
        if (m.message && !m.message.is_echo) this.noteCustomer(`${e.id}:${m.sender.id}`, m.timestamp);
        const attachments = m.message?.attachments || [];
        const text = [m.message?.text, ...attachments.filter((a: { type: string }) => a.type === "fallback").map((a: Record<string, any>) => a.payload?.url)]
          .filter(Boolean).join(" ");
        const hasImages = attachments.some((a: Record<string, any>) => a.type === "image" && a.payload?.url && !a.payload?.sticker_id);
        if (m.message?.is_echo) {
          await this.handleEcho(e.id, m, text || (hasImages ? "[ảnh]" : "[tệp đính kèm]"));
          continue;
        }
        if (!text && !hasImages) {
          const other = attachments.find((a: Record<string, any>) => a.type !== "fallback");
          if (other) {
            const label = other.payload?.sticker_id ? "[sticker]" : ({ audio: "[tin thoại]", video: "[video]", file: "[tệp]", location: "[vị trí]" } as Record<string, string>)[other.type] || "[tin không hỗ trợ]";
            await this.inbox.recordMessage("fb", `${e.id}:${m.sender.id}`, { role: "customer", text: label, name: await this.fetchCustomerName(page, m.sender.id), at: m.timestamp });
          }
          continue;
        }
        const contactId = `${e.id}:${m.sender.id}`;
        const name = await this.fetchCustomerName(page, m.sender.id);
        const conversationName = name ? `${name} · ${page.name || "Fanpage"}` : null;
        if (standby.has(m) || this.staffWaiting.has(contactId)) {
          await this.inbox.recordMessage("fb", contactId, { role: "customer", text: (hasImages ? "[ảnh] " : "") + text, name: conversationName, messageId: m.message.mid ? "fb:" + m.message.mid : undefined, at: m.timestamp });
          continue;
        }
        const images: string[] = [];
        for (const a of attachments.filter((x: Record<string, any>) => x.type === "image" && x.payload?.url && !x.payload?.sticker_id).slice(0, 2)) {
          const dataUri = await imageDataUri(a.payload.url, { keepLink: true }); if (dataUri) images.push(dataUri);
        }
        if (!text && !images.length) {
          await this.inbox.recordMessage("fb", contactId, { role: "customer", text: "[ảnh không tải được]", name: conversationName, at: m.timestamp });
          continue;
        }
        const answer = await this.replyEngine.reply("fb", contactId, text, { messageId: m.message.mid ? "fb:" + m.message.mid : undefined, conversationName, images, onQueued: onSaved, sentAt: m.timestamp });
        if (!answer) continue;
        await this.send(contactId, answer).catch((err) => reportSendFailure(this.inbox, this.reportError, "fb", contactId, `${page.name || e.id} — ${err.message}`));
      }
    }
  }
}
