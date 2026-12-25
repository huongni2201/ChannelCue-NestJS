import { asError } from "../../../infrastructure/errors.js";
import crypto from "node:crypto";
import { tokenize } from "./knowledge-base.mjs";
import { stripDiacritics } from "../lib/text.mjs";
import { ErpRepository, type Change, type Database } from "./erp-repository.mjs";
import { ErpSync, sheetSource, type ImportOptions, type ImportReport } from "./erp-sync.mjs";
export { findDriveFolder } from "./erp-sync.mjs";

const CHANNEL_LABELS: Record<string, string> = { zalo: "zalo", zalo2: "zalo", zalo3: "zalo", "zalo-oa": "zalo", fb: "facebook", telegram: "telegram", web: "web" };
const localPhone = (p: unknown) => String(p || "").replace(/\D/g, "").replace(/^84/, "0");
// Đơn từ chat: "mua/lấy" đơn lẻ chưa đủ, cần số điện thoại hoặc câu chốt rõ; phủ định thì bỏ.
const ORDER_VERB = /(?<!\p{L})(chốt|chot|đặt|dat hang|lấy|lay|ship cho|gửi cho|mua)(?!\p{L})/iu;
const ORDER_SURE = /(?<!\p{L})(?:(?:chốt|chot|đặt|dat hang|ship cho|gửi cho)(?!\p{L})|(?:lấy|lay|mua)\s+\d)/iu;
const ORDER_NEGATED = /(?<!\p{L})(?:chưa|không|ko|chẳng|đừng|huỷ|hủy)\s+(?:\p{L}+\s+)?(?:chốt|chot|đặt|lấy|lay|mua|ship|gửi)(?!\p{L})/iu;
const NO_PRICE = "CHƯA CÓ GIÁ — báo giá cho khách trước khi duyệt. ";
const QUESTION = /\?|(?<!\p{L})(?:không|ko)\s*$/iu;
const makeId = () => Date.now().toString(36) + crypto.randomBytes(4).toString("hex");
const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const formatMoney = (n: number) => Number(n || 0).toLocaleString("vi-VN") + "đ";
// Sheet được kéo lại mỗi 5 phút: quá 30 phút không thành công thì dữ liệu không còn được coi là hiện tại.
const SHEET_STALE_MS = 30 * 60e3;
const isStale = (lastOkAt: unknown) => !lastOkAt || Date.now() - Number(lastOkAt) > SHEET_STALE_MS;

// Bot chỉ đọc tài liệu chủ chủ động dành cho khách: thư mục "Trả lời khách" hoặc tệp nhập từ Google Drive.
// Còn lại (báo cáo, công nợ, đối thủ, tài liệu AI viết) là nội bộ. AI không ghi được vào hai nơi này (xem DOC_FOLDER ở ai-staff).
export const CUSTOMER_FOLDER = "Trả lời khách";
const SHEET_ROW_STALE_MS = 24 * 3600e3;
const chatRecordId = (key: string) => "kc-" + key.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80);
const isForCustomers = (folder: unknown) => folder === CUSTOMER_FOLDER || String(folder || "").startsWith("Drive/");
const knowledgeName = (id: unknown) => "noi-bo-" + String(id).slice(0, 40) + ".md";

export class Erp extends ErpRepository {
  private readonly sync: ErpSync;
  private readonly knowledgeBase;
  private readonly log;

  constructor(db: Database, { knowledgeBase, log = () => {} }: { knowledgeBase?: Pick<import("./knowledge-base.mjs").KnowledgeBase, "save" | "remove"> & Partial<Pick<import("./knowledge-base.mjs").KnowledgeBase, "list">>; log?: (kind: string, text: string) => void } = {}) {
    super(db, change => this.syncDocument(change));
    this.knowledgeBase = knowledgeBase;
    this.log = log;
    this.sync = new ErpSync(this, log, makeId);
  }

