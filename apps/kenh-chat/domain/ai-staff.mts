/**
 * Nhân viên AI: mỗi bộ phận có một "người" trong Nhân sự (id ai-<bộ phận>). Chủ giao việc cho họ ở trang Công việc
 * như giao cho người thật; máy chủ nhận việc "Cần làm", gọi API RevidAPI của chủ với ĐÚNG dữ liệu bộ phận đó được đọc,
 * rồi ghi kết quả qua cùng bộ lọc quyền của nhân viên thường (filterWrites). Việc xong chuyển sang "Chờ duyệt" để chủ xem.
 */
import { DEPARTMENTS, canRead, redactForView, filterWrites } from "./permissions.mjs";

const NS = "revidapi-nhansu", VH = "revidapi-vanhanh", ERP = "revidapi-erp";
export const AI_STAFF = [
  { id: "ai-kho", ma: "AI-KHO", ten: "AI Kho", boPhan: "kho", chucVu: "Thủ kho (AI)" },
  { id: "ai-ban-hang", ma: "AI-BH", ten: "AI Bán hàng", boPhan: "banHang", chucVu: "Nhân viên bán hàng (AI)" },
  { id: "ai-ke-toan", ma: "AI-KT", ten: "AI Kế toán", boPhan: "keToan", chucVu: "Kế toán (AI)" },
  { id: "ai-marketing", ma: "AI-MKT", ten: "AI Marketing", boPhan: "marketing", chucVu: "Marketing (AI)" },
  { id: "ai-nhan-su", ma: "AI-NS", ten: "AI Nhân sự", boPhan: "nhanSu", chucVu: "Nhân sự (AI)" },
  // Điều hành: đọc số tổng của mọi phòng, chỉ được chia việc cho các AI khác và viết tài liệu, không đụng tiền/kho.
  { id: "ai-dieu-hanh", ma: "AI-DH", ten: "AI Điều hành", boPhan: "dieuHanh", chucVu: "Trợ lý điều hành (AI)",
    quyen: { ten: "Điều hành", an: [], doc: ["erp/*", "crm/*", "nhansu/*", "vanhanh/*"], ghi: ["vanhanh/congViec", "vanhanh/taiLieu"] } },
];
const aiPermissions = (ai) => ai.quyen || DEPARTMENTS[ai.boPhan];
const day = (t) => new Date(t).toISOString().slice(0, 10);
// Giám sát: không giới hạn số bậc, nhưng mỗi mục tiêu gốc có ngân sách lượt gọi AI (kể cả lượt duyệt); hết thì cả chuỗi dừng, phần còn lại thành đề xuất chờ chủ giao.
const BUDGET = Number(process.env.AI_NGAN_SACH) || 40;
// Kết quả của các phòng được AI Điều hành duyệt; sai thì trả về làm lại tối đa từng này lần.
const MAX_REWORKS = 1;
const tu = (x) => new Set(String(x || "").toLowerCase().normalize("NFC").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1));
const similarity = (a, b) => { const A = tu(a), B = tu(b); let c = 0; for (const w of A) if (B.has(w)) c++; return c / Math.max(1, Math.min(A.size, B.size)); };

