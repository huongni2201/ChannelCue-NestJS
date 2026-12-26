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
const CUSTOMER_FOLDER = "Trả lời khách";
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

  /** Sheet đã lưu kèm lỗi, lần thành công cuối, cờ quá hạn; `standaloneSheets`: mọi trạng thái đồng bộ không thuộc link đã lưu (Sheet riêng tư, Sheet đã gỡ). */
  async sheetHealth<T extends { link: string }>(saved: T[]) {
    const states = await this.sheetSyncStates();
    const state = (key: string) => {
      const row = states.get(key);
      const report: ImportReport = JSON.parse(String(row?.report || "{}"));
      return { ...report, error: String(row?.last_error || ""), lastSyncAt: Number(row?.last_ok_at || 0), stale: isStale(row?.last_ok_at) };
    };
    const savedKeys = new Set(saved.map((s) => sheetSource(s.link).key));
    // `canhBao`: Sheet đã lưu lỗi hoặc quá hạn; Sheet khác thì lỗi, hoặc từng đồng bộ được rồi ngừng.
    return {
      sheets: saved.map((s) => { const x = state(sheetSource(s.link).key); return { ...s, ...x, warning: !!x.error || x.stale }; }),
      standaloneSheets: [...states.keys()].filter((key) => !savedKeys.has(key)).map((key) => { const x = state(key); return { key, ...x, warning: !!x.error || (!!x.lastSyncAt && x.stale) }; }),
    };
  }
  scanFolder(folder: string) { return this.sync.scanFolder(folder); }

  async syncDocument(d: Change) {
    if (!this.knowledgeBase) return;
    if (d.v && isForCustomers(d.v.folder)) await this.knowledgeBase.save(knowledgeName(d.v.id), `# ${d.v.name}\n(${d.v.folder})\n\n${d.v.content || ""}`);
    else await this.knowledgeBase.remove(knowledgeName(d.v?.id ?? d.id));
  }

  /** Gỡ tài liệu nội bộ bản cũ đã nạp vào kho của bot. Chạy lại được. */
  async pruneKnowledge() {
    if (!this.knowledgeBase?.list) return 0;
    const allowed = new Set((await this.readAll("revidapi-operations", "documents")).filter((t) => isForCustomers(t.folder)).map((t) => knowledgeName(t.id)));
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
      list: (await this.readAll("revidapi-erp", "products")).map((s) => ({ ...s, _from: new Set(tokenize(`${s.name} ${s.code} ${s.group}`)) })) };
    return this.productCache!.list;
  }

  /** Dòng giá/tồn của các mã khớp câu khách hỏi — đưa vào ngữ cảnh như một đoạn tài liệu. */
  async findProducts(query: string, max = 6) {
    const queryTokens = tokenize(query);
    if (!queryTokens.length) return null;
    const scored = (await this.listProducts()).map((s) => ({ s, d: queryTokens.filter((t) => s._from.has(t)).length + (queryTokens.includes(stripDiacritics(String(s.code).toLowerCase())) ? 3 : 0) }))
      .filter((x) => x.d >= Math.min(2, queryTokens.length) || x.d >= 3).sort((a, b) => b.d - a.d).slice(0, max);
    if (!scored.length) return null;
    // Hàng từ Sheet chỉ mới bằng lần đồng bộ thành công cuối; hàng không có trạng thái đồng bộ do app tự quản.
    const states = await this.sheetSyncStates();
    const syncedAt = scored.map(({ s }) => states.get(s.sheetSource)).map((row) => row && Number(row.last_ok_at || 0));
    const lines = scored.map(({ s }, i) => {
      const stock = syncedAt[i] !== undefined && isStale(syncedAt[i]) ? "chưa rõ tồn kho (dữ liệu cũ)" : s.stock == null ? "chưa rõ tồn kho" : s.stock > 0 ? `còn ${s.stock}` : "HẾT HÀNG";
      const price = s.salePrice > 0 ? `giá ${formatMoney(s.salePrice)}/${s.unit || "cái"}` : "chưa có giá (không báo giá)";
      return `- ${s.name} (mã ${s.code}): ${price}, ${stock}`;
    });
    const sheetTimes = syncedAt.filter((t) => t !== undefined);
    // Giờ ghi trên đoạn là giờ đồng bộ Sheet, hoặc giờ hàng đổi — không phải giờ khách hỏi.
    const updated = sheetTimes.length ? Math.min(...sheetTimes) : Math.max(0, ...scored.map(({ s }) => Number(s.updatedAt) || 0));
    const time = updated ? new Date(updated).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "";
    // Hàng Sheet chưa có trạng thái đồng bộ (dữ liệu từ bản cũ): xét theo giờ hàng đổi.
    const oldRow = scored.some(({ s }, i) => s.sheetSource && syncedAt[i] === undefined && Date.now() - (Number(s.updatedAt) || 0) > SHEET_ROW_STALE_MS);
    const header = !oldRow && !sheetTimes.some(isStale) ? `[KHO] Giá bán và tồn kho hiện tại (${time ? "cập nhật lúc " + time : "không rõ lúc cập nhật"}):`
      : `[KHO] Giá bán và tồn kho (${time ? `đồng bộ lần cuối ${time}` : "chưa đồng bộ thành công lần nào"}, dữ liệu có thể đã cũ):`;
    return { source: "Kho hàng", labelled: true, text: header + "\n" + lines.join("\n"), _sp: scored.map((x) => x.s) };
  }

  /** Đơn bot đã ghi cho đúng cuộc này (mới nhất trước) — để AI không đoán trạng thái đơn. */
  async chatOrders(key: string, max = 3) {
    const mark = `(${chatRecordId(key)})`;
    const status: Record<string, string> = { pending: "CHỜ shop xác nhận", completed: "shop đã xác nhận", cancelled: "đã huỷ" };
    return (await this.readAll("revidapi-erp", "orders")).filter((d) => d.note?.includes(mark))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, max)
      .map((d) => `${d.count}: ${(d.lines || []).map((l: { quantity: number; name: string }) => `${l.quantity} × ${l.name}`).join(", ")} — ${status[d.status] || d.status}`);
  }

  // ---------- Tin khách → Hộp chat + CRM ----------
  /** Gọi sau mỗi tin hộp thư ghi (khách, bot, nhân viên). */
  async recordChatMessage(channel: string, contactCode: string, { role, text, name, at = Date.now(), kind, sender }: { role: string; text: string; name?: string; at?: number; kind?: string; sender?: string | null }) {
    if (channel === "sandbox" || !["customer", "bot", "staff"].includes(role)) return;
    try {
      const key = `${channel}:${contactCode}`, id = chatRecordId(key);
      const existing = await this.readOne("revidapi-operations", "conversations", id);
      // Kênh web không có tên tài khoản: lấy từ câu "mình là Anh Tuấn", "tên em là Lan".
      const statedName = role === "customer" && /(?:[Mm]ình|[Ee]m|[Tt]ôi|[Tt]ui|[Tt]ên)\s+(?:tên\s+)?là\s+((?:[Aa]nh|[Cc]hị|[Ee]m|[Cc]ô|[Cc]hú|[Bb]ác)?\s*\p{Lu}\p{Ll}*(?:\s+\p{Lu}\p{Ll}*){0,3})/u.exec(text)?.[1].trim();
      const isPlaceholder = (x?: string) => !x || /^Khách /.test(x);
      const customerName = (!isPlaceholder(name) && name) || (!isPlaceholder(existing?.name) && existing.name) || statedName || name || existing?.name || "Khách " + String(contactCode).slice(-4);
      const changes: Change[] = [];
      let contactId = existing?.contactId || "";
      const phone = role === "customer" && /(?<![\d\w])(?:\+?84|0)[35789](?:[\s.-]?\d){8}(?![\d\w])/.exec(text)?.[0].replace(/[\s.-]/g, "").replace(/^\+?84/, "0");
      if (!contactId && role === "customer") {
        const list = await this.readAll("revidapi-crm", "contacts");
        // Chỉ gộp theo số điện thoại: trùng tên là chuyện thường, gộp nhầm thì không tách lại được.
        const contact = phone && list.find((l) => localPhone(l.phoneNumber) === phone);
        if (contact) contactId = contact.id;
        else {
          const now = Date.now(); contactId = makeId();
          changes.push({ db: "revidapi-crm", store: "contacts", id: contactId, v: { id: contactId, name: customerName, email: "", phoneNumber: phone || "", company: "", label: [CHANNEL_LABELS[channel] || channel, "Khách mới từ chat"], note: "Tự tạo từ Kênh Chat", createdAt: now, updatedAt: now } });
        }
      } else if (phone && contactId) {
        const contact = await this.readOne("revidapi-crm", "contacts", contactId);
        if (contact && !contact.phoneNumber) changes.push({ db: "revidapi-crm", store: "contacts", id: contact.id, v: { ...contact, phoneNumber: phone, updatedAt: Date.now() } });
      }
      if (statedName && contactId && isPlaceholder(existing?.name)) {
        const contact = await this.readOne("revidapi-crm", "contacts", contactId);
        if (contact && isPlaceholder(contact.name)) changes.push({ db: "revidapi-crm", store: "contacts", id: contact.id, v: { ...contact, name: customerName, updatedAt: Date.now() } });
      }
      // Sắp theo giờ gửi: tin chép bù đến muộn vẫn nằm đúng chỗ.
      const message = [...(existing?.messages || []), { from: role === "customer" ? "customer" : "shop", text: String(text), timestamp: at }].sort((a, b) => a.timestamp - b.timestamp).slice(-200);
      const status = role === "customer" ? (existing?.status === "format" ? "format" : "moi") : "format";
      changes.push({ db: "revidapi-operations", store: "conversations", id, v: { id, channel: CHANNEL_LABELS[channel] || "web", name: customerName, contactId: contactId, assigneeId: existing?.assigneeId || "", status: status, messages: message, updatedAt: Date.now() } });
      await this.writeMany(changes, "kenh-chat");
      // Lỗi tạo đơn không được làm mất tin khách và câu trả lời: báo người làm tay.
      if (role === "customer") await this.createPendingOrder(key, id, contactId, customerName, text, phone, kind === "group" ? { sender } : undefined).catch(async (caught) => {
        this.log("error", "Tạo đơn chờ từ chat: " + asError(caught).message);
        await this.db.exec("INSERT INTO messages (conversation_key, role, text, sent_at, source) VALUES ($1, 'note', $2, $3, 'order')", [key, "⚠ Chưa tạo được đơn từ tin này, cần tạo tay.", Date.now()]);
      });
    } catch (caught) { const e = asError(caught); this.log("error", "Ghi tin vào Hộp chat: " + e.message); throw e; }
  }

  /** Khách chốt (câu chốt rõ, hoặc ý mua kèm SĐT) + tên hàng → đơn CHỜ DUYỆT. Không trừ kho, không ghi thu. */
  async createPendingOrder(key: string, chatId: string, contactId: string, name: string, text: string, phone: string | false | undefined, group?: { sender?: string | null }) {
    if (!ORDER_VERB.test(text) || ORDER_NEGATED.test(text) || (!phone && (QUESTION.test(text) || !ORDER_SURE.test(text)))) return;
    const asked = /(\d{1,3})\s*(?:cái|chiếc|bộ|cai|chiec|bo|sp)/i.exec(text) || /(?:chốt|chot|lấy|lay|đặt|dat|mua|sl|x)\s*(\d{1,3})(?!\d)/i.exec(text);
    const named = await this.findProducts(text, 3);
    // Trong nhóm mỗi người một đơn: tin mang tiền tố "Tên: ", không biết người gửi thì luôn tạo đơn mới.
    const speaker = group ? /^([^:\n]{1,40}): /.exec(text)?.[1] : undefined;
    const sender = group ? String(group.sender || "") : "";
    const existing = (await this.readAll("revidapi-erp", "orders")).find((d) => d.status === "pending" && d.note?.includes(`(${chatId})`) && (!group || (!!sender && d.sender === sender)));
    if (existing) {
      // Nhân viên đã sửa đơn, hoặc khách mua THÊM: để người xử lý, không ghi đè.
      if (JSON.stringify(existing.lines) !== existing.botClosed || /(?<!\p{L})thêm(?!\p{L})/iu.test(text)) return;
      const line = existing.lines[0], matchedProduct = named?._sp[0];
      const product = matchedProduct && matchedProduct.id !== line.productId ? { productId: matchedProduct.id, name: matchedProduct.name, price: matchedProduct.salePrice, costPrice: matchedProduct.costPrice } : {};
      const lines = [{ ...line, ...product, quantity: asked ? Number(asked[1]) : line.quantity }];
      const phoneNumber = phone || existing.phoneNumber;
      if (JSON.stringify(lines) === existing.botClosed && phoneNumber === existing.phoneNumber) return;
      const note = (lines[0].price > 0 ? "" : NO_PRICE) + String(existing.note).replace(NO_PRICE, "");
      await this.writeMany([{ db: "revidapi-erp", store: "orders", id: existing.id, v: { ...existing, lines, botClosed: JSON.stringify(lines), phoneNumber, note } }], "kenh-chat");
      this.log("order", `Cập nhật đơn chờ ${existing.count}: ${name} — ${lines[0].quantity} × ${lines[0].name}`);
      return;
    }
    const recentText = (await this.db.all("SELECT text FROM messages WHERE conversation_key = $1 AND role = 'customer' ORDER BY id DESC LIMIT 30", [key])).map((x) => String(x.text)).filter((t) => !group || (!!speaker && t.startsWith(`${speaker}: `))).slice(0, 6).join(" ");
    const found = named ?? await this.findProducts(recentText + " " + text, 3);
    if (!found) return;
    const quantity = Number(asked?.[1] || 1);
    const matchedProduct = found._sp[0];
    const contact = await this.readOne("revidapi-crm", "contacts", contactId);
    const orderNo = "CHO-" + Date.now().toString().slice(-6);
    const id = makeId();
    const lines = [{ productId: matchedProduct.id, name: matchedProduct.name, quantity: quantity, price: matchedProduct.salePrice, costPrice: matchedProduct.costPrice }];
    const warning = matchedProduct.salePrice > 0 ? "" : NO_PRICE;
    const order = { id, count: orderNo, date: today(), contactId: contactId, customerName: speaker ? `${speaker} (${name})` : name, ...(sender ? { sender } : {}), phoneNumber: phone || (group ? "" : contact?.phoneNumber) || "", lines, botClosed: JSON.stringify(lines),
      discount: 0, shippingFee: 0, payment: "cong-no", collected: 0, status: "pending", note: `${warning}Bot tạo từ chat (${chatId}). Khách: "${String(text).slice(0, 120)}"`, createdAt: Date.now() };
    await this.writeMany([{ db: "revidapi-erp", store: "orders", id, v: order }], "kenh-chat");
    this.log("order", `Đơn chờ duyệt ${orderNo}: ${name} — ${quantity} × ${matchedProduct.name}`);
  }

  // ---------- Đơn website (WooCommerce webhook) ----------
  /** Đơn Woo → đơn CHỜ DUYỆT (id cố định theo mã Woo nên Woo gửi lại/cập nhật không sinh đơn trùng). Chưa trừ kho. */
  async receiveWooOrder(o: Record<string, any>) {
    if (!o || !o.id || !Array.isArray(o.line_items)) return null;
    // Webhook và kéo bù chạy song song: đọc và ghi phải cùng một giao dịch.
    return this.db.transaction(() => this.applyWooOrder(o));
  }

  private async applyWooOrder(o: Record<string, any>) {
    const id = "woo-" + o.id, existing = await this.readOne("revidapi-erp", "orders", id);
    const cancelled = /cancelled|refunded|failed|trash/.test(o.status || "");
    const isPaid = !!o.date_paid || /processing|completed/.test(o.status || "") && o.payment_method !== "cod";
    // Woo gửi lại hoặc giao sai thứ tự: bản cũ hơn bản đang có thì bỏ.
    const wooModifiedAt = String(o.date_modified_gmt || "") || existing?.wooModifiedAt;
    if (existing?.wooModifiedAt && wooModifiedAt < existing.wooModifiedAt) return existing;
    const wooTt = `${o.status || ""}${isPaid ? " da-tra" : ""}`;
    if (existing && existing.status === "completed" && !cancelled) return existing;   // đã duyệt trong app thì giữ nguyên
    // Người ghi cuối không phải webhook = nhân viên đã sửa. Đơn do web huỷ thì vẫn sống lại được (khách trả tiền lại).
    const lastWriter = existing && (await this.db.get("SELECT source FROM erp WHERE db = 'revidapi-erp' AND store = 'orders' AND id = $1", [id]))?.source;
    if (existing && lastWriter !== "woocommerce") {
      // Web chưa đổi trạng thái thì không đụng đơn nhân viên đã sửa (kéo bù đọc lại đơn mỗi 15 phút).
      if (existing.wooTt === wooTt) return existing;
      if (existing.status === "cancelled") return existing;
      if (!cancelled) {
        if (!isPaid || existing.collected) return existing;
        const paid = { ...existing, collected: Number(o.total) || 0, wooModifiedAt, wooTt };
        // Nguồn khác "woocommerce" để lần sau vẫn nhận ra đơn này nhân viên đã sửa.
        await this.writeMany([{ db: "revidapi-erp", store: "orders", id, v: paid }], "woocommerce-thu-tien");
        return paid;
      }
    }
    const matchedProduct = await this.readAll("revidapi-erp", "products");
    const b = o.billing || {}, sh = o.shipping || {};
    const name = [b.first_name, b.last_name].filter(Boolean).join(" ").trim() || [sh.first_name, sh.last_name].filter(Boolean).join(" ").trim() || "Khách website";
    const lines = o.line_items.map((l: Record<string, any>) => {
      const m = matchedProduct.find((x) => l.sku && x.code === l.sku) || matchedProduct.find((x) => x.name?.toLowerCase() === String(l.name || "").toLowerCase());
      const quantity = Number(l.quantity) || 1;
      // subtotal = trước giảm giá. price/total đã trừ mã giảm giá, mà đơn còn trừ `giam` nữa.
      return { productId: m?.id || "", name: l.name || m?.name || "Sản phẩm", quantity: quantity, price: (Number(l.subtotal) || 0) / quantity, costPrice: m?.costPrice || 0 };
    });
    const address = [sh.address_1 || b.address_1, sh.city || b.city].filter(Boolean).join(", ");
    const order = { id, count: "WEB-" + (o.number || o.id), date: String(o.date_created || "").slice(0, 10) || today(), contactId: existing?.contactId || "", customerName: name, phoneNumber: b.phone || sh.phone || "",
      lines: lines, discount: Number(o.discount_total) || 0, shippingFee: Number(o.shipping_total) || 0,
      payment: o.payment_method === "cod" ? "cong-no" : "chuyen-khoan", collected: isPaid ? Number(o.total) || 0 : 0,
      status: cancelled ? "cancelled" : "pending", note: `Website #${o.number || o.id} (${o.payment_method_title || o.payment_method || ""}, ${o.status || ""})${address ? " — " + address : ""}${o.customer_note ? " — Khách ghi: " + o.customer_note : ""}`,
      createdAt: existing?.createdAt || Date.now(), wooModifiedAt, wooTt };
    if (existing && JSON.stringify(order) === JSON.stringify(existing)) return existing;   // gửi lại / kéo bù lại: không ghi nữa
    await this.writeMany([{ db: "revidapi-erp", store: "orders", id, v: order }], "woocommerce");
    this.log("order", `Đơn website ${order.count}: ${name} — ${lines.length} món${cancelled ? " (huỷ)" : ""}`);
    return order;
  }
}