  importSheet(link: string, kind: string, options?: ImportOptions) { return this.sync.importSheet(link, kind, options); }
  importCsv(text: string, kind: string, sourceKey = "", options?: ImportOptions) { return this.sync.importCsv(text, kind, sourceKey, options); }
  exportCsv(db: string, store: string) { return this.sync.exportCsv(db, store); }
  forgetSheet(link: string) { return this.deleteSheetSync(sheetSource(link).key); }

  /** Sheet đã lưu kèm lỗi, lần thành công cuối, cờ quá hạn; `sheetRieng`: mọi trạng thái đồng bộ không thuộc link đã lưu (Sheet riêng tư, Sheet đã gỡ). */
  async sheetHealth<T extends { link: string }>(saved: T[]) {
    const states = await this.sheetSyncStates();
    const state = (key: string) => {
      const row = states.get(key);
      const report: ImportReport = JSON.parse(String(row?.report || "{}"));
      return { ...report, loi: String(row?.last_error || ""), lucCuoi: Number(row?.last_ok_at || 0), cu: isStale(row?.last_ok_at) };
    };
    const savedKeys = new Set(saved.map((s) => sheetSource(s.link).key));
    // `canhBao`: Sheet đã lưu lỗi hoặc quá hạn; Sheet khác thì lỗi, hoặc từng đồng bộ được rồi ngừng.
    return {
      sheets: saved.map((s) => { const x = state(sheetSource(s.link).key); return { ...s, ...x, canhBao: !!x.loi || x.cu }; }),
      sheetRieng: [...states.keys()].filter((key) => !savedKeys.has(key)).map((key) => { const x = state(key); return { key, ...x, canhBao: !!x.loi || (!!x.lucCuoi && x.cu) }; }),
    };
  }
  scanFolder(folder: string) { return this.sync.scanFolder(folder); }

  async syncDocument(d: Change) {
    if (!this.knowledgeBase) return;
    if (d.v && isForCustomers(d.v.thuMuc)) await this.knowledgeBase.save(knowledgeName(d.v.id), `# ${d.v.ten}\n(${d.v.thuMuc})\n\n${d.v.noiDung || ""}`);
    else await this.knowledgeBase.remove(knowledgeName(d.v?.id ?? d.id));
  }

  /** Gỡ tài liệu nội bộ bản cũ đã nạp vào kho của bot. Chạy lại được. */
  async pruneKnowledge() {
    if (!this.knowledgeBase?.list) return 0;
    const allowed = new Set((await this.readAll("revidapi-vanhanh", "taiLieu")).filter((t) => isForCustomers(t.thuMuc)).map((t) => knowledgeName(t.id)));
    let removed = 0;
    for (const { name } of await this.knowledgeBase.list()) {
      if (name.startsWith("noi-bo-") && !allowed.has(name)) { await this.knowledgeBase.remove(name); removed++; }
    }
    return removed;
  }

  private productCache?: { version: number; list: any[] };

  // ---------- Bot đọc hàng thật ----------
  async listProducts() {
    // Mỗi tin khách đều hỏi: chỉ đọc và tách từ lại khi kho hàng đổi.
    const version = await this.catalogVersion();
    if (this.productCache?.version !== version) this.productCache = { version,
      list: (await this.readAll("revidapi-erp", "sanPham")).map((s) => ({ ...s, _tu: new Set(tokenize(`${s.ten} ${s.ma} ${s.nhom}`)) })) };
    return this.productCache!.list;
  }