// Ngữ cảnh theo bộ phận: số liệu đã gom sẵn, không đổ 36.000 phiếu kho cho model.
const CONTEXT_BUILDERS = {
  async kho(doc, today) {
    const tu = day(Date.parse(today) - 30 * 864e5);
    const ban = {};
    for (const p of await doc(ERP, "phieuKho")) if (p.loai === "ban" && p.ngay >= tu) ban[p.spId] = (ban[p.spId] || 0) - p.sl;
    const sp = await doc(ERP, "sanPham"), extension = sp.filter((s) => s.ton < (s.tonMin ?? 0));
    return `Tổng: ${sp.length} mã, ${sp.reduce((a, s) => a + (s.ton || 0), 0)} cái tồn; dưới tồn tối thiểu: ${extension.map((s) => `${s.ma} ${s.ton}/${s.tonMin}`).join(", ") || "không"}.\n`
      + "Hàng hoá (mã | tên | tồn | tồn tối thiểu | giá vốn | đã bán 30 ngày):\n" + sp
      .map((s) => `${s.ma} | ${s.ten} | ${s.ton} | ${s.tonMin ?? 0} | ${s.giaVon ?? "?"} | ${ban[s.id] || 0}`).join("\n");
  },
  async banHang(doc) {
    const cho = (await doc(ERP, "donHang")).filter((d) => d.trangThai === "cho");
    const hang = await doc(ERP, "sanPham");
    const ht = (await doc(VH, "hoiThoai")).filter((h) => h.tt !== "xong").sort((a, b) => b.sua - a.sua);
    return `Đơn chờ duyệt từ chatbot (${cho.length}):\n` + cho.map((d) => `${d.so} | ${d.ngay} | ${d.tenKhach} ${d.sdt || ""} | `
        + d.dong.map((x) => { const sp = hang.find((s) => s.id === x.spId); return `${x.ten} x${x.sl} giá ${x.gia} (tồn ${sp?.ton ?? "?"})`; }).join(", ")
        + ` | ship ${d.phiShip || 0} | ${d.ghiChu || ""}`).join("\n")
      + `\n\nHội thoại khách chưa xong (${ht.length}):\n` + ht.map((h) => `[${h.kenh}] ${h.ten}: ` + h.tin.map((t) => `${t.tu}: ${t.chu}`).join(" / ")).join("\n")
      + "\n\nHàng hoá (mã | tên | giá bán | tồn):\n" + hang.map((s) => `${s.ma} | ${s.ten} | ${s.giaBan} | ${s.ton}`).join("\n");
  },
  async keToan(doc, today) {
    const tu = day(Date.parse(today) - 30 * 864e5), nhom = {};
    for (const t of await doc(ERP, "thuChi")) if (t.ngay >= tu) { const k = `${t.loai} · ${t.hangMuc}`; nhom[k] = (nhom[k] || 0) + t.soTien; }
    const total = (d) => d.dong.reduce((a, x) => a + x.sl * x.gia, 0) - (d.giam || 0) + (d.phiShip || 0);
    const no = {};
    for (const d of await doc(ERP, "donHang")) if (d.trangThai === "xong" && total(d) > (d.daThu || 0)) {
      const k = d.tenKhach || d.lienHeId; no[k] = no[k] || { tien: 0, don: 0, cu: d.ngay }; no[k].tien += total(d) - (d.daThu || 0); no[k].don++; if (d.ngay < no[k].cu) no[k].cu = d.ngay;
    }
    const debtors = Object.entries(no).sort((a, b) => b[1].tien - a[1].tien);
    return `Thu chi 30 ngày (từ ${tu}) theo hạng mục:\n` + Object.entries(nhom).map(([k, v]) => `${k}: ${v}`).join("\n")
      + `\n\nCông nợ khách (${debtors.length} khách, tổng ${debtors.reduce((a, [, v]) => a + v.tien, 0)}). Từng khách (khách | còn nợ | số đơn | đơn nợ cũ nhất):\n`
      + debtors.map(([k, v]) => `${k} | ${v.tien} | ${v.don} | ${v.cu}`).join("\n");
  },
  async marketing(doc) {
    const ht = (await doc(VH, "hoiThoai")).sort((a, b) => b.sua - a.sua);
    return "Hàng hoá (mã | tên | nhóm | giá bán | tồn):\n" + (await doc(ERP, "sanPham")).map((s) => `${s.ma} | ${s.ten} | ${s.nhom} | ${s.giaBan} | ${s.ton}`).join("\n")
      + `\n\nKhách nhắn gần đây:\n` + ht.map((h) => `${h.ten}: ` + h.tin.filter((t) => t.tu === "khach").map((t) => t.chu).join(" / ")).join("\n")
      + `\n\nSố khách trong CRM: ${(await doc("revidapi-crm", "lienHe")).length}`;
  },
  async dieuHanh(doc, today, ...k) {
    // Mỗi phòng cắt bớt cho vừa ngữ cảnh; dòng "Tổng" đứng đầu nên không mất, và ghi rõ đã cắt để AI không lấy phần thấy được làm tổng.
    const nv = (await doc(NS, "nhanVien")).filter((n) => !n.nghi && !n.id.startsWith("ai-")).map((n) => `${n.id} | ${n.ten} | ${n.phongBan} | ${n.chucVu || ""}`).join("\n");
    return (await Promise.all(["kho", "banHang", "keToan", "marketing", "nhanSu"].map(async (b) => `### ${DEPARTMENTS[b].ten}\n` + await CONTEXT_BUILDERS[b](doc, today, ...k)))).join("\n\n")
      + `\n\n### Nhân viên người (id | tên | phòng | chức vụ)\n${nv}`;
  },
  async nhanSu(doc, today) {
    const month = today.slice(0, 7), cong = {};
    for (const c of await doc(NS, "chamCong")) if (c.ngay.startsWith(month)) {
      const o = cong[c.nvId] = cong[c.nvId] || { di: 0, nua: 0, phep: 0, vang: 0, muon: 0, tangCa: 0 }; o[c.tt]++; o.tangCa += c.tangCa || 0;
    }
    const list = (await doc(NS, "nhanVien")).filter((n) => !n.nghi && !n.id.startsWith("ai-")), t = { vang: 0, muon: 0, tangCa: 0 };
    for (const n of list) { const o = cong[n.id] || {}; t.vang += o.vang || 0; t.muon += o.muon || 0; t.tangCa += o.tangCa || 0; }
    return `Tổng tháng ${month}: ${list.length} người, ${t.vang} ngày vắng, ${t.muon} lượt muộn, ${t.tangCa} giờ tăng ca.\n`
      + `Chấm công tháng ${month} (mã | tên | phòng | đi | nửa ngày | phép | vắng | muộn | giờ tăng ca):\n` + (await doc(NS, "nhanVien")).filter((n) => !n.nghi && !n.id.startsWith("ai-"))
      .map((n) => { const o = cong[n.id] || {}; return `${n.ma} | ${n.ten} | ${n.phongBan} | ${o.di || 0} | ${o.nua || 0} | ${o.phep || 0} | ${o.vang || 0} | ${o.muon || 0} | ${o.tangCa || 0}`; }).join("\n");
  },
};

