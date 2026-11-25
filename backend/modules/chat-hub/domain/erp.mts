import { http } from "../lib/http.mjs";
// Dữ liệu công ty dùng chung (Kho, Đơn hàng, CRM, Nhân sự, Vận hành) — cùng file SQLite với hộp thư.
//
// Bảng quản lý (dashboard) vẫn giữ IndexedDB làm bản trên máy, rồi đồng bộ hai chiều qua
// /api/erp/*: mỗi bản ghi một dòng `erp`, `seq` tăng dần để máy nào cũng chỉ kéo phần đổi.
// Nhờ đó bot đọc được giá/tồn thật, Tài liệu nội bộ, và tin khách tự đổ về Hộp chat + CRM.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { tokenize } from "./knowledge-base.mjs";
import { stripDiacritics } from "../lib/text.mjs";
import { FOLDER as POST_FOLDER } from "./sheet-sync.mjs";

const VALID_DBS = new Set(["revidapi-erp", "revidapi-crm", "revidapi-nhansu", "revidapi-vanhanh"]);
const CHANNEL_LABELS = { zalo: "zalo", zalo2: "zalo", zalo3: "zalo", "zalo-oa": "zalo", fb: "facebook", telegram: "telegram", web: "web" };
const makeId = () => Date.now().toString(36) + crypto.randomBytes(4).toString("hex");
const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const formatMoney = (n) => Number(n || 0).toLocaleString("vi-VN") + "đ";

export class Erp {
  constructor(db, { knowledgeBase, log } = {}) {
    this.db = db; this.knowledgeBase = knowledgeBase; this.log = log || (() => {});
  }

  async currentSeq() { return (await this.db.get("SELECT n FROM erp_dem WHERE k = 'seq'"))?.n || 0; }

  async readAll(db, store) {
    return (await this.db.all("SELECT v FROM erp WHERE db = $1 AND kho = $2 AND v IS NOT NULL", [db, store])).map((r) => JSON.parse(r.v));
  }
  /** Bản ghi từng có rồi bị xoá (còn dấu xoá v = NULL để máy khác kéo về). */
  async isDeleted(db, store, id) {
    return !!await this.db.get("SELECT 1 AS x FROM erp WHERE db = $1 AND kho = $2 AND id = $3 AND v IS NULL", [db, store, id]);
  }
  async readOne(db, store, id) {
    const r = await this.db.get("SELECT v FROM erp WHERE db = $1 AND kho = $2 AND id = $3", [db, store, id]);
    return r?.v ? JSON.parse(r.v) : null;
  }

  /** Ghi nhiều thay đổi trong MỘT transaction. changes: [{db, kho, id, v}] — v = null là xoá. */
  async writeMany(changes, source = "bang") {
    if (!changes.length) return await this.currentSeq();
    return this.db.transaction(async () => {
      // Readers use seq as a cursor. Reserve a contiguous range under a row lock
      // so concurrent batches commit in cursor order, including tombstones.
      const { n } = await this.db.get(`INSERT INTO erp_dem(k,n) VALUES('seq',$1)
        ON CONFLICT(k) DO UPDATE SET n=erp_dem.n+excluded.n RETURNING n`, [changes.length]);
      let seq = n - changes.length;
      const records = new Map();
      for (const d of changes) {
        if (!VALID_DBS.has(d.db) || !/^[A-Za-z]{2,20}$/.test(d.kho) || !d.id) throw new Error("bản ghi sai: " + d.db + "/" + d.kho);
        const id = String(d.id);
        records.set(JSON.stringify([d.db,d.kho,id]), { db: d.db, kho: d.kho, id, v: d.v == null ? null : JSON.stringify(d.v), seq: ++seq });
      }
      await this.db.exec(`INSERT INTO erp(db,kho,id,v,seq,nguon)
        SELECT value->>'db', value->>'kho', value->>'id', value->>'v', value->>'seq', $2 FROM json_each($1) WHERE true
        ON CONFLICT(db,kho,id) DO UPDATE SET v=excluded.v, seq=excluded.seq, nguon=excluded.nguon`,
        [JSON.stringify([...records.values()]),source]);
      for (const d of changes) if (d.db === "revidapi-vanhanh" && d.kho === "taiLieu") await this.syncDocument(d);
      return n;
    });
  }