  /** Dòng giá/tồn của các mã khớp câu khách hỏi — đưa vào ngữ cảnh như một đoạn tài liệu. */
  async findProducts(query: string, max = 6) {
    const queryTokens = tokenize(query);
    if (!queryTokens.length) return null;
    const scored = (await this.listProducts()).map((s) => ({ s, d: queryTokens.filter((t) => s._tu.has(t)).length + (queryTokens.includes(stripDiacritics(String(s.ma).toLowerCase())) ? 3 : 0) }))
      .filter((x) => x.d >= Math.min(2, queryTokens.length) || x.d >= 3).sort((a, b) => b.d - a.d).slice(0, max);
    if (!scored.length) return null;
    // Hàng từ Sheet chỉ mới bằng lần đồng bộ thành công cuối; hàng không có trạng thái đồng bộ do app tự quản.
    const states = await this.sheetSyncStates();
    const syncedAt = scored.map(({ s }) => states.get(s.nguonSheet)).map((row) => row && Number(row.last_ok_at || 0));
    const lines = scored.map(({ s }, i) => {
      const stock = syncedAt[i] !== undefined && isStale(syncedAt[i]) ? "chưa rõ tồn kho (dữ liệu cũ)" : s.ton == null ? "chưa rõ tồn kho" : s.ton > 0 ? `còn ${s.ton}` : "HẾT HÀNG";
      const price = s.giaBan > 0 ? `giá ${formatMoney(s.giaBan)}/${s.dvt || "cái"}` : "chưa có giá (không báo giá)";
      return `- ${s.ten} (mã ${s.ma}): ${price}, ${stock}`;
    });
    const sheetTimes = syncedAt.filter((t) => t !== undefined);
    // Giờ ghi trên đoạn là giờ đồng bộ Sheet, hoặc giờ hàng đổi — không phải giờ khách hỏi.
    const updated = sheetTimes.length ? Math.min(...sheetTimes) : Math.max(0, ...scored.map(({ s }) => Number(s.sua) || 0));
    const time = updated ? new Date(updated).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "";
    // Hàng Sheet chưa có trạng thái đồng bộ (dữ liệu từ bản cũ): xét theo giờ hàng đổi.
    const oldRow = scored.some(({ s }, i) => s.nguonSheet && syncedAt[i] === undefined && Date.now() - (Number(s.sua) || 0) > SHEET_ROW_STALE_MS);
    const header = !oldRow && !sheetTimes.some(isStale) ? `[KHO] Giá bán và tồn kho hiện tại (${time ? "cập nhật lúc " + time : "không rõ lúc cập nhật"}):`
      : `[KHO] Giá bán và tồn kho (${time ? `đồng bộ lần cuối ${time}` : "chưa đồng bộ thành công lần nào"}, dữ liệu có thể đã cũ):`;
    return { source: "Kho hàng", labelled: true, text: header + "\n" + lines.join("\n"), _sp: scored.map((x) => x.s) };
  }

  /** Đơn bot đã ghi cho đúng cuộc này (mới nhất trước) — để AI không đoán trạng thái đơn. */
  async chatOrders(key: string, max = 3) {
    const mark = `(${chatRecordId(key)})`;
    const status: Record<string, string> = { cho: "CHỜ shop xác nhận", xong: "shop đã xác nhận", huy: "đã huỷ" };
    return (await this.readAll("revidapi-erp", "donHang")).filter((d) => d.ghiChu?.includes(mark))
      .sort((a, b) => (b.tao || 0) - (a.tao || 0)).slice(0, max)
      .map((d) => `${d.so}: ${(d.dong || []).map((l: { sl: number; ten: string }) => `${l.sl} × ${l.ten}`).join(", ")} — ${status[d.trangThai] || d.trangThai}`);
  }

