// Dữ liệu công ty dùng chung (Kho, Đơn hàng, CRM, Nhân sự, Vận hành) — cùng schema PostgreSQL với hộp thư.
//
// Bảng quản lý (dashboard) vẫn giữ IndexedDB làm bản trên máy, rồi đồng bộ hai chiều qua
// /api/erp/*: mỗi bản ghi một dòng `erp`, `seq` tăng dần để máy nào cũng chỉ kéo phần đổi.
// Nhờ đó bot đọc được giá/tồn thật, Tài liệu nội bộ, và tin khách tự đổ về Hộp chat + CRM.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { tokenize } from "./knowledge-base.mjs";
import { stripDiacritics } from "../lib/text.mjs";

const VALID_DBS = new Set(["revidapi-erp", "revidapi-crm", "revidapi-nhansu", "revidapi-vanhanh"]);
const CHANNEL_LABELS = { zalo: "zalo", zalo2: "zalo", zalo3: "zalo", "zalo-oa": "zalo", fb: "facebook", telegram: "telegram", web: "web" };
const makeId = () => Date.now().toString(36) + crypto.randomBytes(4).toString("hex");
const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const tien = (n) => Number(n || 0).toLocaleString("vi-VN") + "đ";

export class Erp {
  constructor(db, { knowledgeBase, log } = {}) {
    this.db = db; this.knowledgeBase = knowledgeBase; this.log = log || (() => {});
  }

  async currentSeq() { return (await this.db.get("SELECT n FROM erp_dem WHERE k = 'seq'"))?.n || 0; }

  async readAll(db, store) {
    return (await this.db.all("SELECT v FROM erp WHERE db = $1 AND kho = $2 AND v IS NOT NULL", [db, store])).map((r) => JSON.parse(r.v));
  }
  async readOne(db, store, id) {
    const r = await this.db.get("SELECT v FROM erp WHERE db = $1 AND kho = $2 AND id = $3", [db, store, id]);
    return r?.v ? JSON.parse(r.v) : null;
  }

