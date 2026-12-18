type Department = {ten: string; an: string[]; doc: string[]; ghi: string[]};
/**
 * Phân quyền theo bộ phận cho dữ liệu công ty (bảng quản lý đồng bộ qua /api/erp/*).
 * Kiểm ở máy chủ: nhân viên chỉ KÉO VỀ được kho mình được đọc, chỉ GHI được kho mình được ghi,
 * trường bị ẩn (giá vốn) bị xoá trước khi gửi và được giữ nguyên bản cũ khi họ ghi lại.
 * Bảng y hệt nằm ở dashboard/src/lib/quyen.ts để ẩn menu — sửa thì sửa cả hai.
 */
const COMMON_READ = ["vanhanh/taiLieu", "vanhanh/congViec", "vanhanh/lichHop", "vanhanh/duAn", "vanhanh/donDuyet"];
const COMMON_WRITE = ["vanhanh/congViec", "vanhanh/donDuyet"];

export const DEPARTMENTS: Record<string, Department> = {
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

const shortDb = (db: string) => String(db).replace(/^revidapi-/, "");
const matches = (rules: string[], db: string, kho: string) => {
  const k = shortDb(db) + "/" + kho;
  return rules.find((x) => { const [path] = x.split(":"); return path === k || path === shortDb(db) + "/*"; });
};

/** perms = null nghĩa là toàn quyền (chủ); nhân viên AI dùng quyền theo bộ phận trong DEPARTMENTS. */
export const canRead = (perms: Department | null, db: string, kho: string) => !perms || !!matches(perms.doc, db, kho);

function stripFields(value: unknown, hidden: string[]): unknown {
  if (Array.isArray(value)) return value.map((x) => stripFields(x, hidden));
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(value)) if (!hidden.includes(k)) out[k] = stripFields(x, hidden);
  return out;
}
/** Bản ghi gửi cho người này xem. */
export const redactForView = (perms: Department | null, record: Record<string, any>) => (!perms || !perms.an.length || record == null ? record : stripFields(record, perms.an));

/**
 * Lọc một lô thay đổi nhân viên gửi lên. Trả { duoc, bo } — `duoc` là phần được ghi, `bo` là số bản ghi ngoài quyền bị bỏ.
 * readExisting(db, kho, id) đọc bản đang có để giữ lại trường bị ẩn / cột không được sửa.
 */
export async function filterWrites(perms: Department | null, changes: import("./erp-repository.mjs").Change[], readExisting: (db: string, store: string, id: string) => Promise<Record<string, any> | null>) {
  if (!perms) return { duoc: changes, bo: 0 };
  const allowed: import("./erp-repository.mjs").Change[] = []; let dropped = 0;
  for (const d of changes) {
    const rule = matches(perms.ghi, d.db, d.kho);
    if (!rule) { dropped++; continue; }
    const existing = await readExisting(d.db, d.kho, d.id);
    const editableColumns = rule.split(":")[1]?.split(",");
    if (editableColumns) {   // chỉ được sửa vài cột của bản đã có: không tạo mới, không xoá
      if (!existing || d.v == null) { dropped++; continue; }
      const v = { ...existing }; for (const c of editableColumns) if (c in d.v) v[c] = d.v[c];
      allowed.push({ ...d, v }); continue;
    }
    allowed.push({ ...d, v: d.v == null || !perms.an.length ? d.v : restoreHidden(d.v, existing, perms.an) as Record<string, unknown> });
  }
  return { duoc: allowed, bo: dropped };
}

// Nhân viên không thấy giá vốn nên gửi lên thiếu: lấy lại từ bản cũ, dòng đơn mới thì để máy chủ điền theo hàng hoá.
function restoreHidden(value: unknown, existing: unknown, hidden: string[]): unknown {
  if (Array.isArray(value)) return value.map((x, i) => restoreHidden(x, Array.isArray(existing) ? existing.find((c) => c?.spId && c.spId === x?.spId) ?? existing[i] : undefined, hidden));
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = { ...value };
  const previous = existing && typeof existing === "object" ? existing as Record<string, unknown> : undefined;
  for (const k of hidden) if (!(k in out) && previous && k in previous) out[k] = previous[k];
  for (const [k, x] of Object.entries(out)) if (x && typeof x === "object") out[k] = restoreHidden(x, previous?.[k], hidden);
  return out;
}