  // ---------- Tin khách → Hộp chat + CRM ----------
  /** Gọi sau mỗi tin hộp thư ghi (khách, bot, nhân viên). */
  async recordChatMessage(channel: string, contactCode: string, { role, text, name, at = Date.now() }: { role: string; text: string; name?: string; at?: number }) {
    if (channel === "thu" || !["khach", "bot", "nhan_vien"].includes(role)) return;
    try {
      const key = `${channel}:${contactCode}`, id = chatRecordId(key);
      const existing = await this.readOne("revidapi-vanhanh", "hoiThoai", id);
      // Kênh web không có tên tài khoản: lấy từ câu "mình là Anh Tuấn", "tên em là Lan".
      const statedName = role === "khach" && /(?:[Mm]ình|[Ee]m|[Tt]ôi|[Tt]ui|[Tt]ên)\s+(?:tên\s+)?là\s+((?:[Aa]nh|[Cc]hị|[Ee]m|[Cc]ô|[Cc]hú|[Bb]ác)?\s*\p{Lu}\p{Ll}*(?:\s+\p{Lu}\p{Ll}*){0,3})/u.exec(text)?.[1].trim();
      const isPlaceholder = (x?: string) => !x || /^Khách /.test(x);
      const customerName = (!isPlaceholder(name) && name) || (!isPlaceholder(existing?.ten) && existing.ten) || statedName || name || existing?.ten || "Khách " + String(contactCode).slice(-4);
      const changes: Change[] = [];
      let contactId = existing?.lienHeId || "";
      const phone = role === "khach" && /(?<![\d\w])(?:\+?84|0)[35789](?:[\s.-]?\d){8}(?![\d\w])/.exec(text)?.[0].replace(/[\s.-]/g, "").replace(/^\+?84/, "0");
      if (!contactId && role === "khach") {
        const list = await this.readAll("revidapi-crm", "lienHe");
        // Chỉ gộp theo số điện thoại: trùng tên là chuyện thường, gộp nhầm thì không tách lại được.
        const contact = phone && list.find((l) => localPhone(l.sdt) === phone);
        if (contact) contactId = contact.id;
        else {
          const now = Date.now(); contactId = makeId();
          changes.push({ db: "revidapi-crm", kho: "lienHe", id: contactId, v: { id: contactId, ten: customerName, email: "", sdt: phone || "", congTy: "", nhan: [CHANNEL_LABELS[channel] || channel, "Khách mới từ chat"], ghiChu: "Tự tạo từ Kênh Chat", tao: now, sua: now } });
        }
      } else if (phone && contactId) {
        const contact = await this.readOne("revidapi-crm", "lienHe", contactId);
        if (contact && !contact.sdt) changes.push({ db: "revidapi-crm", kho: "lienHe", id: contact.id, v: { ...contact, sdt: phone, sua: Date.now() } });
      }
      if (statedName && contactId && isPlaceholder(existing?.ten)) {
        const contact = await this.readOne("revidapi-crm", "lienHe", contactId);
        if (contact && isPlaceholder(contact.ten)) changes.push({ db: "revidapi-crm", kho: "lienHe", id: contact.id, v: { ...contact, ten: customerName, sua: Date.now() } });
      }
      // Sắp theo giờ gửi: tin chép bù đến muộn vẫn nằm đúng chỗ.
      const message = [...(existing?.tin || []), { tu: role === "khach" ? "khach" : "shop", chu: String(text), luc: at }].sort((a, b) => a.luc - b.luc).slice(-200);
      const status = role === "khach" ? (existing?.tt === "dang" ? "dang" : "moi") : "dang";
      changes.push({ db: "revidapi-vanhanh", kho: "hoiThoai", id, v: { id, kenh: CHANNEL_LABELS[channel] || "web", ten: customerName, lienHeId: contactId, nguoiId: existing?.nguoiId || "", tt: status, tin: message, sua: Date.now() } });
      await this.writeMany(changes, "kenh-chat");
      // Lỗi tạo đơn không được làm mất tin khách và câu trả lời: báo người làm tay.
      if (role === "khach") await this.createPendingOrder(key, id, contactId, customerName, text, phone).catch(async (caught) => {
        this.log("loi", "Tạo đơn chờ từ chat: " + asError(caught).message);
        await this.db.exec("INSERT INTO messages (conversation_key, role, text, sent_at, source) VALUES ($1, 'ghi_chu', $2, $3, 'don')", [key, "⚠ Chưa tạo được đơn từ tin này, cần tạo tay.", Date.now()]);
      });
    } catch (caught) { const e = asError(caught); this.log("loi", "Ghi tin vào Hộp chat: " + e.message); throw e; }
  }