  async syncDocument(d) {
    if (!this.knowledgeBase) return;
    const name = (x) => "noi-bo-" + String(x.id).slice(0, 40) + ".md";
    // Lịch đăng bài là JSON nội bộ (kết quả đăng, bản riêng từng kênh): không cho bot đọc; ghi lại thì gỡ bản cũ đã lỡ nạp.
    if (d.v?.thuMuc === POST_FOLDER) await this.knowledgeBase.remove(name(d.v));
    else if (d.v) await this.knowledgeBase.save(name(d.v), `# ${d.v.ten}\n(${d.v.thuMuc})\n\n${d.v.noiDung || ""}`);
    else await this.knowledgeBase.remove(name({ id: d.id }));
  }

  /** Các thay đổi sau `since` (để bảng quản lý kéo về). Trả tối đa 5.000 dòng mỗi lần. */
  async changesSince(since, limit = 5000) {
    const watermark = await this.currentSeq();
    const rows = await this.db.all("SELECT db, kho, id, v, seq, nguon FROM erp WHERE seq > $1 AND seq <= $3 ORDER BY seq LIMIT $2", [Number(since) || 0, limit, watermark]);
    return { seq: rows.length ? rows.at(-1).seq : watermark, het: rows.length < limit,
      doi: rows.map((h) => ({ db: h.db, kho: h.kho, id: h.id, v: h.v ? JSON.parse(h.v) : null, nguon: h.nguon })) };
  }

  async countRecords() {
    return Object.fromEntries((await this.db.all("SELECT db || '/' || kho AS k, count(*) AS n FROM erp WHERE v IS NOT NULL GROUP BY db, kho")).map((r) => [r.k, r.n]));
  }

  // ---------- Bot đọc hàng thật ----------
  async listProducts() {
    return (await this.readAll("revidapi-erp", "sanPham")).map((s) => ({ ...s, _tu: new Set(tokenize(`${s.ten} ${s.ma} ${s.nhom}`)) }));
  }

  /** Dòng giá/tồn của các mã khớp câu khách hỏi — đưa vào ngữ cảnh như một đoạn tài liệu. */
  async findProducts(query, max = 6) {
    const queryTokens = tokenize(query);
    if (!queryTokens.length) return null;
    const scored = (await this.listProducts()).map((s) => ({ s, d: queryTokens.filter((t) => s._tu.has(t)).length + (queryTokens.includes(stripDiacritics(String(s.ma).toLowerCase())) ? 3 : 0) }))
      .filter((x) => x.d >= Math.min(2, queryTokens.length) || x.d >= 3).sort((a, b) => b.d - a.d).slice(0, max);
    if (!scored.length) return null;
    const lines = scored.map(({ s }) => `- ${s.ten} (mã ${s.ma}): giá ${formatMoney(s.giaBan)}/${s.dvt || "cái"}, ${s.ton > 0 ? `còn ${s.ton}` : "HẾT HÀNG"}`);
    return { source: "Kho hàng", text: `Giá bán và tồn kho hiện tại (cập nhật ${new Date().toLocaleString("vi-VN")}):\n` + lines.join("\n"), _sp: scored.map((x) => x.s) };
  }

  async catalogVersion() { return (await this.db.get("SELECT max(seq) AS m FROM erp WHERE kho = 'sanPham'"))?.m || 0; }

