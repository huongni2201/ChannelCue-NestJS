/**
 * Phân quyền theo bộ phận cho dữ liệu công ty (bảng quản lý đồng bộ qua /api/erp/*).
 * Kiểm ở máy chủ: nhân viên chỉ KÉO VỀ được kho mình được đọc, chỉ GHI được kho mình được ghi,
 * trường bị ẩn (giá vốn) bị xoá trước khi gửi và được giữ nguyên bản cũ khi họ ghi lại.
 * Bảng y hệt nằm ở dashboard/src/lib/quyen.ts để ẩn menu — sửa thì sửa cả hai.
 */
const COMMON_READ = ["vanhanh/taiLieu", "vanhanh/congViec", "vanhanh/lichHop", "vanhanh/duAn", "vanhanh/donDuyet"];
const COMMON_WRITE = ["vanhanh/congViec", "vanhanh/donDuyet"];

export const DEPARTMENTS = {
  banHang: { ten: "Bán hàng", an: ["giaVon"],
    doc: ["erp/sanPham", "erp/donHang", "crm/*", "vanhanh/hoiThoai", ...COMMON_READ],
    // Duyệt đơn chat phải trừ tồn: được sửa đúng cột ton của hàng hoá, không sửa giá.
    ghi: ["erp/donHang", "erp/phieuKho", "erp/sanPham:ton,sua", "crm/*", "vanhanh/hoiThoai", ...COMMON_WRITE] },
  kho: { ten: "Kho", an: [],
    doc: ["erp/sanPham", "erp/phieuKho", "erp/donHang", ...COMMON_READ],
    ghi: ["erp/sanPham", "erp/phieuKho", "erp/donHang", ...COMMON_WRITE] },
  keToan: { ten: "Kế toán", an: [],
    doc: ["erp/*", "crm/lienHe", "nhansu/*", ...COMMON_READ],
    ghi: ["erp/thuChi", "erp/donHang", "nhansu/bangLuong", ...COMMON_WRITE] },
  marketing: { ten: "Marketing", an: ["giaVon"],
    doc: ["erp/sanPham", "crm/*", "vanhanh/hoiThoai", ...COMMON_READ],
    ghi: ["crm/*", "vanhanh/taiLieu", ...COMMON_WRITE] },
  nhanSu: { ten: "Nhân sự", an: [],
    doc: ["nhansu/*", ...COMMON_READ],
    ghi: ["nhansu/*", "vanhanh/lichHop", "vanhanh/duAn", ...COMMON_WRITE] },
};

const ngan = (db) => String(db).replace(/^revidapi-/, "");
const matches = (list, db, kho) => {
  const k = ngan(db) + "/" + kho;
  return list.find((x) => { const [path] = x.split(":"); return path === k || path === ngan(db) + "/*"; });
};

/** null = toàn quyền (chủ). */
export const permissionsOf = (toi) => (toi?.vai === "nv" ? DEPARTMENTS[toi.boPhan] || { ten: "Chưa phân bộ phận", an: [], doc: COMMON_READ, ghi: COMMON_WRITE } : null);
export const canRead = (q, db, kho) => !q || !!matches(q.doc, db, kho);

function xoaTruong(v, an) {
  if (Array.isArray(v)) return v.map((x) => xoaTruong(x, an));
  if (!v || typeof v !== "object") return v;
  const o = {};
  for (const [k, x] of Object.entries(v)) if (!an.includes(k)) o[k] = xoaTruong(x, an);
  return o;
}
/** Bản ghi gửi cho người này xem. */
export const redactForView = (q, v) => (!q || !q.an.length || v == null ? v : xoaTruong(v, q.an));

/**
 * Lọc một lô thay đổi nhân viên gửi lên. Trả { duoc, bo } — `bo` là số bản ghi ngoài quyền bị bỏ.
 * doc(db, kho, id) đọc bản đang có để giữ lại trường bị ẩn / cột không được sửa.
 */
export async function filterWrites(q, doi, doc) {
  if (!q) return { duoc: doi, bo: 0 };
  const duoc = []; let bo = 0;
  for (const d of doi) {
    const rule = matches(q.ghi, d.db, d.kho);
    if (!rule) { bo++; continue; }
    const cu = await doc(d.db, d.kho, d.id);
    const cot = rule.split(":")[1]?.split(",");
    if (cot) {   // chỉ được sửa vài cột của bản đã có: không tạo mới, không xoá
      if (!cu || d.v == null) { bo++; continue; }
      const v = { ...cu }; for (const c of cot) if (c in d.v) v[c] = d.v[c];
      duoc.push({ ...d, v }); continue;
    }
    duoc.push({ ...d, v: d.v == null || !q.an.length ? d.v : giuAn(d.v, cu, q.an) });
  }
  return { duoc, bo };
}

// Nhân viên không thấy giá vốn nên gửi lên thiếu: lấy lại từ bản cũ, dòng đơn mới thì để máy chủ điền theo hàng hoá.
function giuAn(v, cu, an) {
  if (Array.isArray(v)) return v.map((x, i) => giuAn(x, Array.isArray(cu) ? cu.find((c) => c?.spId && c.spId === x?.spId) ?? cu[i] : undefined, an));
  if (!v || typeof v !== "object") return v;
  const o = { ...v };
  for (const k of an) if (!(k in o) && cu && typeof cu === "object" && k in cu) o[k] = cu[k];
  for (const [k, x] of Object.entries(o)) if (x && typeof x === "object") o[k] = giuAn(x, cu?.[k], an);
  return o;
}
