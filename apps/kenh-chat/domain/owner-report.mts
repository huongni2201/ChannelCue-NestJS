import fs from "node:fs";
import { foldText } from "../lib/text.mjs";
// Báo cáo sáng / tối gửi chủ qua kênh đã nối (baoChu). Ghép từ dữ liệu sẵn có, không gọi AI nên không tốn credit.
const NS = "revidapi-nhansu", VH = "revidapi-vanhanh";
const day = (t = Date.now()) => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const vn = (d) => d.split("-").reverse().slice(0, 2).join("/");

export async function buildReport(erp, buoi, timestamp = Date.now()) {
  const hn = day(timestamp), mai = day(timestamp + 864e5), dauNgay = new Date(hn + "T00:00:00").getTime();
  const nv = new Map((await erp.readAll(NS, "nhanVien")).map((n) => [n.id, n.ten]));
  const name = (id) => nv.get(id) || "chưa giao";
  const cv = await erp.readAll(VH, "congViec"), mo = cv.filter((v) => v.tt !== "xong");
  const qua = mo.filter((v) => v.han && v.han < hn), hanNay = mo.filter((v) => v.han === hn), hanMai = mo.filter((v) => v.han === mai);
  const cho = cv.filter((v) => v.tt === "cho-duyet"), chuaGiao = mo.filter((v) => !v.nguoiId && v.tuViec);
  const don = (await erp.readAll(VH, "donDuyet")).filter((d) => d.tt === "cho");
  const hop = (await erp.readAll(VH, "lichHop")).filter((h) => h.ngay === (buoi === "sang" ? hn : mai)).sort((a, b) => (a.gio || "").localeCompare(b.gio || ""));
  const xongHn = cv.filter((v) => v.tt === "xong" && (v.xong || 0) >= dauNgay);
  const list = (a, n = 5) => a.slice(0, n).map((v) => `• ${v.ten} — ${name(v.nguoiId)}${v.han ? " (hạn " + vn(v.han) + ")" : ""}`).join("\n") + (a.length > n ? `\n• …và ${a.length - n} việc nữa` : "");
  const p = [buoi === "sang" ? `☀️ Báo cáo sáng ${vn(hn)}` : `🌙 Tổng kết ngày ${vn(hn)}`];
  if (buoi === "toi") p.push(`Hôm nay xong ${xongHn.length} việc.` + (xongHn.length ? "\n" + list(xongHn) : ""));
  if (qua.length) p.push(`⚠ ${qua.length} việc quá hạn:\n${list(qua)}`);
  const sap = buoi === "sang" ? hanNay : hanMai;
  if (sap.length) p.push(`${buoi === "sang" ? "Hạn hôm nay" : "Hạn ngày mai"} (${sap.length}):\n${list(sap)}`);
  if (hop.length) p.push(`${buoi === "sang" ? "Họp hôm nay" : "Họp ngày mai"}:\n` + hop.map((h) => `• ${h.gio || ""} ${h.ten}`).join("\n"));
  const can = [cho.length && `${cho.length} việc chờ anh/chị duyệt`, don.length && `${don.length} đơn chờ duyệt`, chuaGiao.length && `${chuaGiao.length} đề xuất của AI chưa có người nhận`].filter(Boolean);
  if (can.length) p.push("Cần anh/chị xử lý: " + can.join(", ") + ".");
  if (p.length === 1) p.push("Không có việc tồn, không có hạn gấp.");
  return p.join("\n\n");
}