const INSTRUCTIONS = `Bạn là nhân viên AI của một công ty bán lẻ, làm đúng việc chủ giao, chỉ dùng số liệu được cung cấp, không bịa.
Trả về DUY NHẤT một JSON:
{"baoCao": "báo cáo ngắn gọn bằng tiếng Việt cho chủ, có số cụ thể",
 "taoMoi": [ mỗi phần tử là MỘT trong:
   {"kho":"congViec","ten":"...","moTa":"...","uuTien":"thap|vua|cao","han":"YYYY-MM-DD"},
   {"kho":"donDuyet","loai":"de-nghi-chi|khac","soTien":0,"lyDo":"..."},
   {"kho":"taiLieu","thuMuc":"...","ten":"...","noiDung":"..."} ]}
Việc cần phòng khác làm tiếp thì tạo congViec kèm "giaoCho": id AI phòng đó (ai-kho, ai-ban-hang, ai-ke-toan, ai-marketing, ai-nhan-su) và ghi rõ số liệu cần trong moTa; AI đó sẽ tự nhận làm.
Nếu chủ yêu cầu giao cho nhân viên (người) thì "giaoCho" là id nhân viên trong danh sách "Nhân viên người", chọn đúng phòng ban; việc đó chờ người làm, AI không tự làm.
Tài liệu (taiLieu): "thuMuc" chọn đúng MỘT trong: Báo cáo, Kho, Bán hàng, Kế toán, Khách hàng, Nhân sự, Thị trường, Quy trình. "ten" tiếng Việt có dấu, ngắn, không lặp ngày nếu không cần. "noiDung" viết markdown: tiêu đề ## từng phần, số liệu dạng bảng | cột |, gạch đầu dòng, xuống dòng bằng \n — không dồn thành một đoạn. Cùng tên với tài liệu cũ thì bản mới thay bản cũ.
Chỉ tạo mục trong taoMoi khi việc được giao yêu cầu. Đề nghị chi tiền phải có số tiền tính từ số liệu.`;

export class AiStaff {
  constructor({ erp, getConfig, logEvent, reportError }) {
    Object.assign(this, { erp, getConfig, logEvent, reportError });
    this.dang = new Set();
  }

  /** Thêm các nhân viên AI vào danh sách Nhân sự (một lần) để chủ chọn được ở ô "Người làm". */
  async ensureStaffRecords() {
    const ids = new Set((await this.erp.readAll(NS, "nhanVien")).map(n => n.id));
    const missing = AI_STAFF.filter(a => !ids.has(a.id));
    if (!missing.length) return;
    await this.erp.writeMany(missing.map((a) => ({ db: NS, kho: "nhanVien", id: a.id, v: {
      id: a.id, ma: a.ma, ten: a.ten, sdt: "", chucVu: a.chucVu, phongBan: "Nhân viên AI", ngayVao: day(Date.now()),
      kieuLuong: "thang", luong: 0, phuCap: 0, baoHiem: 0, nghi: false, ghiChu: "Chạy bằng API RevidAPI của chủ", tao: Date.now() } })), "ai");
  }

