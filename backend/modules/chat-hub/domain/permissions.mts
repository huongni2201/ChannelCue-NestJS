type Department = {name: string; hiddenFields: string[]; readRules: string[]; writeRules: string[]};
/**
 * Phân quyền theo bộ phận cho dữ liệu công ty (bảng quản lý đồng bộ qua /api/erp/*).
 * Kiểm ở máy chủ: nhân viên chỉ KÉO VỀ được kho mình được đọc, chỉ GHI được kho mình được ghi,
 * trường bị ẩn (giá vốn) bị xoá trước khi gửi và được giữ nguyên bản cũ khi họ ghi lại.
 * Bảng y hệt nằm ở dashboard/src/lib/quyen.ts để ẩn menu — sửa thì sửa cả hai.
 */
const COMMON_READ = ["operations/documents", "operations/tasks", "operations/meetings", "operations/projects", "operations/approvalRequests"];
const COMMON_WRITE = ["operations/tasks", "operations/approvalRequests"];

export const DEPARTMENTS: Record<string, Department> = {
  sales: { name: "Bán hàng", hiddenFields: ["costPrice"],
    readRules: ["erp/products", "erp/orders", "crm/*", "operations/conversations", ...COMMON_READ],
    // Duyệt đơn chat phải trừ tồn: được sửa đúng cột ton của hàng hoá, không sửa giá.
    writeRules: ["erp/orders", "erp/inventoryMovements", "erp/products:stock,updatedAt", "crm/*", "operations/conversations", ...COMMON_WRITE] },
  store: { name: "Kho", hiddenFields: [],
    readRules: ["erp/products", "erp/inventoryMovements", "erp/orders", ...COMMON_READ],
    writeRules: ["erp/products", "erp/inventoryMovements", "erp/orders", ...COMMON_WRITE] },
  accounting: { name: "Kế toán", hiddenFields: [],
    readRules: ["erp/*", "crm/contacts", "hr/*", ...COMMON_READ],
    writeRules: ["erp/transactions", "erp/orders", "hr/payroll", ...COMMON_WRITE] },
  marketing: { name: "Marketing", hiddenFields: ["costPrice"],
    readRules: ["erp/products", "crm/*", "operations/conversations", ...COMMON_READ],
    writeRules: ["crm/*", "operations/documents", ...COMMON_WRITE] },
  humanResources: { name: "Nhân sự", hiddenFields: [],
    readRules: ["hr/*", ...COMMON_READ],
    writeRules: ["hr/*", "operations/meetings", "operations/projects", ...COMMON_WRITE] },
};

const shortDb = (db: string) => String(db).replace(/^revidapi-/, "");
const matches = (rules: string[], db: string, store: string) => {
  const k = shortDb(db) + "/" + store;
  return rules.find((x) => { const [path] = x.split(":"); return path === k || path === shortDb(db) + "/*"; });
};

/** perms = null nghĩa là toàn quyền (chủ); nhân viên AI dùng quyền theo bộ phận trong DEPARTMENTS. */
export const canRead = (perms: Department | null, db: string, store: string) => !perms || !!matches(perms.readRules, db, store);

function stripFields(value: unknown, hidden: string[]): unknown {
  if (Array.isArray(value)) return value.map((x) => stripFields(x, hidden));
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(value)) if (!hidden.includes(k)) out[k] = stripFields(x, hidden);
  return out;
}
/** Bản ghi gửi cho người này xem. */
export const redactForView = (perms: Department | null, record: Record<string, any>) => (!perms || !perms.hiddenFields.length || record == null ? record : stripFields(record, perms.hiddenFields));

/**
 * Lọc một lô thay đổi nhân viên gửi lên. Trả { allowed, dropped } — `allowed` là phần được ghi, `bo` là số bản ghi ngoài quyền bị bỏ.
 * readExisting(db, store, id) đọc bản đang có để giữ lại trường bị ẩn / cột không được sửa.
 */
export async function filterWrites(perms: Department | null, changes: import("./erp-repository.mjs").Change[], readExisting: (db: string, store: string, id: string) => Promise<Record<string, any> | null>) {
  if (!perms) return { allowed: changes, dropped: 0 };
  const allowed: import("./erp-repository.mjs").Change[] = []; let dropped = 0;
  for (const d of changes) {
    const rule = matches(perms.writeRules, d.db, d.store);
    if (!rule) { dropped++; continue; }
    const existing = await readExisting(d.db, d.store, d.id);
    const editableColumns = rule.split(":")[1]?.split(",");
    if (editableColumns) {   // chỉ được sửa vài cột của bản đã có: không tạo mới, không xoá
      if (!existing || d.v == null) { dropped++; continue; }
      const v = { ...existing }; for (const c of editableColumns) if (c in d.v) v[c] = d.v[c];
      allowed.push({ ...d, v }); continue;
    }
    allowed.push({ ...d, v: d.v == null || !perms.hiddenFields.length ? d.v : restoreHidden(d.v, existing, perms.hiddenFields) as Record<string, unknown> });
  }
  return { allowed: allowed, dropped: dropped };
}

// Nhân viên không thấy giá vốn nên gửi lên thiếu: lấy lại từ bản cũ, dòng đơn mới thì để máy chủ điền theo hàng hoá.
function restoreHidden(value: unknown, existing: unknown, hidden: string[]): unknown {
  if (Array.isArray(value)) return value.map((x, i) => restoreHidden(x, Array.isArray(existing) ? existing.find((c) => c?.productId && c.productId === x?.productId) ?? existing[i] : undefined, hidden));
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = { ...value };
  const previous = existing && typeof existing === "object" ? existing as Record<string, unknown> : undefined;
  for (const k of hidden) if (!(k in out) && previous && k in previous) out[k] = previous[k];
  for (const [k, x] of Object.entries(out)) if (x && typeof x === "object") out[k] = restoreHidden(x, previous?.[k], hidden);
  return out;
}
