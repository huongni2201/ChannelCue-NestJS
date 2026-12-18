// Số liệu như tiệm bánh thật: 60 ngày lịch sử (đơn, phiếu kho, thu chi, khách, chấm công) rồi đơn mới đổ về mỗi phút.
// Sinh bằng hạt cố định nên chạy lại ra đúng bộ số cũ. Chỉ gieo khi kho chưa có sản phẩm.
const ERP = "revidapi-erp", CRM = "revidapi-crm", HR_DB = "revidapi-nhansu", OPS_DB = "revidapi-vanhanh";
const day = (t: number) => new Date(t).toISOString().slice(0, 10);

function rng(h: number) { return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// mã, tên, nhóm, giá vốn, giá bán, bán TB/ngày, tồn min
const PRODUCTS: [string, string, string, number, number, number, number][] = [
  ["BM01", "Bánh mì bơ tỏi", "Bánh mì", 9000, 25000, 14, 20],
  ["BM02", "Bánh mì hoa cúc", "Bánh mì", 38000, 95000, 4, 6],
  ["BN01", "Croissant bơ", "Bánh ngọt", 14000, 35000, 10, 15],
  ["BN02", "Bánh su kem (hộp 6)", "Bánh ngọt", 22000, 55000, 6, 8],
  ["BN03", "Tiramisu ly", "Bánh ngọt", 21000, 49000, 7, 10],
  ["BN04", "Bánh bông lan trứng muối", "Bánh ngọt", 48000, 120000, 3, 5],
  ["SN01", "Bánh kem sinh nhật 16cm", "Bánh kem", 160000, 380000, 1.6, 2],
  ["SN02", "Bánh kem sinh nhật 20cm", "Bánh kem", 230000, 520000, 0.9, 2],
  ["KD01", "Bánh không đường yến mạch", "Ăn kiêng", 18000, 45000, 3, 6],
  ["DU01", "Cà phê sữa", "Đồ uống", 9000, 29000, 12, 0],
  ["DU02", "Trà đào", "Đồ uống", 8000, 35000, 8, 0],
  ["NL01", "Bơ lạt Anchor 5kg", "Nguyên liệu", 1150000, 0, 0, 2],
];
const LAST_NAMES = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Vũ", "Đặng", "Bùi", "Đỗ", "Phan"];
const FIRST_NAMES = ["Lan", "Hương", "Minh", "Tú", "Ngọc", "Hải", "Thảo", "Dũng", "Linh", "Trang", "Quân", "Vy", "Nam", "Mai", "Khoa"];
const WHOLESALE_CUSTOMERS: [string, number][] = [["Cà phê Góc Phố", 4], ["Văn phòng Sao Mai", 3], ["Trường mầm non Hoa Sen", 2]]; // khách sỉ, trả cuối tháng

export async function seedDemoData(erp: import("./erp.mjs").Erp, reportError: (channel: string, error: string) => void) {
  if ((await erp.readAll(ERP, "sanPham")).length) return false;
  const r = rng(20261024), timestamp = Date.now(), today = Date.parse(day(timestamp)), records: import("./erp-repository.mjs").Change[] = [];
  const put = (db: string, kho: string, v: Record<string, any>) => records.push({ db, kho, id: v.id, v });
  const sp = PRODUCTS.map(([ma, name, nhom, giaVon, giaBan, tb, tonMin], i) => ({ id: `sp-${ma}`, ma, ten: name, dvt: nhom === "Nguyên liệu" ? "thùng" : "cái", nhom, giaVon, giaBan, ton: 0, tonMin, tao: timestamp, sua: timestamp, _tb: tb }));
  const customers: {id: string; ten: string; sdt: string; [key: string]: unknown}[] = [];
  for (let i = 0; i < 48; i++) customers.push({ id: `kh-${i}`, ten: `${LAST_NAMES[i % 10]} ${FIRST_NAMES[(i * 7) % 15]}`, email: "", sdt: `09${String(10000000 + Math.floor(r() * 89999999))}`, congTy: "", nhan: [i < 12 ? "quen" : "le"], ghiChu: "", tao: timestamp, sua: timestamp });
  WHOLESALE_CUSTOMERS.forEach(([t], i) => customers.push({ id: `kh-si-${i}`, ten: t, email: "", sdt: "", congTy: t, nhan: ["si"], ghiChu: "Trả cuối tháng", tao: timestamp, sua: timestamp }));
  let orderSeq = 1, stockSeq = 1;
  const pk = (d: string, kind: string, s: Record<string, any>, sl: number, gia: number, ghiChu: string) => { s.ton += sl; put(ERP, "phieuKho", { id: `pk-${stockSeq++}`, ngay: d, loai: kind, spId: s.id, sl, gia, tonSau: s.ton, ghiChu, tao: timestamp }); };
  const tc = (d: string, kind: string, soTien: number, hangMuc: string, ghiChu: string, donId?: string) => put(ERP, "thuChi", { id: `tc-${records.length}`, ngay: d, loai: kind, soTien: Math.round(soTien), hangMuc, ghiChu, donId, tao: timestamp });
  for (const s of sp) if (s._tb) pk(day(today - 61 * 864e5), "nhap", s, Math.ceil(s._tb * 3), s.giaVon, "Tồn đầu kỳ");
  for (let n = 60; n >= 1; n--) {
    const t = today - n * 864e5, d = day(t), weekday = new Date(t).getUTCDay(), weekendFactor = weekday === 0 || weekday === 6 ? 1.35 : 1;
    const trend = 0.85 + (60 - n) / 60 * 0.25; // tháng này đông hơn tháng trước
    // Sản xuất buổi sáng = nhập kho thành phẩm theo dự kiến bán.
    for (const s of sp) if (s._tb && s.nhom !== "Nguyên liệu") { const can = Math.ceil(s._tb * weekendFactor * trend * 1.1) - Math.max(0, s.ton - s.tonMin); if (can > 0) pk(d, "nhap", s, can, s.giaVon, "Ra lò sáng"); }
    const orderCount = Math.round((18 + r() * 10) * weekendFactor * trend);
    for (let k = 0; k < orderCount; k++) {
      const dong: {spId: string; ten: string; gia: number; giaVon: number; sl: number}[] = [], m = 1 + Math.floor(r() * 3);
      for (let j = 0; j < m; j++) {
        const s = sp[Math.floor(r() * 11)]; if (r() > s._tb / 14 + 0.15 || s.ton <= 0) continue;
        const sl = Math.min(s.ton, s.nhom === "Bánh kem" ? 1 : 1 + Math.floor(r() * 3)); dong.push({ spId: s.id, ten: s.ten, sl, gia: s.giaBan, giaVon: s.giaVon });
      }
      if (!dong.length) continue;
      const customer = customers[Math.floor(r() * 48)], online = r() < 0.35, ship = online ? 20000 : 0, giam = r() < 0.08 ? 10000 : 0;
      const total = dong.reduce((a, x) => a + x.sl * x.gia, 0) - giam + ship;
      const don = { id: `dh-${orderSeq}`, so: `DH${String(orderSeq++).padStart(5, "0")}`, ngay: d, lienHeId: customer.id, tenKhach: customer.ten, sdt: customer.sdt, dong, giam, phiShip: ship,
        thanhToan: online || r() < 0.4 ? "chuyen-khoan" : "tien-mat", daThu: total, trangThai: r() < 0.02 ? "huy" : "xong", ghiChu: online ? "Đơn Facebook" : "", tao: t };
      put(ERP, "donHang", don);
      if (don.trangThai === "xong") { for (const x of dong) pk(d, "ban", sp.find((s) => s.id === x.spId)!, -x.sl, x.gia, don.so); tc(d, "thu", total, "Bán hàng", don.so, don.id); }
    }
    // Khách sỉ: giao sáng, ghi nợ.
    WHOLESALE_CUSTOMERS.forEach(([, sl], i) => { if (weekday === 0 || r() < 0.2) return; const s = sp[2], s2 = sp[0];
      const dong = [{ spId: s.id, ten: s.ten, sl: sl * 3, gia: 30000, giaVon: s.giaVon }, { spId: s2.id, ten: s2.ten, sl: sl * 2, gia: 21000, giaVon: s2.giaVon }];
      pk(d, "nhap", s, sl * 3, s.giaVon, "Ra lò đơn sỉ"); pk(d, "nhap", s2, sl * 2, s2.giaVon, "Ra lò đơn sỉ");
      const total = dong.reduce((a, x) => a + x.sl * x.gia, 0), daTra = n > 30;
      const don = { id: `dh-${orderSeq}`, so: `DH${String(orderSeq++).padStart(5, "0")}`, ngay: d, lienHeId: `kh-si-${i}`, tenKhach: WHOLESALE_CUSTOMERS[i][0], sdt: "", dong, giam: 0, phiShip: 0, thanhToan: "cong-no", daThu: daTra || (i === 0 && n > 12) ? total : 0, trangThai: "xong", ghiChu: "Giao sỉ buổi sáng", tao: t };
      put(ERP, "donHang", don); for (const x of dong) pk(d, "ban", sp.find((q) => q.id === x.spId)!, -x.sl, x.gia, don.so);
      if (don.daThu) tc(d, "thu", total, "Thu công nợ sỉ", don.so, don.id);
    });
    // Bánh thừa cuối ngày huỷ.
    for (const s of sp) if (["Bánh ngọt", "Bánh mì"].includes(s.nhom) && s.ton > s.tonMin * 1.5) pk(d, "xuat-huy", s, -Math.floor((s.ton - s.tonMin) * 0.5), s.giaVon, "Quá hạn trong ngày");
    tc(d, "chi", 1800000 * weekendFactor * trend * (0.9 + r() * 0.2), "Nguyên liệu", "Bột, trứng, sữa, kem");
    if (weekday === 2) tc(d, "chi", 450000 + r() * 250000, "Quảng cáo Facebook", "Chạy bài tuần");
    const dom = new Date(t).getUTCDate();
    if (dom === 1) { tc(d, "chi", 15000000, "Mặt bằng", "Tiền thuê tháng"); tc(d, "chi", 31500000, "Lương", "Lương 4 nhân viên"); }
    if (dom === 5) tc(d, "chi", 2600000 + r() * 600000, "Điện nước", "Hoá đơn tháng");
    if (dom === 10 || dom === 25) { const s = sp[11]; pk(d, "nhap", s, 2, s.giaVon, "Nhập bơ"); tc(d, "chi", 2 * s.giaVon, "Nguyên liệu", "Bơ Anchor 2 thùng"); }
    for (const staffId of ["nv-chu", "nv-tho", "nv-ban", "nv-giao"]) { const x = r(); put(HR_DB, "chamCong", { id: `cc-${staffId}-${d}`, nvId: staffId, ngay: d, tt: x < 0.03 ? "vang" : x < 0.07 ? "muon" : x < 0.1 ? "phep" : "di", gio: x < 0.03 || (x >= 0.07 && x < 0.1) ? 0 : 8, tangCa: weekday === 6 && staffId === "nv-tho" ? 2 : 0 }); }
  }
  // Bơ Anchor đang dưới mức tối thiểu sau đợt dùng cuối tháng: tiêu 1 thùng mỗi tuần.
  pk(day(today - 864e5), "xuat-huy", sp[11], -Math.max(0, sp[11].ton - 1), sp[11].giaVon, "Xuất dùng sản xuất");
  for (const { _tb, ...s } of sp) { put(ERP, "sanPham", s); }
  for (const k of customers) put(CRM, "lienHe", k);
  for (let i = 0; i < records.length; i += 500) await erp.writeMany(records.slice(i, i + 500), "so-lieu");
  reportError?.("so-lieu", `Đã gieo số liệu 60 ngày: ${records.length} bản ghi`);
  return true;
}

const SAMPLE_QUESTIONS = ["Bánh kem 20cm còn không shop, mai lấy được không?", "Ship về Cầu Giấy bao lâu ạ?", "Có bánh không đường cho người tiểu đường không?",
  "Đặt 30 croissant cho công ty sáng thứ 6 được không?", "Hôm qua mua su kem bị chảy kem, shop xem lại giúp", "Shop mở cửa đến mấy giờ?", "Tiramisu ly giá bao nhiêu?"];

/** Một phút trong ngày làm việc: có khách mua tại quầy, thỉnh thoảng có đơn Facebook chờ duyệt và khách nhắn hỏi. */
export async function simulateSales(erp: import("./erp.mjs").Erp) {
  const r = Math.random, timestamp = Date.now(), d = day(timestamp), records: import("./erp-repository.mjs").Change[] = [];
  const sp = await erp.readAll(ERP, "sanPham"), customers = (await erp.readAll(CRM, "lienHe")).filter((k) => !k.id.startsWith("kh-si"));
  if (!sp.length) return;
  const count = (await erp.readAll(ERP, "donHang")).length + 1, pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const customer = pick(customers), s = pick(sp.filter((x) => x.giaBan && x.ton > 0));
  if (s && r() < 0.7) {
    const sl = Math.min(s.ton, 1 + Math.floor(r() * 2)), dong = [{ spId: s.id, ten: s.ten, sl, gia: s.giaBan, giaVon: s.giaVon }], cho = r() < 0.25;
    const total = sl * s.giaBan + (cho ? 20000 : 0), id = `dh-${timestamp.toString(36)}`;
    records.push({ db: ERP, kho: "donHang", id, v: { id, so: `DH${String(count).padStart(5, "0")}`, ngay: d, lienHeId: customer.id, tenKhach: customer.ten, sdt: customer.sdt, dong, giam: 0, phiShip: cho ? 20000 : 0,
      thanhToan: cho ? "chuyen-khoan" : "tien-mat", daThu: cho ? 0 : total, trangThai: cho ? "cho" : "xong", ghiChu: cho ? "Đơn chatbot Facebook, chờ xác nhận" : "", tao: timestamp } });
    if (!cho) {
      const ns = { ...s, ton: s.ton - sl, sua: timestamp };
      records.push({ db: ERP, kho: "sanPham", id: s.id, v: ns });
      records.push({ db: ERP, kho: "phieuKho", id: `pk-${id}`, v: { id: `pk-${id}`, ngay: d, loai: "ban", spId: s.id, sl: -sl, gia: s.giaBan, tonSau: ns.ton, ghiChu: id, tao: timestamp } });
      records.push({ db: ERP, kho: "thuChi", id: `tc-${id}`, v: { id: `tc-${id}`, ngay: d, loai: "thu", soTien: total, hangMuc: "Bán hàng", ghiChu: id, donId: id, tao: timestamp } });
    }
  }
  if (r() < 0.15) { const id = `ht-${timestamp.toString(36)}`; records.push({ db: OPS_DB, kho: "hoiThoai", id, v: { id, kenh: "facebook", ten: customer.ten, tin: [{ tu: "khach", chu: pick(SAMPLE_QUESTIONS), luc: timestamp }], tt: "moi", tao: timestamp, sua: timestamp } }); }
  if (records.length) await erp.writeMany(records, "ban-hang");
}