  async runRound() {
    for (const v of await this.erp.readAll(VH, "congViec")) {
      const ai = AI_STAFF.find((a) => a.id === v.nguoiId);
      if (!ai || this.dang.has(v.id)) continue;
      if (v.tt === "can-lam") this.runTask(ai, v).catch(() => {});
      // Treo: "Đang làm" mà không có tiến trình nào giữ (máy chủ khởi động lại, lỗi giữa chừng). Việc đang chạy thật có hạn 180 giây ở goi().
      else if (v.tt === "dang-lam") {
        const stallCount = (v.treo || 0) + 1, ghi = { ...v, treo: stallCount };
        if (stallCount > 1) Object.assign(ghi, { tt: "can-lam", nguoiId: "", moTa: `${v.moTa || ""}\n\n⚠ ${ai.ten} treo ${stallCount} lần — đã bỏ người làm, chờ chủ giao lại.` });
        else Object.assign(ghi, { tt: "can-lam" });
        await this.erp.writeMany([{ db: VH, kho: "congViec", id: v.id, v: ghi }], "ai:giam-sat");
        if (stallCount > 1) this.reportError?.("ai", `Việc "${v.ten}" treo ${stallCount} lần, chờ chủ giao lại`);
      }
    }
  }

  /** Trừ một lượt vào ngân sách của mục tiêu gốc; false nếu đã hết. */
  async spendBudget(task) {
    return this.erp.db.transaction(async () => {
      const id = task.goc || task.id;
      await this.erp.db.exec("SELECT pg_advisory_xact_lock(hashtextextended($1,3))", [id]);
      const goc = await this.erp.readOne(VH, "congViec", id);
      if (!goc) return false;   // việc gốc đã bị xoá: dừng chuỗi, không chạy không trần ngân sách
      const dung = goc.aiDung || 0;
      if (dung >= (goc.aiNganSach || BUDGET)) return false;
      await this.erp.writeMany([{ db: VH, kho: "congViec", id, v: { ...goc, aiDung: dung + 1 } }], "ai:giam-sat");
      return true;
    });
  }