// Mỗi phút xem giờ máy; tới giờ thì gửi, mỗi buổi chỉ một lần một ngày. Giờ đổi bằng BAO_SANG / BAO_TOI ("07:30", "21:00", "tat").
export function scheduleOwnerReport({ erp, getConfig, guiQua, reportError, daNhacKho }) {
  const hour = { sang: process.env.BAO_SANG || "07:30", toi: process.env.BAO_TOI || "21:00" };
  const daGui = new Set();
  // Bộ nhớ đệm các việc đã nhắc: nạp từ DB ở lượt đầu, ghi thêm khóa mới sau mỗi lượt.
  const daNhac = new Set(), daNhacNv = new Set(), daLuu = { chu: new Set(), nv: new Set() };
  let daNap = false;
  const luuNhac = async () => {
    for (const [kind, tap] of [["chu", daNhac], ["nv", daNhacNv]]) {
      for (const k of tap) if (!daLuu[kind].has(k)) { await daNhacKho.add(kind, k); daLuu[kind].add(k); }
    }
  };
  const xem = async () => {
    if (!daNap) {
      for (const [kind, tap] of [["chu", daNhac], ["nv", daNhacNv]]) for (const k of await daNhacKho.all(kind)) { tap.add(k); daLuu[kind].add(k); }
      daNap = true;
    }
    const d = new Date(), bay = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    for (const buoi of ["sang", "toi"]) {
      const key = buoi + day();
      if (hour[buoi] !== bay || daGui.has(key)) continue;
      const bc = getConfig().baoChu;
      if (!bc?.kenh) continue;
      daGui.add(key);
      try { await guiQua(bc.kenh, bc.ma, await buildReport(erp, buoi)); } catch (e) { reportError("bao-cao", "Không gửi được báo cáo " + buoi + ": " + e.message); }
    }
    // Nhắc hạn: từ giờ NHAC_HAN (mặc định 09:00) trở đi, việc nào hạn ngày mai mà chưa nhắc thì gom gửi.
    const bc = getConfig().baoChu, reminderHour = process.env.NHAC_HAN || "09:00";
    if (bc?.kenh && reminderHour !== "tat" && bay >= reminderHour) {
      const message = await remindDueSoon(erp, Date.now(), daNhac);
      if (message) try { await guiQua(bc.kenh, bc.ma, message); } catch (e) { reportError("bao-cao", "Không gửi được nhắc hạn: " + e.message); }
    }
    // Nhân viên đã nối kênh (#toi <mã NV>) nhận nhắc riêng việc của mình.
    if (reminderHour !== "tat" && bay >= reminderHour) for (const [staffId, k] of Object.entries(getConfig().nvKenh || {})) {
      const message = await remindDueSoon(erp, Date.now(), daNhacNv, staffId);
      if (message) try { await guiQua(k.kenh, k.ma, message + "\n\nXong gõ: #xong <mã>"); } catch (e) { reportError("bao-cao", "Không gửi được nhắc cho nhân viên: " + e.message); }
    }
    await luuNhac();
  };
  setInterval(() => xem().catch(e => reportError("bao-cao", e.message)), 20e3).unref();
}