  /** Khách chốt (câu chốt rõ, hoặc ý mua kèm SĐT) + tên hàng → đơn CHỜ DUYỆT. Không trừ kho, không ghi thu. */
  async createPendingOrder(key: string, chatId: string, contactId: string, name: string, text: string, phone: string | false | undefined) {
    if (!ORDER_VERB.test(text) || ORDER_NEGATED.test(text) || (!phone && (QUESTION.test(text) || !ORDER_SURE.test(text)))) return;
    const asked = /(\d{1,3})\s*(?:cái|chiếc|bộ|cai|chiec|bo|sp)/i.exec(text) || /(?:chốt|chot|lấy|lay|đặt|dat|mua|sl|x)\s*(\d{1,3})(?!\d)/i.exec(text);
    const named = await this.findProducts(text, 3);
    const existing = (await this.readAll("revidapi-erp", "donHang")).find((d) => d.trangThai === "cho" && d.ghiChu?.includes(`(${chatId})`));
    if (existing) {
      // Nhân viên đã sửa đơn, hoặc khách mua THÊM: để người xử lý, không ghi đè.
      if (JSON.stringify(existing.dong) !== existing.botDong || /(?<!\p{L})thêm(?!\p{L})/iu.test(text)) return;
      const line = existing.dong[0], sp = named?._sp[0];
      const product = sp && sp.id !== line.spId ? { spId: sp.id, ten: sp.ten, gia: sp.giaBan, giaVon: sp.giaVon } : {};
      const dong = [{ ...line, ...product, sl: asked ? Number(asked[1]) : line.sl }];
      const sdt = phone || existing.sdt;
      if (JSON.stringify(dong) === existing.botDong && sdt === existing.sdt) return;
      const ghiChu = (dong[0].gia > 0 ? "" : NO_PRICE) + String(existing.ghiChu).replace(NO_PRICE, "");
      await this.writeMany([{ db: "revidapi-erp", kho: "donHang", id: existing.id, v: { ...existing, dong, botDong: JSON.stringify(dong), sdt, ghiChu } }], "kenh-chat");
      this.log("don", `Cập nhật đơn chờ ${existing.so}: ${name} — ${dong[0].sl} × ${dong[0].ten}`);
      return;
    }
    const recentText = (await this.db.all("SELECT text FROM messages WHERE conversation_key = $1 AND role = 'khach' ORDER BY id DESC LIMIT 6", [key])).map((x) => x.text).join(" ");
    const found = named ?? await this.findProducts(recentText + " " + text, 3);
    if (!found) return;
    const quantity = Number(asked?.[1] || 1);
    const sp = found._sp[0];
    const contact = await this.readOne("revidapi-crm", "lienHe", contactId);
    const orderNo = "CHO-" + Date.now().toString().slice(-6);
    const id = makeId();
    const dong = [{ spId: sp.id, ten: sp.ten, sl: quantity, gia: sp.giaBan, giaVon: sp.giaVon }];
    const warning = sp.giaBan > 0 ? "" : NO_PRICE;
    const order = { id, so: orderNo, ngay: today(), lienHeId: contactId, tenKhach: name, sdt: phone || contact?.sdt || "", dong, botDong: JSON.stringify(dong),
      giam: 0, phiShip: 0, thanhToan: "cong-no", daThu: 0, trangThai: "cho", ghiChu: `${warning}Bot tạo từ chat (${chatId}). Khách: "${String(text).slice(0, 120)}"`, tao: Date.now() };
    await this.writeMany([{ db: "revidapi-erp", kho: "donHang", id, v: order }], "kenh-chat");
    this.log("don", `Đơn chờ duyệt ${orderNo}: ${name} — ${quantity} × ${sp.ten}`);
  }

  // ---------- Đơn website (WooCommerce webhook) ----------
  /** Đơn Woo → đơn CHỜ DUYỆT (id cố định theo mã Woo nên Woo gửi lại/cập nhật không sinh đơn trùng). Chưa trừ kho. */
  async receiveWooOrder(o: Record<string, any>) {
    if (!o || !o.id || !Array.isArray(o.line_items)) return null;
    // Webhook và kéo bù chạy song song: đọc và ghi phải cùng một giao dịch.
    return this.db.transaction(() => this.applyWooOrder(o));
  }