  async runTask(ai, task) {
    this.dang.add(task.id);
    const q = aiPermissions(ai), source = "ai:" + ai.id;
    const saveTask = async (sua) => { const v = { ...await this.erp.readOne(VH, "congViec", task.id), ...sua }; await this.erp.writeMany([{ db: VH, kho: "congViec", id: task.id, v }], source); return v; };
    const timestamp = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    try {
      if (!await this.spendBudget(task)) {
        await saveTask({ tt: "can-lam", nguoiId: "", moTa: `${task.moTa || ""}\n\n⚠ Mục tiêu đã dùng hết ngân sách ${(await this.erp.readOne(VH, "congViec", task.goc || task.id))?.aiNganSach || BUDGET} lượt AI — dừng chuỗi, chờ chủ giao hoặc nâng ngân sách.` });
        this.reportError?.("ai", `Hết ngân sách AI cho "${task.ten}"`);
        return;
      }
      await saveTask({ tt: "dang-lam", batDau: Date.now() });
      const doc = async (db, kho) => (canRead(q, db, kho) ? (await this.erp.readAll(db, kho)).map((x) => redactForView(q, x)) : []);
      const today = day(Date.now());
      const created = ["congViec", "donDuyet", "taiLieu"].filter((k) => q.ghi.includes("vanhanh/" + k));
      const context = `Hôm nay ${today}. Bạn là ${ai.ten}, bộ phận ${q.ten}. Bộ phận bạn CHỈ được tạo: ${created.join(", ")}.`
        + ` Việc cần loại khác thì nói rõ trong baoCao là bạn không có quyền, đừng nói đã làm.\n\n` + (await CONTEXT_BUILDERS[ai.boPhan]?.(doc, today) || "");
      const result = await this.callAi(context, `Việc được giao: ${task.ten}\n${task.moTa || ""}`, false, ai);
      // Mọi thứ AI tạo đi qua đúng bộ lọc quyền của bộ phận đó.
      const person = new Set((await this.erp.readAll(NS, "nhanVien")).filter((n) => !n.nghi && !n.id.startsWith("ai-")).map((n) => n.id));
      // Tổ tiên trong chuỗi: dùng để chặn vòng (A nhờ B, B nhờ lại A cùng một việc).
      const toTien = []; for (let x = task; x; x = x.tuViec && await this.erp.readOne(VH, "congViec", x.tuViec)) { toTien.push(x); if (toTien.length > 500) break; }
      const document = await this.erp.readAll(VH, "taiLieu");
      const doi = (Array.isArray(result.taoMoi) ? result.taoMoi : []).map((m, i) => banGhi(m, ai, task, i, person, toTien, document)).filter(Boolean);
      const { duoc, bo } = await filterWrites(q, doi, async (db, kho, id) => await this.erp.readOne(db, kho, id));
      if (duoc.length) await this.erp.writeMany(duoc, source);
      const duyet = await this.review(ai, task, result, context);
      if (duyet && !duyet.dat && (task.lamLai || 0) < MAX_REWORKS) {
        await saveTask({ tt: "can-lam", lamLai: (task.lamLai || 0) + 1, moTa: `${task.moTa || ""}\n\n— AI Điều hành trả về làm lại · ${timestamp}\n${duyet.lyDo}` });
        this.reportError?.("ai", `AI Điều hành trả "${task.ten}" về ${ai.ten} làm lại`);
        return;
      }
      const nhanVien = await this.erp.readAll(NS, "nhanVien");
      const aiName = (id) => AI_STAFF.find((a) => a.id === id)?.ten || (id && nhanVien.find(n => n.id === id)?.ten);
      const tao = duoc.map((d) => `${{ congViec: "việc", donDuyet: "đơn duyệt", taiLieu: "tài liệu" }[d.kho]} "${d.v.ten || d.v.lyDo}"` + (aiName(d.v.nguoiId) ? ` → ${aiName(d.v.nguoiId)}` : ""));
      await saveTask({ tt: "cho-duyet", moTa: `${task.moTa ? task.moTa + "\n\n" : ""}— ${ai.ten} · ${timestamp}\n${String(result.baoCao || "").trim()}`
        + (tao.length ? `\n\nĐã tạo: ${tao.join("; ")}` : "") + (duyet ? `\n\n${duyet.dat ? "✓ AI Điều hành đã duyệt" : "⚠ AI Điều hành chưa đạt sau khi làm lại"}: ${duyet.lyDo}` : "") + (bo ? `\n⚠ ${bo} mục ngoài quyền bộ phận ${q.ten} đã bị chặn, KHÔNG được lưu.` : "") });
      this.reportError?.("ai", `${ai.ten} xong "${task.ten}"`);
    } catch (e) {
      await saveTask({ tt: "cho-duyet", moTa: `${task.moTa ? task.moTa + "\n\n" : ""}— ${ai.ten} · ${timestamp}\nKhông làm được: ${e.message}` });
      this.logEvent?.({ kenh: "ai", vao: task.ten, loi: e.message });
    } finally { this.dang.delete(task.id); setImmediate(() => this.runRound().catch(e => this.reportError?.("ai", e.message))); }
  }

  /** AI Điều hành kiểm kết quả của phòng khác dựa trên đúng dữ liệu phòng đó đã thấy. Không duyệt việc của chính nó. */
  async review(ai, task, result, context) {
    if (ai.id === "ai-dieu-hanh" || !await this.spendBudget(task)) return null;
    try {
      const j = await this.callAi(context, `Bạn là AI Điều hành, đang DUYỆT kết quả của ${ai.ten} cho việc "${task.ten}".\n${task.moTa || ""}\n\nKết quả nộp:\n${JSON.stringify(result)}\n\n`
        + `Đối chiếu từng con số với dữ liệu ở trên. Trả JSON {"dat": true/false, "lyDo": "một-hai câu: đúng ở đâu hoặc sai số nào, đúng phải là bao nhiêu"}. Chỉ đánh false khi sai số liệu, bịa, hoặc không làm đúng việc được giao; đừng bắt bẻ văn phong. Không cần taoMoi.`, true);
      return { dat: j.dat !== false, lyDo: String(j.lyDo || "").trim() };
    } catch { return null; }
  }

