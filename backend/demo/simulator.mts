// Giả lập bán hàng cho chế độ demo (TU_VAN_HANH_DEMO=1). Không dùng trên dữ liệu thật.
import type { Product } from "../modules/chat-hub/types.mjs";

const ERP = "revidapi-erp", CRM = "revidapi-crm", OPS_DB = "revidapi-vanhanh";
const day = (t: number) => new Date(t).toISOString().slice(0, 10);

const SAMPLE_QUESTIONS = ["Bánh kem 20cm còn không shop, mai lấy được không?", "Ship về Cầu Giấy bao lâu ạ?", "Có bánh không đường cho người tiểu đường không?",
  "Đặt 30 croissant cho công ty sáng thứ 6 được không?", "Hôm qua mua su kem bị chảy kem, shop xem lại giúp", "Shop mở cửa đến mấy giờ?", "Tiramisu ly giá bao nhiêu?"];

/** Một phút trong ngày làm việc: có khách mua tại quầy, thỉnh thoảng có đơn Facebook chờ duyệt và khách nhắn hỏi. */
export async function simulateSales(erp: import("../modules/chat-hub/domain/erp.mjs").Erp) {
  const r = Math.random, timestamp = Date.now(), d = day(timestamp), records: import("../modules/chat-hub/domain/erp-repository.mjs").Change[] = [];
  const sp = await erp.readAll<Product>(ERP, "sanPham"), customers = (await erp.readAll(CRM, "lienHe")).filter((k) => !k.id.startsWith("kh-si"));
  if (!sp.length) return;
  const count = (await erp.readAll(ERP, "donHang")).length + 1, pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const customer = pick(customers), s = pick(sp.filter((x) => x.giaBan && (x.ton ?? 0) > 0));
  if (s && r() < 0.7) {
    const sl = Math.min(s.ton ?? 0, 1 + Math.floor(r() * 2)), dong = [{ spId: s.id, ten: s.ten, sl, gia: s.giaBan, giaVon: s.giaVon }], cho = r() < 0.25;
    const total = sl * s.giaBan + (cho ? 20000 : 0), id = `dh-${timestamp.toString(36)}`;
    records.push({ db: ERP, kho: "donHang", id, v: { id, so: `DH${String(count).padStart(5, "0")}`, ngay: d, lienHeId: customer.id, tenKhach: customer.ten, sdt: customer.sdt, dong, giam: 0, phiShip: cho ? 20000 : 0,
      thanhToan: cho ? "chuyen-khoan" : "tien-mat", daThu: cho ? 0 : total, trangThai: cho ? "cho" : "xong", ghiChu: cho ? "Đơn chatbot Facebook, chờ xác nhận" : "", tao: timestamp } });
    if (!cho) {
      const ns = { ...s, ton: (s.ton ?? 0) - sl, sua: timestamp };
      records.push({ db: ERP, kho: "sanPham", id: s.id, v: ns });
      records.push({ db: ERP, kho: "phieuKho", id: `pk-${id}`, v: { id: `pk-${id}`, ngay: d, loai: "ban", spId: s.id, sl: -sl, gia: s.giaBan, tonSau: ns.ton, ghiChu: id, tao: timestamp } });
      records.push({ db: ERP, kho: "thuChi", id: `tc-${id}`, v: { id: `tc-${id}`, ngay: d, loai: "thu", soTien: total, hangMuc: "Bán hàng", ghiChu: id, donId: id, tao: timestamp } });
    }
  }
  if (r() < 0.15) { const id = `ht-${timestamp.toString(36)}`; records.push({ db: OPS_DB, kho: "hoiThoai", id, v: { id, kenh: "facebook", ten: customer.ten, tin: [{ tu: "khach", chu: pick(SAMPLE_QUESTIONS), luc: timestamp }], tt: "moi", tao: timestamp, sua: timestamp } }); }
  if (records.length) await erp.writeMany(records, "ban-hang");
}