  // ---------- Tin khách → Hộp chat + CRM ----------
  /** Gọi sau mỗi tin hộp thư ghi (khách, bot, nhân viên). */
  async recordChatMessage(channel, contactCode, { role, text, name }) {
    if (channel === "thu" || !["khach", "bot", "nhan_vien"].includes(role)) return;
    try {
      const key = `${channel}:${contactCode}`, id = "kc-" + key.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80);
      const existing = await this.readOne("revidapi-vanhanh", "hoiThoai", id);
      // Kênh web không có tên tài khoản: lấy từ câu "mình là Anh Tuấn", "tên em là Lan".
      const statedName = role === "khach" && /(?:[Mm]ình|[Ee]m|[Tt]ôi|[Tt]ui|[Tt]ên)\s+(?:tên\s+)?là\s+((?:[Aa]nh|[Cc]hị|[Ee]m|[Cc]ô|[Cc]hú|[Bb]ác)?\s*\p{Lu}\p{Ll}*(?:\s+\p{Lu}\p{Ll}*){0,3})/u.exec(text)?.[1].trim();
      const isPlaceholder = (x) => !x || /^Khách /.test(x);
      const customerName = (!isPlaceholder(name) && name) || (!isPlaceholder(existing?.ten) && existing.ten) || statedName || name || existing?.ten || "Khách " + String(contactCode).slice(-4);
      const changes = [];
      let contactId = existing?.lienHeId || "";
      const phone = role === "khach" && /(?<![\d\w])(?:\+?84|0)[35789](?:[\s.-]?\d){8}(?![\d\w])/.exec(text)?.[0].replace(/[\s.-]/g, "");
      if (!contactId && role === "khach") {
        const list = await this.readAll("revidapi-crm", "lienHe");
        const contact = (phone && list.find((l) => l.sdt === phone)) || list.find((l) => stripDiacritics(l.ten).toLowerCase() === stripDiacritics(customerName).toLowerCase());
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
      const message = [...(existing?.tin || []), { tu: role === "khach" ? "khach" : "shop", chu: String(text), luc: Date.now() }].slice(-200);
      const status = role === "khach" ? (existing?.tt === "dang" ? "dang" : "moi") : "dang";
      changes.push({ db: "revidapi-vanhanh", kho: "hoiThoai", id, v: { id, kenh: CHANNEL_LABELS[channel] || "web", ten: customerName, lienHeId: contactId, nguoiId: existing?.nguoiId || "", tt: status, tin: message, sua: Date.now() } });
      await this.writeMany(changes, "kenh-chat");
      if (role === "khach") await this.createPendingOrder(key, id, contactId, customerName, text, phone);
    } catch (e) { this.log("loi", "Ghi tin vào Hộp chat: " + e.message); throw e; }
  }

  /** Khách chốt (có SĐT/“chốt/đặt/lấy” + tên hàng) → đơn CHỜ DUYỆT. Không trừ kho, không ghi thu. */
  async createPendingOrder(key, chatId, contactId, name, text, phone) {
    if (!/(?<!\p{L})(chốt|chot|đặt|dat hang|lấy|lay|ship cho|gửi cho|mua)(?!\p{L})/iu.test(text)) return;
    const recentText = (await this.db.all("SELECT text FROM messages WHERE conversation_key = $1 AND role = 'khach' ORDER BY id DESC LIMIT 6", [key])).map((x) => x.text).join(" ");
    const found = await this.findProducts(recentText + " " + text, 3);
    if (!found) return;
    const quantity = Number((/(\d{1,3})\s*(?:cái|chiếc|bộ|cai|chiec|bo|sp)/i.exec(text) || /(?:chốt|chot|lấy|lay|đặt|dat|mua|sl|x)\s*(\d{1,3})(?!\d)/i.exec(text))?.[1] || 1);
    const sp = found._sp[0];
    const existingOrder = (await this.readAll("revidapi-erp", "donHang")).find((d) => d.trangThai === "cho" && d.ghiChu?.includes(chatId));
    if (existingOrder) return;
    const contact = await this.readOne("revidapi-crm", "lienHe", contactId);
    const orderNo = "CHO-" + Date.now().toString().slice(-6);
    const id = makeId();
    const order = { id, so: orderNo, ngay: today(), lienHeId: contactId, tenKhach: name, sdt: phone || contact?.sdt || "", dong: [{ spId: sp.id, ten: sp.ten, sl: quantity, gia: sp.giaBan, giaVon: sp.giaVon }],
      giam: 0, phiShip: 0, thanhToan: "cong-no", daThu: 0, trangThai: "cho", ghiChu: `Bot tạo từ chat (${chatId}). Khách: "${String(text).slice(0, 120)}"`, tao: Date.now() };
    await this.writeMany([{ db: "revidapi-erp", kho: "donHang", id, v: order }], "kenh-chat");
    this.log("don", `Đơn chờ duyệt ${orderNo}: ${name} — ${quantity} × ${sp.ten}`);
  }

