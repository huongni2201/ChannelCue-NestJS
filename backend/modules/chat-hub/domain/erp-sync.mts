import { asError } from "../../../infrastructure/errors.js";
import { noFormula } from "../../../infrastructure/util.js";
import type { Change, ErpRepository } from "./erp-repository.mjs";
import { http } from "../lib/http.mjs";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { parseAmount, stripDiacritics } from "../lib/text.mjs";

// Chỉ bản ghi do Sheet tạo ra mới thuộc về Sheet (và mới bị xoá theo Sheet).
const sheetOwner = (sourceKey: string, existing?: { sheetSource?: string }) => {
  const sheetSource = sourceKey && (!existing || existing.sheetSource) ? sourceKey : existing?.sheetSource;
  return sheetSource ? { sheetSource } : {};
};

/** Link người dùng dán → địa chỉ CSV và khoá nguồn "<id>#<gid>". */
export function sheetSource(link: string) {
  const m = /\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/.exec(link || "");
  const gid = /[#&?]gid=(\d+)/.exec(link || "")?.[1] || "0";
  const csvUrl = m ? `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv&gid=${gid}` : String(link);
  return { csvUrl, key: (m ? m[1] : csvUrl) + "#" + gid };
}

/** Kết quả một lần nhập, để hiện cho chủ shop. `tieuDe`, `mau` chỉ có khi xem trước (không lưu dữ liệu mẫu). */
export interface ImportReport { columns?: Record<string, string>; skipped?: number; invalidCells?: string[]; missingPrices?: number; title?: string[]; sample?: string[][] }
/** `preview`: chỉ đọc và điền `report`, không ghi gì. */
export interface ImportOptions { allowMassDelete?: boolean; preview?: boolean; report?: ImportReport }

export class ErpSync {
  /** Nhập đọc rồi mới ghi nên chạy lần lượt: hai lượt song song sẽ tạo mã trùng hoặc trộn giá cũ, mới. */
  private importQueue: Promise<unknown> = Promise.resolve();

  constructor(private readonly records: ErpRepository, private readonly log: (kind: string, text: string) => void,
    private readonly makeId: () => string) {}

  // ---------- Google Sheet (link công khai) ----------
  /** Kéo CSV từ Google Sheet đã chia sẻ "Bất kỳ ai có đường liên kết" → bảng sản phẩm hoặc khách hàng. */
  async importSheet(link: string, kind: string, options?: ImportOptions) {
    const { csvUrl, key } = sheetSource(link);
    if (!/^https:\/\//.test(csvUrl)) throw new Error("Cần link Google Sheet.");   // không nhận file: — body từ web không được đọc tệp trên máy
    const text = await http.get(csvUrl, { timeout: 20000, responseType: "text" }).then((r) => {
        if (r.status >= 400) throw new Error(`Google trả HTTP ${r.status} — sheet đã chia sẻ “Bất kỳ ai có đường liên kết” chưa?`);
        const t: string = r.data; if (/^\s*</.test(t)) throw new Error("Sheet chưa mở công khai (Google trả trang đăng nhập)."); return t;
      }).catch(async (caught) => { if (!options?.preview) await this.records.markSheetError(key, asError(caught).message); throw caught; });
    return await this.importCsv(text, kind, key, options);
  }

  /** `the`: khoá của Sheet nguồn. Có thì dòng nào trước đây từ Sheet đó mà nay không còn trên Sheet sẽ bị xoá theo. */
  importCsv(text: string, kind: string, sourceKey = "", options: ImportOptions = {}) {
    if (options.preview) return this.applyCsv(text, kind, sourceKey, options);
    const run = this.importQueue.then(() => this.runImport(text, kind, sourceKey, options));
    this.importQueue = run.catch(() => {});
    return run;
  }

  private async runImport(text: string, kind: string, sourceKey: string, options: ImportOptions) {
    const report = options.report ?? {};
    try {
      const count = await this.applyCsv(text, kind, sourceKey, { ...options, report });
      if (sourceKey) await this.records.markSheetOk(sourceKey, report);
      return count;
    } catch (caught) {
      if (sourceKey) await this.records.markSheetError(sourceKey, asError(caught).message);
      throw caught;
    }
  }

  private async applyCsv(text: string, kind: string, sourceKey: string, { allowMassDelete = false, preview = false, report = {} }: ImportOptions) {
    // Bảng thật hay bỏ trống dòng/cột đầu, tiêu đề không ở dòng 1, ô nhóm gộp: tự dò dòng tiêu đề và điền xuống.
    const rawRows = readCsv(text).filter((r) => r.some((x) => x.trim()));
    if (rawRows.length < 2) throw new Error("Sheet trống.");
    const normalizeHeader = (h: string) => stripDiacritics(String(h).toLowerCase()).replace(/[^a-z0-9]/g, "");
    const KNOWN_HEADERS = ["ma", "masp", "sku", "mahang", "ten", "tensp", "tensanpham", "tenhang", "giaban", "gia", "price", "ban", "giabanle", "giabanvnd", "dongia", "giavon", "von", "cost", "nhap", "gianhap",
      "ton", "tonkho", "soluong", "sl", "dvt", "donvi", "nhom", "danhmuc", "loai", "hoten", "tenkhach", "khachhang", "sdt", "dienthoai", "sodienthoai", "phone", "email", "congty"];
    let headerIndex = 0, bestScore = -1;
    rawRows.slice(0, 10).forEach((r, i) => { const matched = r.filter((h) => KNOWN_HEADERS.includes(normalizeHeader(h))).length; if (matched > bestScore) { bestScore = matched; headerIndex = i; } });
    const head = rawRows[headerIndex].map(normalizeHeader);
    const rows = [rawRows[headerIndex], ...rawRows.slice(headerIndex + 1)];
    const column = (...name: string[]) => head.findIndex((h) => name.includes(h));
    const headers = rawRows[headerIndex].map((h) => h.trim());
    const found = (columns: Record<string, number>) => Object.fromEntries(Object.entries(columns).filter(([, i]) => i >= 0).map(([label, i]) => [label, headers[i]]));
    if (preview) Object.assign(report, { title: headers, sample: rows.slice(1, 6).map((r) => headers.map((_, j) => r[j] || "")) });   // trước khi điền ô nhóm gộp xuống dưới
    let accepted = 0;
    const isNumber = (x: unknown) => /^[\d.,\s-]+$/.test(String(x).trim());
    // cột chữ (đa số ô không phải số) — dùng khi bảng không có cột "Tên"
    const textColumn = head.map((_, j) => j).filter((j) => { const o = rows.slice(1).map((r) => (r[j] || "").trim()).filter(Boolean); return o.length && o.filter((x) => !isNumber(x)).length > o.length / 2; });
    // Ô nhóm gộp: điền xuống cột chữ đầu tiên, không bao giờ là cột mã (dòng tổng/ghi chú sẽ mượn mã và ghi đè món phía trên).
    // `own` là cột phân biệt từng món: chỉ điền cho dòng có mã riêng, cùng lý do.
    const fillDown = (codeAt: number, own = -1) => {
      const j = textColumn.find((x) => x !== codeAt); if (j === undefined) return;
      let previous = "";
      for (const r of rows.slice(1)) {
        if ((r[j] || "").trim()) previous = r[j];
        else if ((j !== own || (r[codeAt] || "").trim()) && r.some((x, k) => k > j && x.trim())) r[j] = previous;
      }
    };
    const now = Date.now(), changes: Change[] = [];
    // Dòng giống hệt bản đang lưu thì không ghi lại: ghi lại làm seq tăng và mọi câu trả lời đệm hết hiệu lực.
    const unchanged = new Set<Change>();
    const isSame = (before: Record<string, unknown> | undefined, after: Record<string, unknown>) =>
      !!before && Object.keys(after).every((k) => k === "updatedAt" || JSON.stringify(after[k]) === JSON.stringify(before[k]));
    if (kind === "products") {
      const list = await this.records.readAll("revidapi-erp", "products");
      const c = { code: column("ma", "masp", "sku", "mahang"), name: column("ten", "tensp", "tensanpham", "tenhang"), price: column("giaban", "gia", "price", "ban", "giabanle", "giabanvnd"), capital: column("giavon", "von", "cost", "nhap", "gianhap"),
        stock: column("ton", "tonkho", "soluong", "sl"), unit: column("dvt", "donvi", "donvitinh"), group: column("nhom", "danhmuc", "loai") };
      if (c.price < 0) c.price = column("dongia");   // chỉ dùng khi không có "Giá bán": bảng có cả hai thì "Đơn giá" hay là giá nhập
      // không có cột Tên: ghép các cột chữ nằm trước cột giá (VD "Kling" + "Standard 826 cre"); cột chữ đầu tiên làm nhóm
      const priceBoundary = Math.min(...[c.price, c.capital].filter((x) => x >= 0), head.length);
      const joinColumns = c.name < 0 ? textColumn.filter((j) => j < priceBoundary && j !== c.code) : [];
      if (c.name < 0 && c.code < 0 && !joinColumns.length) throw new Error("Không tìm thấy cột tên hàng. Dòng tiêu đề cần có “Tên” hoặc “Mã”.");
      // Thiếu cột giá thì dừng trước khi ghi: ghi tiếp là giữ giá cũ mãi và hàng mới thành 0đ.
      if (c.price < 0) throw new Error(`Không tìm thấy cột giá bán nên chưa nhập, dữ liệu cũ giữ nguyên. Tiêu đề đang thấy: ${rawRows[headerIndex].map((h) => h.trim()).filter(Boolean).join(", ")}. Đặt tên cột giá là “Giá bán” hoặc “Đơn giá”.`);
      if (c.group < 0 && joinColumns.length > 1) c.group = joinColumns[0];
      fillDown(c.code, c.name >= 0 ? c.name : joinColumns.at(-1));
      // Lần trước Sheet có cột tồn mà nay mất (bị xoá, đổi tên): số cũ không còn ai cập nhật nên là chưa biết.
      const lostStock = c.stock < 0 && !!sourceKey && !!JSON.parse(String((await this.records.sheetSyncStates()).get(sourceKey)?.report || "{}")).columns?.["Tồn"];
      report.columns = found({ "Mã": c.code, "Tên": c.name, "Giá bán": c.price, "Giá vốn": c.capital, "Tồn": c.stock, "ĐVT": c.unit, "Nhóm": c.group });
      if (joinColumns.length) report.columns["Tên"] = joinColumns.map((j) => headers[j]).join(" + ");
      const unreadable: string[] = [];
      const byCode = new Map<string, any>(), byName = new Map<string, any>();
      // Tra theo mã/tên; bản mới hơn của cùng một mặt hàng thay bản cũ để dòng sau so với bản vừa nhập.
      const remember = (s: any) => { if (s.code && (byCode.get(s.code)?.id ?? s.id) === s.id) byCode.set(s.code, s); if ((byName.get(s.name)?.id ?? s.id) === s.id) byName.set(s.name, s); };
      list.forEach(remember);
      let blankPrices = 0;
      // Mã tự sinh nối tiếp số SP lớn nhất, tính cả mã ghi sẵn ở các dòng sau của Sheet.
      let lastAutoCode = [...list.map((s) => s.code), ...rows.slice(1).map((r) => (r[c.code] || "").trim())]
        .reduce((max, x) => Math.max(max, Number(/^SP(\d{1,9})$/i.exec(x || "")?.[1] || 0)), 0);
      // Sản phẩm đã có phiếu kho là tồn do app quản lý: số 0 của nó là số thật.
      const tracked = new Set((await this.records.readAll("revidapi-erp", "inventoryMovements")).map((p) => p.productId));
      for (const r of rows.slice(1)) {
        const code = (r[c.code] || "").trim(), name = (c.name >= 0 ? r[c.name] || "" : joinColumns.map((j) => (r[j] || "").trim()).filter(Boolean).reduce((a, x) => a && stripDiacritics(x.toLowerCase()).replace(/\W/g, "").startsWith(stripDiacritics(a.toLowerCase()).replace(/\W/g, "")) ? x : (a ? a + " " : "") + x, "")).trim();
        if (c.name < 0 && joinColumns.length > 1 && !(r[joinColumns[joinColumns.length - 1]] || "").trim()) continue;   // dòng chỉ có tên nhóm / dòng tổng
        if (c.name < 0 && ![c.price, c.capital].some((i) => i >= 0 && (r[i] || "").trim())) continue;
        if (!code && !name) continue;
        accepted++;
        const existing = code ? byCode.get(code) : byName.get(name);
        // Ô không đọc được thì giữ giá cũ và báo, đừng ghi số đoán vào giá bot sẽ đọc cho khách.
        const toInt = <T,>(i: number, fallback: T): number | T => {
          const cell = i >= 0 ? (r[i] || "").trim() : "";
          if (!cell || cell === "-") return fallback;
          const value = parseAmount(cell);
          if (value === null) { unreadable.push(`${name || code}: “${cell}”`); return fallback; }
          return Math.round(value);
        };
        // Không có cột tồn hay ô trống = chưa biết, không phải 0 (số 0 không phiếu kho là do bản cũ tự điền).
        const noStock = ["", "-"].includes((r[c.stock] || "").trim()) && (lostStock || !existing?.stock) && !tracked.has(existing?.id);
        // Ô giá trống là chủ shop đã bỏ giá: xoá giá (0 = chưa có giá), đừng giữ giá lần trước.
        const noPrice = ["", "-"].includes((r[c.price] || "").trim());
        if (noPrice) blankPrices++;
        const v = { id: existing?.id || this.makeId(), code: code || existing?.code || "SP" + ++lastAutoCode, name: name || existing?.name, unit: (c.unit >= 0 && r[c.unit]) || existing?.unit || "cái",
          group: (c.group >= 0 && r[c.group]) || existing?.group || "Chung", costPrice: toInt(c.capital, existing?.costPrice || 0), salePrice: noPrice ? 0 : toInt(c.price, existing?.salePrice || 0), stock: noStock ? null : toInt(c.stock, existing?.stock ?? null), minStock: existing?.minStock ?? 5, createdAt: existing?.createdAt || now, updatedAt: now, ...sheetOwner(sourceKey, existing) };
        const change = { db: "revidapi-erp", store: "products", id: v.id, v };
        changes.push(change);
        if (isSame(existing, v)) unchanged.add(change);
        if (!existing) list.push(v);   // dòng sau cùng mã trong lần nhập này cập nhật bản vừa tạo, không đẻ mã trùng
        remember(v);
      }
      report.missingPrices = blankPrices;
      report.invalidCells = unreadable.slice(0, 20);
    } else if (kind === "contacts") {
      const list = await this.records.readAll("revidapi-crm", "contacts");
      const c = { name: column("ten", "hoten", "tenkhach", "khachhang"), phoneNumber: column("sdt", "dienthoai", "sodienthoai", "phone"), email: column("email", "mail"), company: column("congty", "company", "donvi") };
      if (c.name < 0) throw new Error("Sheet cần cột “Tên”.");
      fillDown(column("ma", "masp", "sku", "mahang"));
      report.columns = found({ "Tên": c.name, "SĐT": c.phoneNumber, "Email": c.email, "Công ty": c.company });
      for (const r of rows.slice(1)) {
        const name = (r[c.name] || "").trim(); if (!name) continue;
        accepted++;
        const phone = (r[c.phoneNumber] || "").replace(/\D/g, "");
        const existing = list.find((l) => phone && l.phoneNumber === phone) ?? list.find((l) => l.name === name && (!phone || !l.phoneNumber));   // cùng tên khác số là hai người
        const v = { id: existing?.id || this.makeId(), name: name, phoneNumber: phone || existing?.phoneNumber || "", email: (r[c.email] || existing?.email || "").trim(), company: (r[c.company] || existing?.company || "").trim(),
          label: existing?.label || ["Từ Google Sheet"], note: existing?.note || "", createdAt: existing?.createdAt || now, updatedAt: now, ...sheetOwner(sourceKey, existing) };
        const change = { db: "revidapi-crm", store: "contacts", id: v.id, v };
        changes.push(change);
        if (isSame(existing, v)) unchanged.add(change);
        if (!existing) list.push(v);
      }
    } else throw new Error("Loại phải là sanPham hoặc lienHe.");
    report.skipped = rows.length - 1 - accepted;
    if (preview) return changes.length;
    if (report.missingPrices) this.log("sheet", `Google Sheet: ${report.missingPrices} ô giá trống, bot sẽ không báo giá các mã đó`);
    if (report.invalidCells?.length) this.log("sheet", `Google Sheet: ô số không đọc được, giữ số cũ — ${report.invalidCells.slice(0, 5).join("; ")}`);
    let removed = 0;
    if (sourceKey && changes.length) {
      const [db, store] = kind === "products" ? ["revidapi-erp", "products"] : ["revidapi-crm", "contacts"];
      const kept = new Set(changes.map((d) => d.id));
      const owned = (await this.records.readAll(db, store)).filter((x) => x?.sheetSource === sourceKey);
      // Khách tạo từ chat có lịch sử riêng: không bao giờ xoá theo Sheet.
      const gone = owned.filter((x) => !kept.has(x.id) && !String(x.note || "").startsWith("Tự tạo từ Kênh Chat"));
      // Mất quá nửa thường là Sheet bị lọc/xoá nhầm: vẫn ghi phần cập nhật, chờ người xác nhận mới xoá.
      if (!allowMassDelete && gone.length > 5 && gone.length > owned.length / 2) {
        await this.records.writeMany(changes.filter((d) => !unchanged.has(d)), "google-sheet");
        throw new Error(`Sheet thiếu ${gone.length}/${owned.length} dòng so với lần trước nên chưa xoá. Kiểm tra Sheet, nếu đúng thì bấm «Đồng ý xoá».`);
      }
      for (const x of gone) { changes.push({ db, store: store, id: x.id, v: null }); removed++; }
    }
    if (removed) this.log("sheet", `Google Sheet: xoá ${removed} dòng không còn trên Sheet`);
    const writes = changes.filter((d) => !unchanged.has(d));
    await this.records.writeMany(writes, "google-sheet");   // một giao dịch: tất cả hoặc không dòng nào
    return changes.length - removed;
  }

  /** CSV của một bảng để dán vào Google Sheet / Excel. */
  async exportCsv(db: string, store: string) {
    const list = await this.records.readAll(db, store);
    if (!list.length) return "";
    const columns = [...new Set(list.flatMap((x) => Object.keys(x)))].filter((k) => k !== "messages");
    const csvCell = (v: unknown) => { const s = noFormula(v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v)); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return "\uFEFF" + [columns.join(","), ...list.map((x) => columns.map((k) => csvCell(x[k])).join(","))].join("\n");
  }

  // ---------- Google Drive (thư mục đồng bộ trên máy) ----------
  /** Đọc mọi .txt/.md/.csv trong thư mục Drive → Tài liệu nội bộ (bot + bảng quản lý cùng thấy). */
  async scanFolder(folder: string) {
    if (!folder || !fs.existsSync(folder)) throw new Error("Không thấy thư mục: " + folder);
    const list = await this.records.readAll("revidapi-operations", "documents");
    const changes: Change[] = [];
    const seen = new Set<string>();
    const walk = (d: string, depth = 0) => {
      for (const name of fs.readdirSync(d)) {
        if (name.startsWith(".")) continue;
        const p = path.join(d, name), st = fs.statSync(p);
        if (st.isDirectory()) { if (depth < 3) walk(p, depth + 1); continue; }
        if (!/\.(txt|md|csv)$/i.test(name) || st.size > 2e6) continue;
        const id = "drive-" + crypto.createHash("sha1").update(path.relative(folder, p)).digest("hex").slice(0, 16);
        const existing = list.find((x) => x.id === id);
        seen.add(id);
        if (existing && existing.updatedAt >= Math.round(st.mtimeMs)) continue;
        changes.push({ db: "revidapi-operations", store: "documents", id, v: { id, folder: "Drive/" + (path.relative(folder, d) || "Gốc"), name: name.replace(/\.(txt|md|csv)$/i, ""), content: fs.readFileSync(p, "utf8"), updatedAt: Math.round(st.mtimeMs) } });
      }
    };
    walk(folder);   // ném lỗi nếu có chỗ không đọc được, khi đó không gỡ gì
    const gone = list.filter((x) => String(x.id).startsWith("drive-") && !seen.has(String(x.id)));
    // Chốt chặn như Sheet: mất quá nửa trong một lần thường là thư mục chưa đồng bộ xong.
    if (gone.length > 5 && gone.length > (gone.length + seen.size) / 2) this.log("error", `Google Drive: ${gone.length} tệp biến mất cùng lúc, chưa gỡ. Kiểm tra thư mục đồng bộ.`);
    else changes.push(...gone.map((x) => ({ db: "revidapi-operations", store: "documents", id: String(x.id), v: null })));
    if (changes.length) await this.records.writeMany(changes, "google-drive");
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

function readCsv(s: string) {
  const rows: string[][] = []; let row: string[] = [], cell = "", inQuotes = false;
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