  private async applyWooOrder(o: Record<string, any>) {
    const id = "woo-" + o.id, existing = await this.readOne("revidapi-erp", "donHang", id);
    const cancelled = /cancelled|refunded|failed|trash/.test(o.status || "");
    const isPaid = !!o.date_paid || /processing|completed/.test(o.status || "") && o.payment_method !== "cod";
    // Woo gửi lại hoặc giao sai thứ tự: bản cũ hơn bản đang có thì bỏ.
    const wooSua = String(o.date_modified_gmt || "") || existing?.wooSua;
    if (existing?.wooSua && wooSua < existing.wooSua) return existing;
    const wooTt = `${o.status || ""}${isPaid ? " da-tra" : ""}`;
    if (existing && existing.trangThai === "xong" && !cancelled) return existing;   // đã duyệt trong app thì giữ nguyên
    // Người ghi cuối không phải webhook = nhân viên đã sửa. Đơn do web huỷ thì vẫn sống lại được (khách trả tiền lại).
    const lastWriter = existing && (await this.db.get("SELECT nguon FROM erp WHERE db = 'revidapi-erp' AND kho = 'donHang' AND id = $1", [id]))?.nguon;
    if (existing && lastWriter !== "woocommerce") {
      // Web chưa đổi trạng thái thì không đụng đơn nhân viên đã sửa (kéo bù đọc lại đơn mỗi 15 phút).
      if (existing.wooTt === wooTt) return existing;
      if (existing.trangThai === "huy") return existing;
      if (!cancelled) {
        if (!isPaid || existing.daThu) return existing;
        const paid = { ...existing, daThu: Number(o.total) || 0, wooSua, wooTt };
        // Nguồn khác "woocommerce" để lần sau vẫn nhận ra đơn này nhân viên đã sửa.
        await this.writeMany([{ db: "revidapi-erp", kho: "donHang", id, v: paid }], "woocommerce-thu-tien");
        return paid;
      }
    }
    const sp = await this.readAll("revidapi-erp", "sanPham");
    const b = o.billing || {}, sh = o.shipping || {};
    const name = [b.first_name, b.last_name].filter(Boolean).join(" ").trim() || [sh.first_name, sh.last_name].filter(Boolean).join(" ").trim() || "Khách website";
    const lines = o.line_items.map((l: Record<string, any>) => {
      const m = sp.find((x) => l.sku && x.ma === l.sku) || sp.find((x) => x.ten?.toLowerCase() === String(l.name || "").toLowerCase());
      const quantity = Number(l.quantity) || 1;
      // subtotal = trước giảm giá. price/total đã trừ mã giảm giá, mà đơn còn trừ `giam` nữa.
      return { spId: m?.id || "", ten: l.name || m?.ten || "Sản phẩm", sl: quantity, gia: (Number(l.subtotal) || 0) / quantity, giaVon: m?.giaVon || 0 };
    });
    const address = [sh.address_1 || b.address_1, sh.city || b.city].filter(Boolean).join(", ");
    const order = { id, so: "WEB-" + (o.number || o.id), ngay: String(o.date_created || "").slice(0, 10) || today(), lienHeId: existing?.lienHeId || "", tenKhach: name, sdt: b.phone || sh.phone || "",
      dong: lines, giam: Number(o.discount_total) || 0, phiShip: Number(o.shipping_total) || 0,
      thanhToan: o.payment_method === "cod" ? "cong-no" : "chuyen-khoan", daThu: isPaid ? Number(o.total) || 0 : 0,
      trangThai: cancelled ? "huy" : "cho", ghiChu: `Website #${o.number || o.id} (${o.payment_method_title || o.payment_method || ""}, ${o.status || ""})${address ? " — " + address : ""}${o.customer_note ? " — Khách ghi: " + o.customer_note : ""}`,
      tao: existing?.tao || Date.now(), wooSua, wooTt };
    if (existing && JSON.stringify(order) === JSON.stringify(existing)) return existing;   // gửi lại / kéo bù lại: không ghi nữa
    await this.writeMany([{ db: "revidapi-erp", kho: "donHang", id, v: order }], "woocommerce");
    this.log("don", `Đơn website ${order.so}: ${name} — ${lines.length} món${cancelled ? " (huỷ)" : ""}`);
    return order;
  }
}
