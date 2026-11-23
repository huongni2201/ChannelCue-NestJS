import crypto from "node:crypto";
import { imageDataUri, extractImages } from "../lib/web-content.mjs";
import { staffReplied, reportSendFailure } from "./shared.mjs";
import type { WebhookChannel } from "./channel.mjs";

// ---------------- Facebook Fanpage (Messenger) ----------------
export class FacebookPage implements WebhookChannel {
  readonly id = "fb";

  constructor({ replyEngine, inbox, getConfig, reportError }) {
    Object.assign(this, { replyEngine, inbox, getConfig, reportError });
    this.ten = new Map();   // psid -> tên khách (đỡ gọi Graph nhiều lần)
  }

  get status() { return (this.getConfig().facebook?.trang || []).length ? "đang chạy" : "chưa nối"; }

  verifyWebhook(q) {
    const fb = this.getConfig().facebook || {};
    return q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === fb.maXacMinh ? q.get("hub.challenge") : null;
  }

  verifySignature(than, chuKy) {
    const bm = this.getConfig().facebook?.appSecret;
    if (!bm) return true;   // chưa nhập App Secret thì không kiểm được
    const dung = "sha256=" + crypto.createHmac("sha256", bm).update(than).digest("hex");
    return chuKy && chuKy.length === dung.length && crypto.timingSafeEqual(Buffer.from(chuKy), Buffer.from(dung));
  }

  trang(pageId) { return (this.getConfig().facebook?.trang || []).find((t) => String(t.id) === String(pageId)); }

  // Kiểm token đúng Trang và đăng ký Trang vào webhook của app (subscribed_apps). Thiếu bước
  // đăng ký này Facebook không gửi tin nào về dù Callback URL đã xác minh — lỗi hay gặp nhất.
  async findPage(t) {
    const G = "https://graph.facebook.com/v21.0/";
    try {
      const me = await (await fetch(`${G}me?fields=id,name&access_token=${encodeURIComponent(t.token)}`)).json();
      if (me.error) return `Trang ${t.ten || t.id}: token không dùng được — ${me.error.message}`;
      if (String(me.id) !== String(t.id)) return `Trang ${t.ten || t.id}: token này là của "${me.name}" (ID ${me.id}), không phải Page ID đã nhập. Cần Page Access Token, không phải User token.`;
      const dk = await (await fetch(`${G}${t.id}/subscribed_apps?subscribed_fields=messages,messaging_postbacks,message_echoes&access_token=${encodeURIComponent(t.token)}`, { method: "POST" })).json();
      if (!dk.success) return `Trang ${me.name}: chưa đăng ký nhận tin được — ${dk.error?.message || "không rõ"}. Token cần quyền pages_messaging và pages_manage_metadata.`;
      return null;
    } catch (e) { return `Trang ${t.ten || t.id}: không gọi được Facebook — ${e.message}`; }
  }

  async fetchCustomerName(trang, psid) {
    if (this.ten.has(psid)) return this.ten.get(psid);
    try {
      const r = await fetch(`https://graph.facebook.com/v21.0/${psid}?fields=name&access_token=${encodeURIComponent(trang.token)}`);
      const j = await r.json();
      if (j.name) { this.ten.set(psid, j.name); return j.name; }
    } catch { /* không có quyền đọc tên thì để trống */ }
    return null;
  }

  async send(ma, chuDu) {
    const { chu, anh } = extractImages(chuDu);
    if (chu) await this._gui(ma, { text: chu.slice(0, 2000) });
    for (const url of anh) await this._gui(ma, { attachment: { type: "image", payload: { url, is_reusable: false } } });
  }

  async _gui(ma, message) {
    const [pageId, psid] = String(ma).split(":");
    const trang = this.trang(pageId);
    if (!trang) throw new Error("Không còn Trang " + pageId + " trong cấu hình.");
    const goi = (them) => fetch(`https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(trang.token)}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recipient: { id: psid }, message, ...them }),
    }).then(async (r) => ({ ok: r.ok, j: await r.json().catch(() => ({})) }));
    // Trong 24 giờ kể từ tin cuối của khách: gửi thường. Quá 24 giờ Meta chỉ cho gửi kèm thẻ
    // HUMAN_AGENT (7 ngày) — thẻ này cần app được duyệt quyền, nên chỉ dùng khi thường bị từ chối.
    let r = await goi({ messaging_type: "RESPONSE" });
    if (!r.ok && [10, 551, 2018278].includes(r.j?.error?.code ?? r.j?.error?.error_subcode)) {
      r = await goi({ messaging_type: "MESSAGE_TAG", tag: "HUMAN_AGENT" });
    }
    if (!r.ok) {
      const loi = r.j?.error?.message || "lỗi không rõ";
      throw new Error(/24|window|outside/i.test(loi)
        ? "Fanpage: đã quá 24 giờ từ tin cuối của khách — Meta chỉ cho trả lời tiếp khi app có quyền Human Agent. Trả lời trong Meta Business Suite."
        : "Fanpage: " + loi);
    }
  }

  async handleWebhook(body) {
    for (const e of body?.entry || []) {
      const trang = this.trang(e.id);
      if (!trang) continue;
      for (const m of e.messaging || []) {
        // Ảnh: attachments type=image; link chia sẻ: type=fallback có payload.url.
        // Khách bấm "Bắt đầu" / nút menu: coi tiêu đề nút là tin nhắn.
        if (m.postback && !m.message) m.message = { text: m.postback.title || m.postback.payload, mid: "pb:" + m.timestamp + ":" + m.sender?.id };
        const dk = m.message?.attachments || [];
        const chu = [m.message?.text, ...dk.filter((a) => a.type === "fallback").map((a) => a.payload?.url)]
          .filter(Boolean).join(" ");
        const coAnh = dk.some((a) => a.type === "image" && a.payload?.url && !a.payload?.sticker_id);
        if (!chu && !coAnh) continue;
        if (m.message.is_echo) {
          // Tin Trang gửi đi. Không có app_id = nhân viên trả lời trong Meta Business Suite.
          if (!m.message.app_id) await staffReplied(this.inbox, "fb", `${e.id}:${m.recipient.id}`, chu || "[ảnh]");
          continue;
        }
        const ma = `${e.id}:${m.sender.id}`;
        const ten = await this.fetchCustomerName(trang, m.sender.id);
        const anh = [];
        for (const a of dk.filter((x) => x.type === "image" && x.payload?.url && !x.payload?.sticker_id).slice(0, 2)) {
          const d = await imageDataUri(a.payload.url, { giuLink: true }); if (d) anh.push(d);
        }
        const ra = await this.replyEngine.reply("fb", ma, chu, { maTin: "fb:" + m.message.mid, tenCuoc: ten ? `${ten} · ${trang.ten || "Fanpage"}` : null, anh });
        if (!ra) continue;
        await this.send(ma, ra).catch((x) => reportSendFailure(this.inbox, this.reportError, "fb", ma, `${trang.ten || e.id} — ${x.message}`));
      }
    }
  }
}