  // ---------- Đơn website (WooCommerce webhook) ----------
  /** Đơn Woo → đơn CHỜ DUYỆT (id cố định theo mã Woo nên Woo gửi lại/cập nhật không sinh đơn trùng). Chưa trừ kho. */
  async receiveWooOrder(o) {
    if (!o || !o.id || !Array.isArray(o.line_items)) return null;
    const id = "woo-" + o.id, existing = await this.readOne("revidapi-erp", "donHang", id);
    const cancelled = /cancelled|refunded|failed|trash/.test(o.status || "");
    if (existing && existing.trangThai === "xong" && !cancelled) return existing;   // đã duyệt trong app thì giữ nguyên
    const sp = await this.readAll("revidapi-erp", "sanPham");
    const b = o.billing || {}, sh = o.shipping || {};
    const name = [b.first_name, b.last_name].filter(Boolean).join(" ").trim() || [sh.first_name, sh.last_name].filter(Boolean).join(" ").trim() || "Khách website";
    const lines = o.line_items.map((l) => {
      const m = sp.find((x) => l.sku && x.ma === l.sku) || sp.find((x) => x.ten?.toLowerCase() === String(l.name || "").toLowerCase());
      const quantity = Number(l.quantity) || 1;
      return { spId: m?.id || "", ten: l.name || m?.ten || "Sản phẩm", sl: quantity, gia: Number(l.price) || Math.round((Number(l.total) || 0) / quantity), giaVon: m?.giaVon || 0 };
    });
    const isPaid = !!o.date_paid || /processing|completed/.test(o.status || "") && o.payment_method !== "cod";
    const address = [sh.address_1 || b.address_1, sh.city || b.city].filter(Boolean).join(", ");
    const order = { id, so: "WEB-" + (o.number || o.id), ngay: String(o.date_created || "").slice(0, 10) || today(), lienHeId: existing?.lienHeId || "", tenKhach: name, sdt: b.phone || sh.phone || "",
      dong: lines, giam: Number(o.discount_total) || 0, phiShip: Number(o.shipping_total) || 0,
      thanhToan: o.payment_method === "cod" ? "cong-no" : "chuyen-khoan", daThu: isPaid ? Number(o.total) || 0 : 0,
      trangThai: cancelled ? "huy" : "cho", ghiChu: `Website #${o.number || o.id} (${o.payment_method_title || o.payment_method || ""}, ${o.status || ""})${address ? " — " + address : ""}${o.customer_note ? " — Khách ghi: " + o.customer_note : ""}`,
      tao: existing?.tao || Date.now() };
    await this.writeMany([{ db: "revidapi-erp", kho: "donHang", id, v: order }], "woocommerce");
    this.log("don", `Đơn website ${order.so}: ${name} — ${lines.length} món${cancelled ? " (huỷ)" : ""}`);
    return order;
  }