  /** Ghi nhiều thay đổi trong MỘT transaction. doi: [{db, kho, id, v}] — v = null là xoá. */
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
        SELECT db,kho,id,v,seq,$2 FROM json_to_recordset($1) AS r(db text,kho text,id text,v text,seq bigint)
        ON CONFLICT(db,kho,id) DO UPDATE SET v=excluded.v, seq=excluded.seq, nguon=excluded.nguon`,
        [JSON.stringify([...records.values()]),source]);
      for (const d of changes) if (d.db === "revidapi-vanhanh" && d.kho === "taiLieu") await this.syncDocument(d);
      return n;
    });
  }

  async syncDocument(d) {
    if (!this.knowledgeBase) return;
    const name = (x) => "noi-bo-" + String(x.id).slice(0, 40) + ".md";
    if (d.v) await this.knowledgeBase.save(name(d.v), `# ${d.v.ten}\n(${d.v.thuMuc})\n\n${d.v.noiDung || ""}`);
    else await this.knowledgeBase.remove(name({ id: d.id }));
  }

  /** Các thay đổi sau `tu` (để bảng quản lý kéo về). Trả tối đa 5.000 dòng mỗi lần. */
  async changesSince(tu, limit = 5000) {
    const watermark = await this.currentSeq();
    const hang = await this.db.all("SELECT db, kho, id, v, seq, nguon FROM erp WHERE seq > $1 AND seq <= $3 ORDER BY seq LIMIT $2", [Number(tu) || 0, limit, watermark]);
    return { seq: hang.length ? hang.at(-1).seq : watermark, het: hang.length < limit,
      doi: hang.map((h) => ({ db: h.db, kho: h.kho, id: h.id, v: h.v ? JSON.parse(h.v) : null, nguon: h.nguon })) };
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
    const tu = tokenize(query);
    if (!tu.length) return null;
    const diem = (await this.listProducts()).map((s) => ({ s, d: tu.filter((t) => s._tu.has(t)).length + (tu.includes(stripDiacritics(String(s.ma).toLowerCase())) ? 3 : 0) }))
      .filter((x) => x.d >= Math.min(2, tu.length) || x.d >= 3).sort((a, b) => b.d - a.d).slice(0, max);
    if (!diem.length) return null;
    const dong = diem.map(({ s }) => `- ${s.ten} (mã ${s.ma}): giá ${tien(s.giaBan)}/${s.dvt || "cái"}, ${s.ton > 0 ? `còn ${s.ton}` : "HẾT HÀNG"}`);
    return { nguon: "Kho hàng", chu: `Giá bán và tồn kho hiện tại (cập nhật ${new Date().toLocaleString("vi-VN")}):\n` + dong.join("\n"), _sp: diem.map((x) => x.s) };
  }

  async catalogVersion() { return (await this.db.get("SELECT max(seq) AS m FROM erp WHERE kho = 'sanPham'"))?.m || 0; }

  // ---------- Tin khách → Hộp chat + CRM ----------
  /** Gọi sau mỗi tin hộp thư ghi (khách, bot, nhân viên). */
  async recordChatMessage(channel, code, { vai, chu: text, ten: name }) {
    if (channel === "thu" || !["khach", "bot", "nhan_vien"].includes(vai)) return;
    try {
      const key = `${channel}:${code}`, id = "kc-" + key.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80);
      const cu = await this.readOne("revidapi-vanhanh", "hoiThoai", id);
      // Kênh web không có tên tài khoản: lấy từ câu "mình là Anh Tuấn", "tên em là Lan".
      const tenCau = vai === "khach" && /(?:[Mm]ình|[Ee]m|[Tt]ôi|[Tt]ui|[Tt]ên)\s+(?:tên\s+)?là\s+((?:[Aa]nh|[Cc]hị|[Ee]m|[Cc]ô|[Cc]hú|[Bb]ác)?\s*\p{Lu}\p{Ll}*(?:\s+\p{Lu}\p{Ll}*){0,3})/u.exec(text)?.[1].trim();
      const tam = (x) => !x || /^Khách /.test(x);
      const customerName = (!tam(name) && name) || (!tam(cu?.ten) && cu.ten) || tenCau || name || cu?.ten || "Khách " + String(code).slice(-4);
      const changes = [];
      let lienHeId = cu?.lienHeId || "";
      const phone = vai === "khach" && /(?<![\d\w])(?:\+?84|0)[35789](?:[\s.-]?\d){8}(?![\d\w])/.exec(text)?.[0].replace(/[\s.-]/g, "");
      if (!lienHeId && vai === "khach") {
        const list = await this.readAll("revidapi-crm", "lienHe");
        const lh = (phone && list.find((l) => l.sdt === phone)) || list.find((l) => stripDiacritics(l.ten).toLowerCase() === stripDiacritics(customerName).toLowerCase());
        if (lh) lienHeId = lh.id;
        else {
          const t = Date.now(); lienHeId = makeId();
          changes.push({ db: "revidapi-crm", kho: "lienHe", id: lienHeId, v: { id: lienHeId, ten: customerName, email: "", sdt: phone || "", congTy: "", nhan: [CHANNEL_LABELS[channel] || channel, "Khách mới từ chat"], ghiChu: "Tự tạo từ Kênh Chat", tao: t, sua: t } });
        }
      } else if (phone && lienHeId) {
        const lh = await this.readOne("revidapi-crm", "lienHe", lienHeId);
        if (lh && !lh.sdt) changes.push({ db: "revidapi-crm", kho: "lienHe", id: lh.id, v: { ...lh, sdt: phone, sua: Date.now() } });
      }
      if (tenCau && lienHeId && tam(cu?.ten)) {
        const lh = await this.readOne("revidapi-crm", "lienHe", lienHeId);
        if (lh && tam(lh.ten)) changes.push({ db: "revidapi-crm", kho: "lienHe", id: lh.id, v: { ...lh, ten: customerName, sua: Date.now() } });
      }
      const message = [...(cu?.tin || []), { tu: vai === "khach" ? "khach" : "shop", chu: String(text), luc: Date.now() }].slice(-200);
      const tt = vai === "khach" ? (cu?.tt === "dang" ? "dang" : "moi") : "dang";
      changes.push({ db: "revidapi-vanhanh", kho: "hoiThoai", id, v: { id, kenh: CHANNEL_LABELS[channel] || "web", ten: customerName, lienHeId, nguoiId: cu?.nguoiId || "", tt, tin: message, sua: Date.now() } });
      await this.writeMany(changes, "kenh-chat");
      if (vai === "khach") await this.createPendingOrder(key, id, lienHeId, customerName, text, phone);
    } catch (e) { this.log("loi", "Ghi tin vào Hộp chat: " + e.message); throw e; }
  }

  /** Khách chốt (có SĐT/“chốt/đặt/lấy” + tên hàng) → đơn CHỜ DUYỆT. Không trừ kho, không ghi thu. */
  async createPendingOrder(key, htId, lienHeId, name, text, phone) {
    if (!/(?<!\p{L})(chốt|chot|đặt|dat hang|lấy|lay|ship cho|gửi cho|mua)(?!\p{L})/iu.test(text)) return;
    const memo = (await this.db.all("SELECT chu FROM tin WHERE khoa = $1 AND vai = 'khach' ORDER BY id DESC LIMIT 6", [key])).map((x) => x.chu).join(" ");
    const query = await this.findProducts(memo + " " + text, 3);
    if (!query) return;
    const sl = Number((/(\d{1,3})\s*(?:cái|chiếc|bộ|cai|chiec|bo|sp)/i.exec(text) || /(?:chốt|chot|lấy|lay|đặt|dat|mua|sl|x)\s*(\d{1,3})(?!\d)/i.exec(text))?.[1] || 1);
    const sp = query._sp[0];
    const da = (await this.readAll("revidapi-erp", "donHang")).find((d) => d.trangThai === "cho" && d.ghiChu?.includes(htId));
    if (da) return;
    const lh = await this.readOne("revidapi-crm", "lienHe", lienHeId);
    const count = "CHO-" + Date.now().toString().slice(-6);
    const id = makeId();
    const don = { id, so: count, ngay: today(), lienHeId, tenKhach: name, sdt: phone || lh?.sdt || "", dong: [{ spId: sp.id, ten: sp.ten, sl, gia: sp.giaBan, giaVon: sp.giaVon }],
      giam: 0, phiShip: 0, thanhToan: "cong-no", daThu: 0, trangThai: "cho", ghiChu: `Bot tạo từ chat (${htId}). Khách: "${String(text).slice(0, 120)}"`, tao: Date.now() };
    await this.writeMany([{ db: "revidapi-erp", kho: "donHang", id, v: don }], "kenh-chat");
    this.log("don", `Đơn chờ duyệt ${count}: ${name} — ${sl} × ${sp.ten}`);
  }

  // ---------- Đơn website (WooCommerce webhook) ----------
  /** Đơn Woo → đơn CHỜ DUYỆT (id cố định theo mã Woo nên Woo gửi lại/cập nhật không sinh đơn trùng). Chưa trừ kho. */
  async receiveWooOrder(o) {
    if (!o || !o.id || !Array.isArray(o.line_items)) return null;
    const id = "woo-" + o.id, cu = await this.readOne("revidapi-erp", "donHang", id);
    const huy = /cancelled|refunded|failed|trash/.test(o.status || "");
    if (cu && cu.trangThai === "xong" && !huy) return cu;   // đã duyệt trong app thì giữ nguyên
    const sp = await this.readAll("revidapi-erp", "sanPham");
    const b = o.billing || {}, sh = o.shipping || {};
    const name = [b.first_name, b.last_name].filter(Boolean).join(" ").trim() || [sh.first_name, sh.last_name].filter(Boolean).join(" ").trim() || "Khách website";
    const dong = o.line_items.map((l) => {
      const m = sp.find((x) => l.sku && x.ma === l.sku) || sp.find((x) => x.ten?.toLowerCase() === String(l.name || "").toLowerCase());
      const sl = Number(l.quantity) || 1;
      return { spId: m?.id || "", ten: l.name || m?.ten || "Sản phẩm", sl, gia: Number(l.price) || Math.round((Number(l.total) || 0) / sl), giaVon: m?.giaVon || 0 };
    });
    const daTra = !!o.date_paid || /processing|completed/.test(o.status || "") && o.payment_method !== "cod";
    const address = [sh.address_1 || b.address_1, sh.city || b.city].filter(Boolean).join(", ");
    const don = { id, so: "WEB-" + (o.number || o.id), ngay: String(o.date_created || "").slice(0, 10) || today(), lienHeId: cu?.lienHeId || "", tenKhach: name, sdt: b.phone || sh.phone || "",
      dong, giam: Number(o.discount_total) || 0, phiShip: Number(o.shipping_total) || 0,
      thanhToan: o.payment_method === "cod" ? "cong-no" : "chuyen-khoan", daThu: daTra ? Number(o.total) || 0 : 0,
      trangThai: huy ? "huy" : "cho", ghiChu: `Website #${o.number || o.id} (${o.payment_method_title || o.payment_method || ""}, ${o.status || ""})${address ? " — " + address : ""}${o.customer_note ? " — Khách ghi: " + o.customer_note : ""}`,
      tao: cu?.tao || Date.now() };
    await this.writeMany([{ db: "revidapi-erp", kho: "donHang", id, v: don }], "woocommerce");
    this.log("don", `Đơn website ${don.so}: ${name} — ${dong.length} món${huy ? " (huỷ)" : ""}`);
    return don;
  }

  // ---------- Google Sheet (link công khai) ----------
  /** Kéo CSV từ Google Sheet đã chia sẻ "Bất kỳ ai có đường liên kết" → bảng sản phẩm hoặc khách hàng. */
  async importSheet(link, kind) {
    const m = /\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/.exec(link || "");
    const gid = /[#&?]gid=(\d+)/.exec(link || "")?.[1] || "0";
    const csvUrl = m ? `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv&gid=${gid}` : String(link);
    if (!/^https:\/\//.test(csvUrl)) throw new Error("Cần link Google Sheet.");   // không nhận file: — body từ web không được đọc tệp trên máy
    const text = await fetch(csvUrl, { redirect: "follow", signal: AbortSignal.timeout(20000) }).then(async (r) => {
        if (!r.ok) throw new Error(`Google trả HTTP ${r.status} — sheet đã chia sẻ “Bất kỳ ai có đường liên kết” chưa?`);
        const t = await r.text(); if (/^\s*</.test(t)) throw new Error("Sheet chưa mở công khai (Google trả trang đăng nhập)."); return t;
      });
    return await this.importCsv(text, kind, (m ? m[1] : csvUrl) + "#" + gid);
  }

  /** `the`: khoá của Sheet nguồn. Có thì dòng nào trước đây từ Sheet đó mà nay không còn trên Sheet sẽ bị xoá theo. */
  async importCsv(text, kind, sourceKey = "") {
    // Bảng thật hay bỏ trống dòng/cột đầu, tiêu đề không ở dòng 1, ô nhóm gộp: tự dò dòng tiêu đề và điền xuống.
    const hang0 = readCsv(text).filter((r) => r.some((x) => x.trim()));
    if (hang0.length < 2) throw new Error("Sheet trống.");
    const chuan = (h) => stripDiacritics(String(h).toLowerCase()).replace(/[^a-z0-9]/g, "");
    const BIET = ["ma", "masp", "sku", "mahang", "ten", "tensp", "tensanpham", "tenhang", "giaban", "gia", "price", "ban", "giavon", "von", "cost", "nhap", "gianhap",
      "ton", "tonkho", "soluong", "sl", "dvt", "donvi", "nhom", "danhmuc", "loai", "hoten", "tenkhach", "khachhang", "sdt", "dienthoai", "sodienthoai", "phone", "email", "congty"];
    let iDau = 0, diem = -1;
    hang0.slice(0, 10).forEach((r, i) => { const d = r.filter((h) => BIET.includes(chuan(h))).length; if (d > diem) { diem = d; iDau = i; } });
    const head = hang0[iDau].map(chuan);
    const hang = [hang0[iDau], ...hang0.slice(iDau + 1)];
    const cot = (...name) => head.findIndex((h) => name.includes(h));
    const isNumber = (x) => /^[\d.,\s-]+$/.test(String(x).trim());
    // cột chữ (đa số ô không phải số) — dùng khi bảng không có cột "Tên"
    const textColumn = head.map((_, j) => j).filter((j) => { const o = hang.slice(1).map((r) => (r[j] || "").trim()).filter(Boolean); return o.length && o.filter((x) => !isNumber(x)).length > o.length / 2; });
    const previous = {};
    for (const r of hang.slice(1)) for (const j of textColumn.slice(0, 1)) { if ((r[j] || "").trim()) previous[j] = r[j]; else if (r.some((x, k) => k > j && x.trim())) r[j] = previous[j] || ""; }
    const t = Date.now(), changes = [];
    if (kind === "sanPham") {
      const list = await this.readAll("revidapi-erp", "sanPham");
      const c = { ma: cot("ma", "masp", "sku", "mahang"), ten: cot("ten", "tensp", "tensanpham", "tenhang"), gia: cot("giaban", "gia", "price", "ban", "giabanle"), von: cot("giavon", "von", "cost", "nhap", "gianhap"),
        ton: cot("ton", "tonkho", "soluong", "sl"), dvt: cot("dvt", "donvi", "donvitinh"), nhom: cot("nhom", "danhmuc", "loai") };
      // không có cột Tên: ghép các cột chữ nằm trước cột giá (VD "Kling" + "Standard 826 cre"); cột chữ đầu tiên làm nhóm
      const gioi = Math.min(...[c.gia, c.von].filter((x) => x >= 0), head.length);
      const joinColumns = c.ten < 0 ? textColumn.filter((j) => j < gioi && j !== c.ma) : [];
      if (c.ten < 0 && c.ma < 0 && !joinColumns.length) throw new Error("Không tìm thấy cột tên hàng. Dòng tiêu đề cần có “Tên” hoặc “Mã”.");
      if (c.nhom < 0 && joinColumns.length > 1) c.nhom = joinColumns[0];
      for (const r of hang.slice(1)) {
        const code = (r[c.ma] || "").trim(), name = (c.ten >= 0 ? r[c.ten] || "" : joinColumns.map((j) => (r[j] || "").trim()).filter(Boolean).reduce((a, x) => a && stripDiacritics(x.toLowerCase()).replace(/\W/g, "").startsWith(stripDiacritics(a.toLowerCase()).replace(/\W/g, "")) ? x : (a ? a + " " : "") + x, "")).trim();
        if (c.ten < 0 && joinColumns.length > 1 && !(r[joinColumns[joinColumns.length - 1]] || "").trim()) continue;   // dòng chỉ có tên nhóm / dòng tổng
        if (c.ten < 0 && ![c.gia, c.von].some((i) => i >= 0 && (r[i] || "").trim())) continue;
        if (changes.some((d) => d.v.ten === name)) continue;
        if (!code && !name) continue;
        const cu = list.find((s) => (code && s.ma === code) || (!code && s.ten === name));
        const count = (i, mac) => (i >= 0 && r[i]?.trim() ? Math.round(Number(r[i].replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".").replace(/[^\d.-]/g, ""))) || 0 : mac);
        const v = { id: cu?.id || makeId(), ma: code || cu?.ma || "SP" + (list.length + changes.length + 1), ten: name || cu?.ten, dvt: (c.dvt >= 0 && r[c.dvt]) || cu?.dvt || "cái",
          nhom: (c.nhom >= 0 && r[c.nhom]) || cu?.nhom || "Chung", giaVon: count(c.von, cu?.giaVon || 0), giaBan: count(c.gia, cu?.giaBan || 0), ton: count(c.ton, cu?.ton || 0), tonMin: cu?.tonMin ?? 5, tao: cu?.tao || t, sua: t, ...(sourceKey ? { nguonSheet: sourceKey } : cu?.nguonSheet ? { nguonSheet: cu.nguonSheet } : {}) };
        changes.push({ db: "revidapi-erp", kho: "sanPham", id: v.id, v });
        if (!cu) list.push(v);   // dòng sau cùng mã trong lần nhập này cập nhật bản vừa tạo, không đẻ mã trùng
      }
    } else if (kind === "lienHe") {
      const list = await this.readAll("revidapi-crm", "lienHe");
      const c = { ten: cot("ten", "hoten", "tenkhach", "khachhang"), sdt: cot("sdt", "dienthoai", "sodienthoai", "phone"), email: cot("email", "mail"), ct: cot("congty", "company", "donvi") };
      if (c.ten < 0) throw new Error("Sheet cần cột “Tên”.");
      for (const r of hang.slice(1)) {
        const name = (r[c.ten] || "").trim(); if (!name) continue;
        const phone = (r[c.sdt] || "").replace(/\D/g, "");
        const cu = list.find((l) => (phone && l.sdt === phone) || l.ten === name);
        const v = { id: cu?.id || makeId(), ten: name, sdt: phone || cu?.sdt || "", email: (r[c.email] || cu?.email || "").trim(), congTy: (r[c.ct] || cu?.congTy || "").trim(),
          nhan: cu?.nhan || ["Từ Google Sheet"], ghiChu: cu?.ghiChu || "", tao: cu?.tao || t, sua: t, ...(sourceKey ? { nguonSheet: sourceKey } : cu?.nguonSheet ? { nguonSheet: cu.nguonSheet } : {}) };
        changes.push({ db: "revidapi-crm", kho: "lienHe", id: v.id, v });
        if (!cu) list.push(v);
      }
    } else throw new Error("Loại phải là sanPham hoặc lienHe.");
    let xoa = 0;
    if (sourceKey && changes.length) {
      const [db, store] = kind === "sanPham" ? ["revidapi-erp", "sanPham"] : ["revidapi-crm", "lienHe"];
      const con = new Set(changes.map((d) => d.id));
      for (const x of await this.readAll(db, store)) if (x?.nguonSheet === sourceKey && !con.has(x.id)) { changes.push({ db, kho: store, id: x.id, v: null }); xoa++; }
    }
    if (xoa) this.log("sheet", `Google Sheet: xoá ${xoa} dòng không còn trên Sheet`);
    for (let i = 0; i < changes.length; i += 2000) await this.writeMany(changes.slice(i, i + 2000), "google-sheet");
    return changes.length - xoa;
  }

  /** CSV của một bảng để dán vào Google Sheet / Excel. */
  async exportCsv(db, store) {
    const list = await this.readAll(db, store);
    if (!list.length) return "";
    const cot = [...new Set(list.flatMap((x) => Object.keys(x)))].filter((k) => k !== "tin");
    const o = (v) => { const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return "\uFEFF" + [cot.join(","), ...list.map((x) => cot.map((k) => o(x[k])).join(","))].join("\n");
  }

  // ---------- Google Drive (thư mục đồng bộ trên máy) ----------
  /** Đọc mọi .txt/.md/.csv trong thư mục Drive → Tài liệu nội bộ (bot + bảng quản lý cùng thấy). */
  async scanFolder(folder) {
    if (!folder || !fs.existsSync(folder)) throw new Error("Không thấy thư mục: " + folder);
    const list = await this.readAll("revidapi-vanhanh", "taiLieu");
    const changes = [];
    const di = (d, after = 0) => {
      for (const name of fs.readdirSync(d)) {
        if (name.startsWith(".")) continue;
        const p = path.join(d, name), st = fs.statSync(p);
        if (st.isDirectory()) { if (after < 3) di(p, after + 1); continue; }
        if (!/\.(txt|md|csv)$/i.test(name) || st.size > 2e6) continue;
        const id = "drive-" + crypto.createHash("sha1").update(path.relative(folder, p)).digest("hex").slice(0, 16);
        const cu = list.find((x) => x.id === id);
        if (cu && cu.sua >= st.mtimeMs) continue;
        changes.push({ db: "revidapi-vanhanh", kho: "taiLieu", id, v: { id, thuMuc: "Drive/" + (path.relative(folder, d) || "Gốc"), ten: name.replace(/\.(txt|md|csv)$/i, ""), noiDung: fs.readFileSync(p, "utf8"), sua: Math.round(st.mtimeMs) } });
      }
    };
    di(folder);
    if (changes.length) await this.writeMany(changes, "google-drive");
    return changes.length;
  }
}

/** Thư mục Google Drive cho máy tính (Drive for desktop) trên macOS/Windows. */
export function findDriveFolder() {
  const goc = path.join(process.env.HOME || process.env.USERPROFILE || "", "Library", "CloudStorage");
  try { for (const t of fs.readdirSync(goc)) if (t.startsWith("GoogleDrive-")) return path.join(goc, t, "My Drive"); } catch { /* không có */ }
  for (const o of ["G:\\My Drive", "G:\\Drive của tôi"]) if (fs.existsSync(o)) return o;
  return "";
}

function readCsv(s) {
  const ra = []; let dong = [], o = "", trong = false;
  s = s.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (trong) { if (c === '"') { if (s[i + 1] === '"') { o += '"'; i++; } else trong = false; } else o += c; }
    else if (c === '"') trong = true;
    else if (c === ",") { dong.push(o); o = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; dong.push(o); o = ""; if (dong.some((x) => x !== "")) ra.push(dong); dong = []; }
    else o += c;
  }
  dong.push(o); if (dong.some((x) => x !== "")) ra.push(dong);
  return ra;
}