// Chủ giao việc ngay trong chat: "#viec Tên việc @Lan 30/10", "#xong 3f2a", "#ds". Trả câu trả lời, hoặc null nếu không phải lệnh.
const ma4 = (id) => String(id).slice(-4);
export async function parseTaskCommand(erp, text, timestamp = Date.now(), chi = null) {
  const t = text.trim(), m = /^#(viec|việc|xong|ds)\b\s*([\s\S]*)$/i.exec(t);
  if (!m) return null;
  const command = foldText(m[1]), con = m[2].trim();
  const staffList = await erp.readAll(NS, "nhanVien"), name = (id) => staffList.find((n) => n.id === id)?.ten || "chưa giao";
  const mo = (await erp.readAll(VH, "congViec")).filter((v) => v.tt !== "xong" && (!chi || v.nguoiId === chi));
  if (chi && command === "viec") return "Chỉ chủ mới giao việc qua chat. Anh/chị dùng #ds và #xong <mã>.";
  if (command === "ds") {
    if (!mo.length) return "Không có việc nào đang mở.";
    const xep = [...mo].sort((a, b) => (a.han || "9").localeCompare(b.han || "9"));
    return `Việc đang mở (${mo.length}):\n` + xep.slice(0, 15).map((v) => `• [${ma4(v.id)}] ${v.ten} — ${name(v.nguoiId)}${v.han ? " (hạn " + vn(v.han) + ")" : ""}`).join("\n")
      + (mo.length > 15 ? `\n…và ${mo.length - 15} việc nữa` : "") + "\n\nXong việc nào gõ: #xong <mã>";
  }
  if (command === "xong") {
    const query = mo.filter((v) => con && ma4(v.id) === con.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(-4));
    if (query.length !== 1) return query.length ? `Mã ${con} trùng ${query.length} việc, gõ #ds để xem lại.` : `Không thấy việc đang mở mã "${con}". Gõ #ds để xem mã.`;
    const v = query[0];
    await erp.writeMany([{ db: VH, kho: "congViec", id: v.id, v: { ...v, tt: "xong", xong: timestamp } }], "kenh-chat");
    return { tra: `Đã đánh dấu xong: ${v.ten}.`, viec: v };
  }
  // #viec
  let ten_ = con, han = "", person = null;
  const h = /\s(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\s*$/.exec(" " + ten_);
  if (h) {
    const nam = h[3] || String(new Date(timestamp).getFullYear());
    han = `${nam}-${h[2].padStart(2, "0")}-${h[1].padStart(2, "0")}`;
    if (!h[3] && han < day(timestamp)) han = `${+nam + 1}${han.slice(4)}`;
    ten_ = (" " + ten_).slice(0, h.index).trim();
  }
  const a = /@(\S+(?:\s\S+){0,3})/.exec(ten_);
  if (a) {
    const tu = a[1].split(" ");
    for (const thu of tu.map((_, i) => tu.slice(0, tu.length - i).join(" "))) {
      const k = foldText(thu), matches = staffList.filter((n) => foldText(n.ten) === k || foldText(n.ten).split(" ").pop() === k || foldText(n.ten).endsWith(" " + k) || foldText(n.ten.replace(/^AI\s+/, "")) === k);
      if (matches.length === 1) { person = matches[0]; ten_ = ten_.replace("@" + thu, "").replace(/\s+/g, " ").trim(); break; }
      if (matches.length > 1) return `Có ${matches.length} người tên "${thu}": ${matches.map((n) => n.ten).join(", ")}. Gõ rõ hơn, ví dụ @${matches[0].ten}.`;
    }
    if (!person) return `Không thấy nhân viên "${a[1]}". Việc chưa được tạo.`;
  }
  if (!ten_) return "Gõ đúng dạng: #viec Tên việc @tên người 30/10 (người và hạn có thể bỏ).";
  const id = "chat-cv-" + timestamp.toString(36) + Math.random().toString(36).slice(2, 5);
  await erp.writeMany([{ db: VH, kho: "congViec", id, v: { id, duAnId: "", ten: ten_, moTa: "Chủ giao qua chat", nguoiId: person?.id || "", han, uuTien: "vua", tt: "can-lam", tao: timestamp } }], "kenh-chat");
  return { viec: { id, ten: ten_, han, nguoiId: person?.id || "" }, tra: `Đã tạo việc [${ma4(id)}]: ${ten_}` + (person ? ` — giao ${person.ten}` : " — chưa giao ai") + (han ? `, hạn ${vn(han)}` : "") + "." };
}

// Nhắc việc còn ~24 giờ tới hạn (hạn = cuối ngày ghi trong "han"). Mỗi việc nhắc một lần; gom chung một tin.
export async function remindDueSoon(erp, timestamp = Date.now(), daNhac = new Set(), chi = null) {
  const mai = day(timestamp + 864e5);
  const staffList = new Map((await erp.readAll(NS, "nhanVien")).map((n) => [n.id, n.ten]));
  const can = (await erp.readAll(VH, "congViec")).filter((v) => v.tt !== "xong" && v.han === mai && !daNhac.has(v.id + v.han) && (!chi || v.nguoiId === chi));
  if (!can.length) return null;
  can.forEach((v) => daNhac.add(v.id + v.han));
  return `⏰ ${can.length} việc tới hạn ngày mai (${vn(mai)}):\n` + can.slice(0, 10).map((v) => `• [${ma4(v.id)}] ${v.ten} — ${staffList.get(v.nguoiId) || "chưa giao"}`).join("\n")
    + (can.length > 10 ? `\n…và ${can.length - 10} việc nữa` : "");
}