  // ---------- Google Sheet (link công khai) ----------
  /** Kéo CSV từ Google Sheet đã chia sẻ "Bất kỳ ai có đường liên kết" → bảng sản phẩm hoặc khách hàng. */
  async importSheet(link, kind) {
    const m = /\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/.exec(link || "");
    const gid = /[#&?]gid=(\d+)/.exec(link || "")?.[1] || "0";
    const csvUrl = m ? `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv&gid=${gid}` : String(link);
    if (!/^https:\/\//.test(csvUrl)) throw new Error("Cần link Google Sheet.");   // không nhận file: — body từ web không được đọc tệp trên máy
    const text = await http.get(csvUrl, { timeout: 20000, responseType: "text" }).then((r) => {
        if (r.status >= 400) throw new Error(`Google trả HTTP ${r.status} — sheet đã chia sẻ “Bất kỳ ai có đường liên kết” chưa?`);
        const t: string = r.data; if (/^\s*</.test(t)) throw new Error("Sheet chưa mở công khai (Google trả trang đăng nhập)."); return t;
      });
    return await this.importCsv(text, kind, (m ? m[1] : csvUrl) + "#" + gid);
  }

  /** `the`: khoá của Sheet nguồn. Có thì dòng nào trước đây từ Sheet đó mà nay không còn trên Sheet sẽ bị xoá theo. */
  async importCsv(text, kind, sourceKey = "") {
    // Bảng thật hay bỏ trống dòng/cột đầu, tiêu đề không ở dòng 1, ô nhóm gộp: tự dò dòng tiêu đề và điền xuống.
    const rawRows = readCsv(text).filter((r) => r.some((x) => x.trim()));
    if (rawRows.length < 2) throw new Error("Sheet trống.");
    const normalizeHeader = (h) => stripDiacritics(String(h).toLowerCase()).replace(/[^a-z0-9]/g, "");
    const KNOWN_HEADERS = ["ma", "masp", "sku", "mahang", "ten", "tensp", "tensanpham", "tenhang", "giaban", "gia", "price", "ban", "giavon", "von", "cost", "nhap", "gianhap",
      "ton", "tonkho", "soluong", "sl", "dvt", "donvi", "nhom", "danhmuc", "loai", "hoten", "tenkhach", "khachhang", "sdt", "dienthoai", "sodienthoai", "phone", "email", "congty"];
    let headerIndex = 0, bestScore = -1;
    rawRows.slice(0, 10).forEach((r, i) => { const matched = r.filter((h) => KNOWN_HEADERS.includes(normalizeHeader(h))).length; if (matched > bestScore) { bestScore = matched; headerIndex = i; } });
    const head = rawRows[headerIndex].map(normalizeHeader);
    const rows = [rawRows[headerIndex], ...rawRows.slice(headerIndex + 1)];
    const column = (...name) => head.findIndex((h) => name.includes(h));
    const isNumber = (x) => /^[\d.,\s-]+$/.test(String(x).trim());
    // cột chữ (đa số ô không phải số) — dùng khi bảng không có cột "Tên"
    const textColumn = head.map((_, j) => j).filter((j) => { const o = rows.slice(1).map((r) => (r[j] || "").trim()).filter(Boolean); return o.length && o.filter((x) => !isNumber(x)).length > o.length / 2; });
    const previous = {};
    for (const r of rows.slice(1)) for (const j of textColumn.slice(0, 1)) { if ((r[j] || "").trim()) previous[j] = r[j]; else if (r.some((x, k) => k > j && x.trim())) r[j] = previous[j] || ""; }
    const now = Date.now(), changes = [];
    if (kind === "sanPham") {
      const list = await this.readAll("revidapi-erp", "sanPham");
      const c = { ma: column("ma", "masp", "sku", "mahang"), ten: column("ten", "tensp", "tensanpham", "tenhang"), gia: column("giaban", "gia", "price", "ban", "giabanle"), von: column("giavon", "von", "cost", "nhap", "gianhap"),
        ton: column("ton", "tonkho", "soluong", "sl"), dvt: column("dvt", "donvi", "donvitinh"), nhom: column("nhom", "danhmuc", "loai") };
      // không có cột Tên: ghép các cột chữ nằm trước cột giá (VD "Kling" + "Standard 826 cre"); cột chữ đầu tiên làm nhóm
      const priceBoundary = Math.min(...[c.gia, c.von].filter((x) => x >= 0), head.length);
      const joinColumns = c.ten < 0 ? textColumn.filter((j) => j < priceBoundary && j !== c.ma) : [];
      if (c.ten < 0 && c.ma < 0 && !joinColumns.length) throw new Error("Không tìm thấy cột tên hàng. Dòng tiêu đề cần có “Tên” hoặc “Mã”.");
      if (c.nhom < 0 && joinColumns.length > 1) c.nhom = joinColumns[0];
      for (const r of rows.slice(1)) {
        const code = (r[c.ma] || "").trim(), name = (c.ten >= 0 ? r[c.ten] || "" : joinColumns.map((j) => (r[j] || "").trim()).filter(Boolean).reduce((a, x) => a && stripDiacritics(x.toLowerCase()).replace(/\W/g, "").startsWith(stripDiacritics(a.toLowerCase()).replace(/\W/g, "")) ? x : (a ? a + " " : "") + x, "")).trim();
        if (c.ten < 0 && joinColumns.length > 1 && !(r[joinColumns[joinColumns.length - 1]] || "").trim()) continue;   // dòng chỉ có tên nhóm / dòng tổng
        if (c.ten < 0 && ![c.gia, c.von].some((i) => i >= 0 && (r[i] || "").trim())) continue;
        if (changes.some((d) => d.v.ten === name)) continue;
        if (!code && !name) continue;
        const existing = list.find((s) => (code && s.ma === code) || (!code && s.ten === name));
        const toInt = (i, fallback) => (i >= 0 && r[i]?.trim() ? Math.round(Number(r[i].replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".").replace(/[^\d.-]/g, ""))) || 0 : fallback);
        const v = { id: existing?.id || makeId(), ma: code || existing?.ma || "SP" + (list.length + changes.length + 1), ten: name || existing?.ten, dvt: (c.dvt >= 0 && r[c.dvt]) || existing?.dvt || "cái",
          nhom: (c.nhom >= 0 && r[c.nhom]) || existing?.nhom || "Chung", giaVon: toInt(c.von, existing?.giaVon || 0), giaBan: toInt(c.gia, existing?.giaBan || 0), ton: toInt(c.ton, existing?.ton || 0), tonMin: existing?.tonMin ?? 5, tao: existing?.tao || now, sua: now, ...(sourceKey ? { nguonSheet: sourceKey } : existing?.nguonSheet ? { nguonSheet: existing.nguonSheet } : {}) };
        changes.push({ db: "revidapi-erp", kho: "sanPham", id: v.id, v });
        if (!existing) list.push(v);   // dòng sau cùng mã trong lần nhập này cập nhật bản vừa tạo, không đẻ mã trùng
      }
    } else if (kind === "lienHe") {
      const list = await this.readAll("revidapi-crm", "lienHe");
      const c = { ten: column("ten", "hoten", "tenkhach", "khachhang"), sdt: column("sdt", "dienthoai", "sodienthoai", "phone"), email: column("email", "mail"), ct: column("congty", "company", "donvi") };
      if (c.ten < 0) throw new Error("Sheet cần cột “Tên”.");
      for (const r of rows.slice(1)) {
        const name = (r[c.ten] || "").trim(); if (!name) continue;
        const phone = (r[c.sdt] || "").replace(/\D/g, "");
        const existing = list.find((l) => (phone && l.sdt === phone) || l.ten === name);
        const v = { id: existing?.id || makeId(), ten: name, sdt: phone || existing?.sdt || "", email: (r[c.email] || existing?.email || "").trim(), congTy: (r[c.ct] || existing?.congTy || "").trim(),
          nhan: existing?.nhan || ["Từ Google Sheet"], ghiChu: existing?.ghiChu || "", tao: existing?.tao || now, sua: now, ...(sourceKey ? { nguonSheet: sourceKey } : existing?.nguonSheet ? { nguonSheet: existing.nguonSheet } : {}) };
        changes.push({ db: "revidapi-crm", kho: "lienHe", id: v.id, v });
        if (!existing) list.push(v);
      }
    } else throw new Error("Loại phải là sanPham hoặc lienHe.");
    let removed = 0;
    if (sourceKey && changes.length) {
      const [db, store] = kind === "sanPham" ? ["revidapi-erp", "sanPham"] : ["revidapi-crm", "lienHe"];
      const kept = new Set(changes.map((d) => d.id));
      for (const x of await this.readAll(db, store)) if (x?.nguonSheet === sourceKey && !kept.has(x.id)) { changes.push({ db, kho: store, id: x.id, v: null }); removed++; }
    }
    if (removed) this.log("sheet", `Google Sheet: xoá ${removed} dòng không còn trên Sheet`);
    for (let i = 0; i < changes.length; i += 2000) await this.writeMany(changes.slice(i, i + 2000), "google-sheet");
    return changes.length - removed;
  }

  /** CSV của một bảng để dán vào Google Sheet / Excel. */
  async exportCsv(db, store) {
    const list = await this.readAll(db, store);
    if (!list.length) return "";
    const columns = [...new Set(list.flatMap((x) => Object.keys(x)))].filter((k) => k !== "tin");
    const csvCell = (v) => { const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return "\uFEFF" + [columns.join(","), ...list.map((x) => columns.map((k) => csvCell(x[k])).join(","))].join("\n");
  }

  // ---------- Google Drive (thư mục đồng bộ trên máy) ----------
  /** Đọc mọi .txt/.md/.csv trong thư mục Drive → Tài liệu nội bộ (bot + bảng quản lý cùng thấy). */
  async scanFolder(folder) {
    if (!folder || !fs.existsSync(folder)) throw new Error("Không thấy thư mục: " + folder);
    const list = await this.readAll("revidapi-vanhanh", "taiLieu");
    const changes = [];
    const walk = (d, depth = 0) => {
      for (const name of fs.readdirSync(d)) {
        if (name.startsWith(".")) continue;
        const p = path.join(d, name), st = fs.statSync(p);
        if (st.isDirectory()) { if (depth < 3) walk(p, depth + 1); continue; }
        if (!/\.(txt|md|csv)$/i.test(name) || st.size > 2e6) continue;
        const id = "drive-" + crypto.createHash("sha1").update(path.relative(folder, p)).digest("hex").slice(0, 16);
        const existing = list.find((x) => x.id === id);
        if (existing && existing.sua >= st.mtimeMs) continue;
        changes.push({ db: "revidapi-vanhanh", kho: "taiLieu", id, v: { id, thuMuc: "Drive/" + (path.relative(folder, d) || "Gốc"), ten: name.replace(/\.(txt|md|csv)$/i, ""), noiDung: fs.readFileSync(p, "utf8"), sua: Math.round(st.mtimeMs) } });
      }
    };
    walk(folder);
    if (changes.length) await this.writeMany(changes, "google-drive");
    return changes.length;
  }
}

/** Thư mục Google Drive cho máy tính (Drive for desktop) trên macOS/Windows. */
export function findDriveFolder() {
  const cloudStorageDir = path.join(process.env.HOME || process.env.USERPROFILE || "", "Library", "CloudStorage");
  try { for (const entry of fs.readdirSync(cloudStorageDir)) if (entry.startsWith("GoogleDrive-")) return path.join(cloudStorageDir, entry, "My Drive"); } catch { /* không có */ }
  for (const candidate of ["G:\\My Drive", "G:\\Drive của tôi"]) if (fs.existsSync(candidate)) return candidate;
  return "";
}

function readCsv(s) {
  const rows = []; let row = [], cell = "", inQuotes = false;
  s = s.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuotes) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else inQuotes = false; } else cell += c; }
    else if (c === '"') inQuotes = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((x) => x !== "")) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some((x) => x !== "")) rows.push(row);
  return rows;
}