  async callAi(context, task, khongHuongDan, ai) {
    const config = this.getConfig(), own = ai ? await this.erp.readOne(NS, "nhanVien", ai.id) || {} : {};   // model + nhiệm vụ riêng chủ đặt ở Văn phòng 3D
    const system = khongHuongDan ? "Bạn là người duyệt kết quả, chỉ trả JSON." : INSTRUCTIONS + (own.aiNhiemVu ? `\n\nNHIỆM VỤ RIÊNG chủ giao cho ${own.ten || ai.ten}:\n${own.aiNhiemVu}` : "");
    if (!config.khoa) throw new Error("Chưa nhập khoá API RevidAPI trong Kênh Chat.");
    let error;
    for (const model of [...new Set([own.aiModel, config.model, config.modelDuPhong])].filter(Boolean)) {
      try {
        const r = await fetch(config.coSo + "/v1/chat/completions", {
          method: "POST", signal: AbortSignal.timeout(180e3),
          headers: { "content-type": "application/json", authorization: "Bearer " + config.khoa },
          body: JSON.stringify({ model, response_format: { type: "json_object" }, messages: [
            { role: "system", content: system }, { role: "user", content: context + "\n\n" + task }] }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error?.message || j.detail || "HTTP " + r.status);
        const text = j.choices?.[0]?.message?.content || "";
        return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
      } catch (e) { error = e; }
    }
    throw error;
  }
}

const DOC_FOLDER = ["Báo cáo", "Kho", "Bán hàng", "Kế toán", "Khách hàng", "Nhân sự", "Thị trường", "Quy trình"];
const key = (x) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, "");
/** AI hay đặt thư mục kiểu "BaoCaoThiTruong", "Kho/Kiểm kê": quy về danh sách cố định, không khớp thì "Báo cáo". */
const DOC_KEYWORDS = [["Kho", /kho|kiemke|nguyenlieu|tonkho/], ["Kế toán", /ketoan|congno|doichieu|thuchi|chiphi/], ["Khách hàng", /khach|crm/], ["Bán hàng", /banhang|donhang|giaban|sanpham/],
  ["Nhân sự", /nhansu|chamcong|luong/], ["Thị trường", /thitruong|doithu|mangxahoi|binhluan/], ["Quy trình", /quytrinh|sop|chinhsach/]];
const thuMucTl = (x) => { const k = key(x); return DOC_FOLDER.find((t) => k === key(t)) || DOC_KEYWORDS.find(([, r]) => r.test(k))?.[0] || "Báo cáo"; };

function banGhi(m, ai, task, i, person = new Set(), toTien = [], document = []) {
  const id = `ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}-${i}`, tao = Date.now(), s = (x) => String(x ?? "");
  if (m?.kho === "congViec") {
    const text = (task.chuoi || 0) + 1, nhan = AI_STAFF.find((a) => a.id === m.giaoCho && a.id !== ai.id && a.id !== "ai-dieu-hanh");
    const vong = nhan && toTien.some((x) => x.nguoiId === nhan.id && similarity(x.ten, m.ten) >= 0.5);
    const tuDong = !!nhan && !vong, choNguoi = person.has(m.giaoCho);
    return { db: VH, kho: "congViec", id, v: { id, duAnId: task.duAnId, ten: s(m.ten), chuoi: text, tuViec: task.id,
    goc: task.goc || task.id,
    moTa: s(m.moTa) + `\n(${ai.ten} ${tuDong || choNguoi ? "giao" : "đề xuất"} từ việc "${s(task.ten)}")` + (vong ? `\n⚠ Chặn vòng: ${nhan.ten} đã làm việc gần giống ở bậc trước — chờ chủ quyết.` : ""),
    nguoiId: tuDong ? nhan.id : choNguoi ? m.giaoCho : "", han: /^\d{4}-\d\d-\d\d$/.test(m.han) ? m.han : "", uuTien: ["thap", "vua", "cao"].includes(m.uuTien) ? m.uuTien : "vua", tt: "can-lam", tao } };
  }
  if (m?.kho === "donDuyet") return { db: VH, kho: "donDuyet", id, v: { id, loai: m.loai === "de-nghi-chi" ? "de-nghi-chi" : "khac", nguoiId: ai.id,
    tu: day(tao), den: day(tao), soTien: Math.max(0, Math.round(Number(m.soTien) || 0)), gio: 0, lyDo: s(m.lyDo), tt: "cho", yKien: "", tao } };
  if (m?.kho === "taiLieu") {
    const folder = thuMucTl(m.thuMuc), name = s(m.ten).trim();
    const cu = document.find((t) => t.thuMuc === folder && key(t.ten) === key(name)); // trùng tên thì ghi đè, không đẻ bản thứ hai
    const docId = cu?.id || id;
    return { db: VH, kho: "taiLieu", id: docId, v: { id: docId, thuMuc: folder, ten: name, noiDung: s(m.noiDung).replace(/\\n/g, "\n"), sua: tao } };
  }
  return null;
}
