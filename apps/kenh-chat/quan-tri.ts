const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const KENH = { zalo: ["Zalo", "var(--zalo)", "Z"], zalo2: ["Zalo 2", "var(--zalo)", "Z2"], zalo3: ["Zalo 3", "var(--zalo)", "Z3"], "zalo-oa": ["Zalo OA", "var(--oa)", "OA"], fb: ["Fanpage", "var(--fb)", "f"], telegram: ["Telegram", "var(--tg)", "T"], web: ["Website", "var(--web)", "W"] };
let TT = null, DS = [], CHON = null, LOC = "", hoiQR = null, NV = [], TOI = { vai: "chu" }, THE = [], MAU = [];
const theHtml = (ids) => (ids || []).map((id) => THE.find((t) => t.id === id)).filter(Boolean)
  .map((t) => `<span class="the-k" style="background:${esc(t.mau)}">${esc(t.ten)}</span>`).join("");
const tenNv = (id) => NV.find((x) => x.id === id)?.ten || "nhân viên đã xoá";

function bao(s) { const t = $("thongbao"); t.textContent = s; t.style.opacity = 1; clearTimeout(bao.h); bao.h = setTimeout(() => t.style.opacity = 0, 2400); }
async function goi(duong, than) {
  const r = await fetch(duong, than === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(than) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && duong !== "/api/dang-nhap") { hienMan(false); throw new Error("Phiên đăng nhập hết hạn."); }
  if (!r.ok) throw new Error(j.loi || "Lỗi " + r.status);
  return j;
}
function hienMan(vao) { $("manDangNhap").classList.toggle("an", vao); $("manChinh").classList.toggle("an", !vao); }

async function dangNhap() {
  try { await goi("/api/dang-nhap", { matKhau: $("mk").value }); await batDau(); }
  catch (e) { $("loiDN").textContent = e.message; }
}
$("mk").addEventListener("keydown", (e) => e.key === "Enter" && dangNhap());

function moTrang(ten) {
  document.querySelectorAll("nav [data-trang]").forEach((b) => {
    if (b.dataset.trang === ten) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  document.querySelectorAll("[data-man]").forEach((s) => s.classList.toggle("an", s.dataset.man !== ten));
  try { localStorage.setItem("kc-trang", ten); } catch {}
  if (ten === "khachhang") taiKhach();
  if (ten === "themau") hienTheMau();
}
document.querySelectorAll("nav [data-trang]").forEach((b) => b.onclick = () => moTrang(b.dataset.trang));

function chip(el, tt) { el.textContent = tt; el.className = "chip" + (tt === "đang chạy" ? " ok" : /lỗi/.test(tt) ? " hong" : ""); }
async function taiTrangThai(dienForm) {
  TT = await goi("/api/trang-thai");
  NV = TT.nhanVien || TT.cauHinh?.nhanVien || [];
  THE = TT.the || TT.cauHinh?.the || []; MAU = TT.mau || TT.cauHinh?.mau || [];
  const lt = $("locThe"), v = lt.value;
  lt.innerHTML = `<option value="">Mọi thẻ</option>` + THE.map((t) => `<option value="${esc(t.id)}">${esc(t.ten)}</option>`).join(""); lt.value = THE.some((t) => t.id === v) ? v : "";
  TOI = TT.toi || { vai: "chu" };
  baoTinMoi(TT.chuaDoc || 0);
  document.body.classList.toggle("la-nv", TOI.vai === "nv");
  $("toiLa").textContent = TOI.vai === "nv" ? "👤 " + TOI.ten : ""; $("toiLa").classList.toggle("an", TOI.vai !== "nv");
  $("demChuaDoc").textContent = TT.chuaDoc; $("demChuaDoc").classList.toggle("an", !TT.chuaDoc);
  if (TOI.vai === "nv") return;
  hienNhanVien();
  const c = TT.cauHinh, goc = TT.webhook.goc || (TT.webhook.loi ? "(" + TT.webhook.loi + ")" : "(đang mở đường HTTPS — đợi vài giây)");
  $("oaLoi").textContent = TT.loiOA || ""; $("oaLoi").hidden = !TT.loiOA;
  $("loiGoi").textContent = TT.loiGoi ? "⚠ " + TT.loiGoi : ""; $("loiGoi").hidden = !TT.loiGoi;
  $("banMoi").hidden = !TT.banMoi && !TT.loiCapNhat;
  if (TT.banMoi || TT.loiCapNhat) $("banMoi").innerHTML = TT.loiCapNhat ? "⚠ Cập nhật lỗi: " + esc(TT.loiCapNhat)
    : `Có bản mới ${esc(TT.banMoi)} (đang dùng ${esc(TT.ban)}): bot đọc ảnh, đọc link, gửi ảnh sản phẩm. <button id="nutCapNhat">Cập nhật</button>`;
  if ($("nutCapNhat")) $("nutCapNhat").onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = "Đang cập nhật…";
    try { await goi("/api/cap-nhat", {}); } catch { /* lỗi hiện ở dòng trên sau khi tải lại */ }
    setTimeout(() => location.reload(), 6000);
  };
  chip($("ttZalo"), TT.kenh[$("zaloTk").value] || TT.kenh.zalo); chip($("ttOA"), TT.kenh.zaloOA); chip($("ttFB"), TT.kenh.facebook); chip($("ttTG"), TT.kenh.telegram);
  $("dongKenh").innerHTML = [["Zalo", TT.kenh.zalo], ["Zalo OA", TT.kenh.zaloOA], ["Fanpage", TT.kenh.facebook], ["Telegram", TT.kenh.telegram]]
    .map(([k, v]) => `<span class="chip ${v === "đang chạy" ? "ok" : ""}" title="${esc(v)}">${k}</span>`).join("");
  $("demChuaDoc").textContent = TT.chuaDoc; $("demChuaDoc").classList.toggle("an", !TT.chuaDoc);
  $("batNhanh").checked = c.bat;
  const qrTk = TT.qrTk ? TT.qrTk[$("zaloTk").value] : TT.qr;
  $("qr").innerHTML = qrTk ? `<p class="mo">Mở Zalo trên điện thoại → biểu tượng QR → quét</p><img alt="Mã QR đăng nhập Zalo" src="${qrTk}">` : "";
  $("whOA").textContent = goc + TT.webhook.zaloOA; $("oaHamTam").hidden = !/trycloudflare\.com/.test(goc); $("whFB").textContent = goc + TT.webhook.facebook; $("fbHamTam").hidden = !/trycloudflare\.com/.test(goc); $("fbVerify").textContent = c.facebook.maXacMinh; $("whWoo").textContent = goc + TT.webhook.woocommerce; $("wooBiMat").textContent = c.woocommerce?.biMat || "";
  $("dsTL").innerHTML = TT.taiLieu.map((t) => `<tr><td>${esc(t.ten)}</td><td class="so">${t.doan}</td><td class="so">${t.kyTu.toLocaleString("vi-VN")}</td>
    <td style="text-align:right"><button class="nut nho" data-xoa="${esc(t.ten)}">Xoá</button></td></tr>`).join("")
    || `<tr><td colspan="4" class="mo">Chưa có tài liệu. Bot vẫn trả lời theo vai trò, nhưng chưa biết giá và chính sách riêng của bạn.</td></tr>`;
  hienTenMien(dienForm);
  if (!dienForm) return;
  $("khoa").value = c.khoa; $("model").value = c.model; $("vaiTro").value = c.vaiTro; $("toiDaRa").value = c.toiDaRa; $("modelDuPhong").value = c.modelDuPhong || ""; $("hanGiay").value = c.hanGiay || 12;
  $("gio").value = c.gio; $("ngoaiGio").value = c.ngoaiGio; $("khiLoi").value = c.khiLoi;
  $("chuyenChu").checked = !!c.chuyenChu; $("cauCho").value = c.cauCho || "";
  $("chuNoi").innerHTML = c.baoChu?.kenh
    ? `Đang báo về: <b>${esc(c.baoChu.ten || c.baoChu.kenh)}</b> (${esc(c.baoChu.kenh)}). Muốn đổi người nhận: nhắn mã <code>${esc(c.maChu)}</code> từ tài khoản mới tới bot.`
    : `Chưa nối. Từ Zalo hoặc Telegram cá nhân của bạn, nhắn mã <code>${esc(c.maChu)}</code> tới bot (Zalo của shop hoặc bot Telegram) — bot báo "Đã nối" là xong. Trả lời khách bằng cách gõ <code>#số nội dung</code>.`;
  $("hoiNhanh").value = (c.hoiNhanh || []).map((h) => `${h.khi} => ${h.tra}`).join("\n");
  $("zaloNhom").checked = c.zalo.traLoiNhom; $("zaloTen").value = c.zalo.tenGoi;
  $("oaApp").value = c.zaloOA.appId || ""; $("oaSecret").value = c.zaloOA.secretKey || ""; $("oaWhSecret").value = c.zaloOA.oaSecretKey || ""; $("oaRefresh").value = c.zaloOA.refreshToken || "";
  $("oaXtNoiDung").value = c.zaloOA.xacThucNoiDung || ""; $("oaXtTen").value = c.zaloOA.xacThucTen || "";
  $("fbSecret").value = c.facebook.appSecret || "";
  $("dsTrang").innerHTML = ""; (c.facebook.trang || []).forEach((t) => themTrang(t));
  $("webMa").textContent = `<script src="${goc}/web/widget.js" async><\/script>`; $("webTam").hidden = !/trycloudflare\.com/.test(goc);
  $("webTen").value = c.web?.ten || ""; $("webMau").value = c.web?.mau || "#2f9e44"; $("webChao").value = c.web?.chao || "";
  $("tgToken").value = c.telegram.token; $("tgNhom").checked = c.telegram.traLoiNhom; $("tgTen").value = c.telegram.tenGoi;
}
$("dsTL").addEventListener("click", async (e) => {
  const ten = e.target.dataset?.xoa; if (!ten || !confirm("Xoá tài liệu " + ten + "?")) return;
  await goi("/api/tai-lieu/xoa", { ten }); taiTrangThai(); bao("Đã xoá " + ten);
});

function themTrang(t = {}) {
  const d = document.createElement("div"); d.className = "trang-fb";
  d.innerHTML = `<label class="o">Page ID</label><input class="tId" value="${esc(t.id)}"><label class="o">Tên Trang</label><input class="tTen" value="${esc(t.ten)}">
    <label class="o">Page Access Token</label><input class="tTok" value="${esc(t.token)}">`;
  $("dsTrang").appendChild(d);
}
function gom() {
  return {
    bat: $("batNhanh").checked, khoa: $("khoa").value, model: $("model").value, vaiTro: $("vaiTro").value, toiDaRa: +$("toiDaRa").value, modelDuPhong: $("modelDuPhong").value, hanGiay: +$("hanGiay").value,
    gio: $("gio").value, ngoaiGio: $("ngoaiGio").value, khiLoi: $("khiLoi").value,
    chuyenChu: $("chuyenChu").checked, cauCho: $("cauCho").value,
    hoiNhanh: $("hoiNhanh").value.split("\n").map((d) => d.split("=>")).filter((x) => x.length === 2).map(([k, v]) => ({ khi: k.trim(), tra: v.trim() })),
    boQua: TT?.cauHinh?.boQua || [],
    zalo: { traLoiNhom: $("zaloNhom").checked, tenGoi: $("zaloTen").value },
    zaloOA: { appId: $("oaApp").value, secretKey: $("oaSecret").value, oaSecretKey: $("oaWhSecret").value, refreshToken: $("oaRefresh").value, xacThucNoiDung: $("oaXtNoiDung").value, xacThucTen: $("oaXtTen").value },
    facebook: { appSecret: $("fbSecret").value, trang: [...document.querySelectorAll(".trang-fb")].map((d) => ({ id: d.querySelector(".tId").value, ten: d.querySelector(".tTen").value, token: d.querySelector(".tTok").value })) },
    telegram: { token: $("tgToken").value, traLoiNhom: $("tgNhom").checked, tenGoi: $("tgTen").value },
    web: { ten: $("webTen").value, mau: $("webMau").value, chao: $("webChao").value },
  };
}
async function luu() { try { const j = await goi("/api/cau-hinh", gom()); await taiTrangThai(true); bao(j.canhBao ? "Đã lưu — " + j.canhBao : "Đã lưu"); } catch (e) { bao(e.message); } }
$("batNhanh").onchange = async () => {
  try { await goi("/api/cau-hinh", gom()); await taiTrangThai(true); bao($("batNhanh").checked ? "Bot đã bật" : "Bot đã tắt — tin vẫn về hộp thư"); }
  catch (e) { bao(e.message); }
};

async function quetQR() {
  if (!$("hieuRuiRo").checked) return bao("Tick “Tôi hiểu rủi ro” trước.");
  const tk = $("zaloTk").value; await goi("/api/zalo/qr?tk=" + tk, {}); bao("Đang tạo mã QR…");
  clearInterval(hoiQR); let n = 0;
  hoiQR = setInterval(async () => { await taiTrangThai(); if (TT.kenh[tk] === "đang chạy" || ++n > 90) clearInterval(hoiQR); }, 2000);
}
async function ngatZalo() { if (!confirm("Ngắt Zalo? Phải quét QR lại để nối.")) return; await goi("/api/zalo/ngat?tk=" + $("zaloTk").value, {}); taiTrangThai(); bao("Đã ngắt Zalo"); }

async function taiHoc() {
  let j; try { j = await goi("/api/hoc"); } catch { return; }
  const n = j.cho.length + j.thieu.length;
  $("demHoc").textContent = n; $("demHoc").classList.toggle("an", !n);
  for (const [loai, ds] of [["Cho", j.cho], ["Thieu", j.thieu], ["Duyet", j.duyet]]) {
    $("n" + loai).textContent = "(" + ds.length + ")";
    const hop = $("ds" + loai); hop.replaceChildren();
    if (!ds.length) { const p = document.createElement("p"); p.className = "mo"; p.textContent = "Chưa có."; hop.append(p); }
    for (const h of ds) {
      const the = document.createElement("div"); the.className = "the"; the.style.marginTop = "8px";
      const hoi = document.createElement("input"); hoi.value = h.hoi; hoi.setAttribute("aria-label", "Câu hỏi");
      const tra = document.createElement("textarea"); tra.value = h.tra; tra.placeholder = "Câu trả lời đúng…"; tra.setAttribute("aria-label", "Câu trả lời");
      const hang = document.createElement("div"); hang.className = "hang";
      const nut = (chu, trang, chinh) => { const b = document.createElement("button"); b.className = "nut" + (chinh ? " chinh" : ""); b.textContent = chu;
        b.onclick = async () => { try { await goi("/api/hoc/sua", { id: h.id, hoi: hoi.value, tra: tra.value, trang }); bao(trang === "xoa" ? "Đã bỏ" : "Đã lưu — bot dùng ngay"); taiHoc(); taiTrangThai(); } catch (e) { bao(e.message); } };
        return b; };
      hang.append(nut(loai === "Duyet" ? "Lưu sửa" : "Duyệt cho bot học", "duyet", true), nut(loai === "Duyet" ? "Xoá khỏi bộ nhớ bot" : "Bỏ qua", "xoa"));
      the.append(hoi, tra, hang); hop.append(the);
    }
  }
}
document.querySelector('nav [data-trang="hoc"]').addEventListener("click", taiHoc);

async function themTaiLieu() {
  try {
    for (const f of [...$("tlTep").files]) {
      $("ttTL").textContent = "Đang đọc " + f.name + "…";
      if (/\.pdf$/i.test(f.name)) {
        const r = await fetch("/api/tai-lieu/pdf?ten=" + encodeURIComponent(f.name), { method: "POST", body: f });
        const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(f.name + ": " + (j.loi || r.status));
      } else if (/\.(docx|xlsx)$/i.test(f.name)) {
        const r = await fetch("/api/tai-lieu/office?ten=" + encodeURIComponent(f.name), { method: "POST", body: f });
        const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(f.name + ": " + (j.loi || r.status));
      } else if (/\.(doc|xls)$/i.test(f.name)) throw new Error(f.name + ": tệp đời cũ — mở bằng Word/Excel rồi Lưu thành .docx/.xlsx");
      else await goi("/api/tai-lieu", { ten: f.name, chu: await f.text() });
    }
    if ($("tlChu").value.trim() || $("tlUrl").value.trim()) {
      $("ttTL").textContent = "Đang thêm…";
      await goi("/api/tai-lieu", { ten: $("tlTen").value || undefined, chu: $("tlChu").value, url: $("tlUrl").value.trim() || undefined });
    }
    $("tlTep").value = ""; $("tlChu").value = ""; $("tlUrl").value = ""; $("tlTen").value = "";
    $("ttTL").textContent = ""; bao("Đã thêm tài liệu"); taiTrangThai();
  } catch (e) { $("ttTL").textContent = ""; bao(e.message); }
}

async function thu() {
  $("kqThu").textContent = "Đang trả lời…";
  try { const r = await goi("/api/thu", { chu: $("cauThu").value });
    $("kqThu").textContent = (r.ra || "(bot không trả lời — kiểm tra: bot đang bật, API key, giờ hoạt động)")
      + (r.doan.length ? "\n\nDựa trên tài liệu: " + r.doan.join(", ") : "\n\n(không dùng tài liệu nào)");
  } catch (e) { $("kqThu").textContent = e.message; }
}
$("cauThu").addEventListener("keydown", (e) => e.key === "Enter" && thu());

const gioNgan = (t) => { const d = new Date(t), h = new Date();
  return d.toDateString() === h.toDateString() ? d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" }); };
function anh(c, id) {
  const [ten, mau, chu] = KENH[c.kenh] || ["?", "#888", "?"];
  const chuCai = (c.ten || ten).trim().charAt(0).toUpperCase();
  return `<div class="av"${id ? ` id="${id}"` : ""} style="background:${mau}">${esc(chuCai)}<i style="background:${mau}" title="${ten}">${chu}</i></div>`;
}
// Zalo OA chỉ cho lấy tên khách khi OA có gói dịch vụ → chưa có tên thì hiện "Khách …1234".
function tenCuoc(c) { return c.ten || "Khách …" + String(c.ma).slice(-4); }

async function taiDs() {
  DS = await goi("/api/hop-thu?tim=" + encodeURIComponent($("tim").value.trim()));
  const theLoc = $("locThe").value;
  const loc = DS.filter((c) => (!theLoc || c.the.includes(theLoc)) && (LOC === "xong" ? c.xong : !c.xong) && (!LOC || LOC === "xong" || (LOC === "chua" ? c.chua_doc > 0 : LOC === "tay" ? c.tiepQuan
    : LOC === "cuatoi" ? c.giao === TOI.id : !c.giao)));
  $("dsCuoc").innerHTML = loc.map((c) => `<li class="${c.chua_doc ? "chua" : ""}"><button data-khoa="${esc(c.khoa)}" aria-current="${c.khoa === CHON}">
      ${anh(c)}<div style="min-width:0"><div class="ten">${esc(tenCuoc(c))}</div>${theHtml(c.the)}<div class="tom">${c.tiepQuan ? "✋ " : ""}${esc(c.tin_cuoi)}</div>${c.giao && TOI.vai === "chu" ? `<div class="mo" style="font-size:11px">👤 ${esc(tenNv(c.giao))}</div>` : ""}</div>
      <div class="gio">${choLau(c)}${gioNgan(c.luc)}${c.chua_doc ? `<br><b>${c.chua_doc}</b>` : ""}</div></button></li>`).join("")
    || `<li class="trong">${DS.length ? "Không có cuộc nào khớp bộ lọc." : "Chưa có tin nhắn. Kết nối kênh ở mục Kết nối, khách nhắn là thấy ở đây."}</li>`;
}
$("dsCuoc").addEventListener("click", (e) => { const b = e.target.closest("[data-khoa]"); if (b) moCuoc(b.dataset.khoa); });
document.querySelectorAll("[data-loc]").forEach((b) => b.onclick = () => {
  LOC = b.dataset.loc; document.querySelectorAll("[data-loc]").forEach((x) => x.setAttribute("aria-pressed", x === b)); taiDs();
});
$("locThe").onchange = () => taiDs();
// Khách nhắn mà chưa ai (bot hay người) trả lời quá 5 phút → nhãn đỏ "chờ …".
function choLau(c) {
  if (c.vai_cuoi !== "khach" || c.xong) return "";
  const p = Math.floor((Date.now() - c.luc) / 60e3);
  return p < 5 ? "" : `<span class="cho-lau" title="Khách đang chờ trả lời">chờ ${p < 60 ? p + "p" : p < 1440 ? Math.floor(p / 60) + "g" : Math.floor(p / 1440) + "n"}</span><br>`;
}
// Tin mới: số chưa đọc lên tiêu đề tab; bật 🔔 thì kêu một tiếng khi số tăng. Lựa chọn nhớ theo trình duyệt.
let demCu = null, chuong = false;
try { chuong = localStorage.getItem("kc-chuong") === "1"; } catch {}
const veChuong = () => $("nutChuong").setAttribute("aria-pressed", chuong);
veChuong();
$("nutChuong").onclick = () => { chuong = !chuong; veChuong(); try { localStorage.setItem("kc-chuong", chuong ? "1" : "0"); } catch {} if (chuong) keu(); };
function keu() {
  try {
    const ac = keu.ac ||= new AudioContext(), o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = 880; g.gain.setValueAtTime(0.2, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.4);
    o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.4);
  } catch {}
}
function baoTinMoi(n) {
  document.title = (n ? `(${n}) ` : "") + "Kênh Chat";
  if (demCu !== null && n > demCu && chuong) keu();
  demCu = n;
}
$("tim").addEventListener("input", () => { clearTimeout(taiDs.h); taiDs.h = setTimeout(taiDs, 250); });

async function moCuoc(khoa, giuCuon) {
  CHON = khoa;
  let j;
  try { j = await goi("/api/hop-thu/tin?khoa=" + encodeURIComponent(khoa)); }
  catch (e) { bao(e.message); $("hop").classList.remove("mo-chat"); $("moChat").classList.add("an"); $("chuaChon").classList.remove("an"); CHON = null; return taiDs(); }
  const { cuoc, tin, nho } = j;
  const dongNho = Object.entries(nho || {}).map(([k, v]) => `${k}: ${v}`);
  $("tomNho").textContent = dongNho.length ? "· " + dongNho.slice(0, 3).join(" · ") : "· chưa có";
  if (document.activeElement !== $("oNho") && (!giuCuon || $("oNho").dataset.khoa !== khoa)) { $("oNho").value = dongNho.join("\n"); $("oNho").dataset.khoa = khoa; }
  if (!cuoc) return;
  $("chuaChon").classList.add("an"); $("moChat").classList.remove("an"); $("hop").classList.add("mo-chat");
  $("chatAv").outerHTML = anh(cuoc, "chatAv");
  $("chatTen").textContent = tenCuoc(cuoc);
  $("chatKenh").textContent = (KENH[cuoc.kenh]?.[0] || cuoc.kenh) + (cuoc.loai === "nhom" ? " · nhóm" : "");
  const tay = cuoc.tiep_quan_den > Date.now();
  const con = Math.max(1, Math.round((cuoc.tiep_quan_den - Date.now()) / 60000));
  $("chatTT").textContent = tay ? `✋ Bạn đang trả lời · bot nghỉ ${con} phút` : "🤖 Bot đang trả lời";
  $("chatTT").className = "chip" + (tay ? "" : " ok");
  $("nutTiepQuan").textContent = tay ? "Trả lại cho bot" : "Tôi trả lời";
  $("nutTiepQuan").onclick = async () => { await goi("/api/hop-thu/tiep-quan", { khoa, bat: !tay }); moCuoc(khoa); };
  const sel = $("chonGiao");
  sel.classList.toggle("an", TOI.vai !== "chu" || !NV.length);
  if (TOI.vai === "chu") {
    sel.innerHTML = `<option value="">Chưa giao</option>` + NV.map((n) => `<option value="${esc(n.id)}">👤 ${esc(n.ten)}</option>`).join("")
      + (cuoc.giao && !NV.some((n) => n.id === cuoc.giao) ? `<option value="${esc(cuoc.giao)}">nhân viên đã xoá</option>` : "");
    sel.value = cuoc.giao || "";
    sel.onchange = async () => { try { await goi("/api/hop-thu/giao", { khoa, nv: sel.value || null }); bao(sel.value ? "Đã giao cho " + tenNv(sel.value) : "Đã bỏ giao"); moCuoc(khoa); } catch (e) { bao(e.message); } };
  }
  const nut = $("nutNhan"), cuaToi = cuoc.giao === TOI.id;
  nut.classList.toggle("an", TOI.vai !== "nv");
  nut.textContent = cuaToi ? "Trả về chưa giao" : "Nhận cuộc này";
  nut.onclick = async () => { try { await goi("/api/hop-thu/giao", { khoa, nv: cuaToi ? null : TOI.id }); bao(cuaToi ? "Đã trả về Chưa giao" : "Cuộc này là của bạn"); moCuoc(khoa); } catch (e) { bao(e.message); } };
  $("nutXong").textContent = cuoc.xong ? "↺ Mở lại" : "✓ Xong";
  $("nutXong").onclick = async () => { try { await goi("/api/hop-thu/xong", { khoa, xong: !cuoc.xong }); bao(cuoc.xong ? "Đã mở lại" : "Đã xong — khách nhắn lại sẽ tự mở"); moCuoc(khoa); } catch (e) { bao(e.message); } };
  const coThe = JSON.parse(cuoc.the || "[]");
  $("dongThe").innerHTML = THE.map((t) => { const on = coThe.includes(t.id);
    return `<button data-the="${esc(t.id)}" aria-pressed="${on}" style="${on ? "background:" + esc(t.mau) : "color:" + esc(t.mau)}">${on ? "✓ " : "+ "}${esc(t.ten)}</button>`; }).join("");
  $("dongThe").onclick = async (e) => { const id = e.target.closest("[data-the]")?.dataset.the; if (!id) return;
    const moi = coThe.includes(id) ? coThe.filter((x) => x !== id) : [...coThe, id];
    try { await goi("/api/hop-thu/the", { khoa, the: moi }); moCuoc(khoa, true); } catch (er) { bao(er.message); } };
  const nhan = { khach: "", bot: "🤖 Bot", nhan_vien: "👤", loi: "⚠ Chưa gửi tới khách", ghi_chu: "📝 Ghi chú nội bộ" };
  const ds = $("dsTin"), cuoi = ds.scrollHeight - ds.scrollTop - ds.clientHeight < 60;
  ds.innerHTML = tin.map((t) => `<div class="b ${t.vai}">${esc(t.chu)}<small>${nhan[t.vai] ? nhan[t.vai] + " · " : ""}${gioNgan(t.luc)}${t.nguon ? " · " + esc(t.nguon) : ""}</small></div>`).join("");
  if (!giuCuon || cuoi) ds.scrollTop = ds.scrollHeight;
  taiDs();
}
$("luuNho").onclick = async () => {
  if (!CHON) return;
  const nho = Object.fromEntries($("oNho").value.split("\n").map((d) => d.split(":")).filter((x) => x.length >= 2 && x[0].trim())
    .map(([k, ...v]) => [k.trim(), v.join(":").trim()]));
  try { await goi("/api/hop-thu/ghi-nho", { khoa: CHON, nho }); $("oNho").blur(); await moCuoc(CHON); bao("Đã lưu ghi nhớ"); } catch (e) { bao(e.message); }
};
$("quayLai").onclick = () => { $("hop").classList.remove("mo-chat"); CHON = null; taiDs(); };

// Bộ gõ tiếng Việt có thể bắn Enter hai lần (một lần lúc chốt chữ) → khoá trong lúc gửi.
let dangGui = false;
async function gui() {
  const chu = $("traLoi").value.trim(); if (!chu || !CHON || dangGui) return;
  dangGui = true; $("nutGui").disabled = true; $("traLoi").value = "";
  const ghiChu = $("laGhiChu").checked;
  try { await goi(ghiChu ? "/api/hop-thu/ghi-chu" : "/api/hop-thu/gui", { khoa: CHON, chu }); await moCuoc(CHON); bao(ghiChu ? "Đã lưu ghi chú — khách không thấy" : "Đã gửi — bot nghỉ cuộc này 2 giờ"); }
  catch (e) { if (!$("traLoi").value) $("traLoi").value = chu; bao(e.message); }
  dangGui = false; $("nutGui").disabled = false;
}
$("nutGui").onclick = gui;
$("laGhiChu").onchange = () => $("khungSoan").classList.toggle("la-ghi-chu", $("laGhiChu").checked);
// Câu mẫu: ô trả lời bắt đầu bằng "/" → hiện danh sách khớp tên tắt hoặc nội dung.
let GY = [], gyChon = 0;
function veGoiY() {
  const v = $("traLoi").value, m = /^\/(\S*)$/.exec(v);
  const q = m ? m[1].toLowerCase() : null;
  GY = q === null ? [] : MAU.filter((x) => x.tat.toLowerCase().includes(q) || x.chu.toLowerCase().includes(q)).slice(0, 8);
  gyChon = Math.min(gyChon, Math.max(0, GY.length - 1));
  $("goiY").hidden = !GY.length;
  $("goiY").innerHTML = GY.map((x, i) => `<li role="option" data-i="${i}" aria-selected="${i === gyChon}"><b>/${esc(x.tat)}</b> — ${esc(x.chu.slice(0, 90))}</li>`).join("");
}
function chonGoiY(i) { if (!GY[i]) return; $("traLoi").value = GY[i].chu; GY = []; $("goiY").hidden = true; $("traLoi").focus(); }
$("traLoi").addEventListener("input", () => { gyChon = 0; veGoiY(); });
$("goiY").addEventListener("mousedown", (e) => { const li = e.target.closest("[data-i]"); if (li) { e.preventDefault(); chonGoiY(+li.dataset.i); } });
$("traLoi").addEventListener("keydown", (e) => {
  if (GY.length && ["ArrowDown", "ArrowUp", "Tab", "Enter", "Escape"].includes(e.key) && !e.isComposing) {
    e.preventDefault();
    if (e.key === "ArrowDown") gyChon = (gyChon + 1) % GY.length; else if (e.key === "ArrowUp") gyChon = (gyChon - 1 + GY.length) % GY.length;
    else if (e.key === "Escape") { GY = []; $("goiY").hidden = true; return; } else return chonGoiY(gyChon);
    return veGoiY();
  }
  if (e.key !== "Enter" || e.shiftKey || e.isComposing || e.keyCode === 229) return;
  e.preventDefault(); if (!e.repeat) gui();
});

// ---- Nhân viên ----
function hienNhanVien() {
  $("chiaTuDong").checked = !!TT.cauHinh.chiaTuDong; $("botImKhiGiao").checked = !!TT.cauHinh.botImKhiGiao;
  $("dsNv").innerHTML = NV.map((n) => `<tr><td>👤 ${esc(n.ten)}</td><td style="text-align:right;white-space:nowrap">
    <button class="nut nho" data-nv-mk="${esc(n.id)}">Cấp mật khẩu mới</button> <button class="nut nho" data-nv-xoa="${esc(n.id)}">Xoá</button></td></tr>`).join("")
    || `<tr><td class="mo">Chưa có nhân viên. Một mình chủ shop vẫn dùng bình thường.</td></tr>`;
  const dc = TT.diaChiNhanVien || [];
  $("dcNv").innerHTML = dc.length ? dc.map((d) => `<li><code>${esc(d)}</code></li>`).join("") + `<li>Điện thoại/máy nhân viên phải cùng mạng Wi-Fi với máy chạy bot (trừ địa chỉ https).</li>`
    : `<li>Bot đang chỉ mở trên máy này. Nhân viên dùng chung máy này, hoặc gắn tên miền riêng ở mục Kết nối.</li>`;
}
async function nvViec(than, xong) {
  try { const j = await goi("/api/nhan-vien", than); await taiTrangThai(false); xong && xong(j); } catch (e) { bao(e.message); }
}
const hienMk = (ten, mk) => { $("nvMkMoi").hidden = false; $("nvMkMoi").innerHTML = `Mật khẩu của <b>${esc(ten)}</b>: <code style="user-select:all">${esc(mk)}</code> — chép gửi nhân viên ngay, trang này chỉ hiện một lần.`; };
$("nutThemNv").onclick = () => nvViec({ viec: "them", ten: $("nvTen").value }, (j) => { $("nvTen").value = ""; hienMk(j.ten, j.matKhau); });
$("chiaTuDong").onchange = () => nvViec({ viec: "chia", bat: $("chiaTuDong").checked }, () => bao($("chiaTuDong").checked ? "Đã bật tự chia" : "Đã tắt tự chia"));
$("dsNv").addEventListener("click", (e) => {
  const mk = e.target.dataset.nvMk, xoa = e.target.dataset.nvXoa;
  if (mk) nvViec({ viec: "doi-mk", id: mk }, (j) => hienMk(tenNv(mk), j.matKhau));
  if (xoa && confirm(`Xoá ${tenNv(xoa)}? Cuộc của người này về "Chưa giao".`)) nvViec({ viec: "xoa", id: xoa }, () => bao("Đã xoá"));
});
$("botImKhiGiao").onchange = () => nvViec({ viec: "bot-im", bat: $("botImKhiGiao").checked }, () => bao("Đã lưu"));
const phut = (g) => g == null ? "—" : g < 60 ? g + " giây" : g < 3600 ? Math.round(g / 60) + " phút" : (g / 3600).toFixed(1) + " giờ";
async function taiThongKe() {
  let k; try { k = await goi("/api/thong-ke?ngay=" + $("tkNgay").value); } catch { return; }
  const dong = k.nguoi.sort((a, b) => b.tin - a.tin).map((n) => { const nv = NV.find((x) => x.ten === n.ten), g = nv && k.theoNv[nv.id];
    return `<tr><td>👤 ${esc(n.ten)}</td><td class="so">${n.tin}</td><td class="so">${n.cuoc}</td><td class="so">${phut(n.traLoiTb)}</td><td class="so">${g ? g.xong + "/" + g.cuoc : "—"}</td></tr>`; }).join("");
  const the = THE.map((t) => `<span class="the-k" style="background:${esc(t.mau)}">${esc(t.ten)}: ${k.the[t.id] || 0}</span>`).join(" ");
  $("tkBang").innerHTML = `<table style="margin-top:8px"><thead><tr><th>Người trả lời</th><th class="so">Tin gửi</th><th class="so">Số khách</th><th class="so">Trả lời TB</th><th class="so">Xong/được giao</th></tr></thead>
    <tbody>${dong || `<tr><td colspan="5" class="mo">Chưa ai trả lời tay trong khoảng này.</td></tr>`}</tbody></table>
    <p class="mo" style="margin:8px 0 0">Khách đang chờ người trả lời: <b>${k.chuaTraLoi}</b> · Thẻ: ${the || "chưa có"}</p>
    <p class="mo" style="margin:4px 0 0;font-size:12px">"Trả lời TB" = từ tin khách đầu tiên chưa ai trả lời tay tới tin của người đó.</p>`;
}
$("tkNgay").onchange = taiThongKe;
document.querySelector('nav [data-trang="nhanvien"]').addEventListener("click", taiThongKe);
// ---- Khách hàng ----
const locKhach = () => `tim=${encodeURIComponent($("khTim").value.trim())}&the=${encodeURIComponent($("khThe").value)}&sdt=${$("khSdt").checked ? 1 : ""}`;
async function taiKhach() {
  const v = $("khThe").value;
  $("khThe").innerHTML = `<option value="">Mọi thẻ</option>` + THE.map((t) => `<option value="${esc(t.id)}">${esc(t.ten)}</option>`).join("");
  $("khThe").value = THE.some((t) => t.id === v) ? v : "";
  let k; try { k = await goi("/api/khach-hang?" + locKhach()); } catch (e) { return bao(e.message); }
  const tenKenh = { zalo: "Zalo", zalo2: "Zalo 2", zalo3: "Zalo 3", zalooa: "Zalo OA", oa: "Zalo OA", fb: "Fanpage", facebook: "Fanpage", telegram: "Telegram", web: "Website" };
  $("khDem").textContent = `${k.tong} khách` + (k.tong > k.ds.length ? ` · hiện ${k.ds.length} người gần nhất, Xuất CSV lấy đủ` : "");
  $("bangKhach").tBodies[0].innerHTML = k.ds.map((x) => `<tr ${x.coChat ? `data-khoa="${esc(x.khoa)}" title="Mở cuộc chat"` : ""}>
    <td>${esc(x.ten || "—")}</td><td style="white-space:nowrap">${esc(x.nho["SĐT"] || "")}</td><td>${esc(x.nho["Email"] || "")}</td>
    <td>${esc(x.nho["Địa chỉ"] || "")}</td><td>${theHtml(x.the)}</td><td>${esc(tenKenh[x.kenh] || x.kenh)}</td><td class="so">${gioNgan(x.luc)}</td></tr>`).join("")
    || `<tr><td colspan="7" class="mo">Chưa có khách khớp bộ lọc.</td></tr>`;
}
$("khTim").addEventListener("input", () => { clearTimeout(taiKhach.h); taiKhach.h = setTimeout(taiKhach, 250); });
$("khThe").onchange = taiKhach; $("khSdt").onchange = taiKhach;
$("khXuat").onclick = () => { location.href = "/api/khach-hang?csv=1&" + locKhach(); };
$("bangKhach").addEventListener("click", (e) => { const r = e.target.closest("[data-khoa]"); if (r) { moTrang("hopthu"); moCuoc(r.dataset.khoa); } });
// ---- Thẻ & câu mẫu ----
function dongThe(t = {}) { const tr = document.createElement("tr"); tr.dataset.id = t.id || "";
  tr.innerHTML = `<td style="width:46px"><input type="color" value="${esc(t.mau || "#1c7ed6")}" aria-label="Màu thẻ"></td><td><input value="${esc(t.ten || "")}" placeholder="Tên thẻ, vd. Khách VIP" maxlength="30" aria-label="Tên thẻ"></td><td><input data-tu value="${esc(t.tu || "")}" placeholder="Tự gắn khi khách nhắn: giá sỉ, đại lý" maxlength="300" aria-label="Từ khoá tự gắn thẻ"></td><td style="width:60px"><button class="nut nho" data-bo>Xoá</button></td>`;
  $("bangThe").append(tr); }
function dongMau(x = {}) { const tr = document.createElement("tr");
  tr.innerHTML = `<td style="width:120px"><input value="${esc(x.tat || "")}" placeholder="tên tắt" maxlength="20" aria-label="Tên tắt"></td><td><textarea style="min-height:44px" aria-label="Nội dung câu mẫu" placeholder="Nội dung chèn vào ô trả lời">${esc(x.chu || "")}</textarea></td><td style="width:60px"><button class="nut nho" data-bo>Xoá</button></td>`;
  $("bangMau").append(tr); }
function hienTheMau() { $("bangThe").innerHTML = ""; THE.forEach(dongThe); $("bangMau").innerHTML = ""; MAU.forEach(dongMau); }
$("themThe").onclick = () => dongThe(); $("themMau").onclick = () => dongMau();
for (const b of ["bangThe", "bangMau"]) $(b).addEventListener("click", (e) => { if (e.target.dataset.bo !== undefined) e.target.closest("tr").remove(); });
$("luuTheMau").onclick = async () => {
  const the = [...$("bangThe").rows].map((r) => ({ id: r.dataset.id, mau: r.querySelector("[type=color]").value, ten: r.querySelectorAll("input")[1].value, tu: r.querySelector("[data-tu]").value }));
  const mau = [...$("bangMau").rows].map((r) => ({ tat: r.querySelector("input").value, chu: r.querySelector("textarea").value }));
  try { await goi("/api/the-mau", { the, mau }); await taiTrangThai(false); hienTheMau(); bao("Đã lưu thẻ và câu mẫu"); } catch (e) { bao(e.message); }
};
$("nutDangXuat").onclick = async () => { try { await goi("/api/dang-xuat", {}); } catch {} location.reload(); };

// ---- Tên miền riêng ----
let hoiTM = null;
function hienTenMien(dienForm) {
  const tm = TT.tenMien || {}, goc = TT.webhook.goc;
  chip($("ttTM"), tm.ten ? "tên miền riêng" : goc ? "đường hầm tạm" : "chưa có");
  $("ttTM").classList.toggle("ok", !!tm.ten);
  if (dienForm) { $("tmBat").checked = !!tm.ten; $("tmTen").value = tm.ten || ""; $("tmKhung").hidden = !tm.ten; }
  $("tmGoiY").textContent = tm.tuDat
    ? `Tại nơi quản lý tên miền, thêm bản ghi A trỏ tên miền này về IP của VPS. Bot sẽ tự cài HTTPS (Caddy hoặc nginx + certbot) và mở cổng 80/443, mất khoảng 1–3 phút.`
    : `Máy này không tự cài HTTPS được. Hãy tự trỏ tên miền về http://127.0.0.1:${tm.cong || 8790} (Cloudflare Tunnel có tên, hoặc nginx/Caddy có sẵn) rồi bấm kiểm tra.`;
  if (tm.dangChay && !hoiTM) theoDoiTenMien();
}
$("tmBat").onchange = () => {
  $("tmKhung").hidden = !$("tmBat").checked;
  // Bỏ tích khi đang dùng tên miền nghĩa là quay về đường hầm.
  if (!$("tmBat").checked && TT?.tenMien?.ten && confirm("Bỏ tên miền riêng, quay lại đường hầm Cloudflare? Webhook ở Zalo OA / Facebook sẽ phải dán lại.")) guiTenMien("");
  else if (!$("tmBat").checked && TT?.tenMien?.ten) $("tmBat").checked = true, $("tmKhung").hidden = false;
};
function datTenMien() {
  const ten = $("tmTen").value.trim();
  if (!ten) { $("tmTen").focus(); return bao("Nhập tên miền"); }
  guiTenMien(ten);
}
async function guiTenMien(ten) {
  try {
    await goi("/api/ten-mien", { tenMien: ten });
    theoDoiTenMien();
  } catch (e) { bao(e.message); }
}
function theoDoiTenMien() {
  clearInterval(hoiTM);
  $("tmNut").disabled = true; $("tmBao").hidden = false; $("tmBao").className = "mo"; $("tmBao").textContent = "Đang kiểm tra…";
  let loiLienTiep = 0;
  hoiTM = setInterval(async () => {
    let v;
    // Bot có thể khởi động lại để đổi chỗ nghe — vài lượt lỗi liền nhau là bình thường.
    try { v = await goi("/api/ten-mien"); loiLienTiep = 0; } catch { if (++loiLienTiep > 20) { clearInterval(hoiTM); hoiTM = null; $("tmNut").disabled = false; } return; }
    $("tmNhatKy").hidden = !v.nhatKy; $("tmNhatKy").querySelector("pre").textContent = v.nhatKy;
    if (v.dangChay) return;
    clearInterval(hoiTM); hoiTM = null; $("tmNut").disabled = false;
    $("tmBao").className = v.ok ? "" : "canh-bao"; $("tmBao").textContent = v.bao;
    await taiTrangThai(true).catch(() => {});
    // Đổi sang tên miền: bot chỉ còn nghe trong máy, mở lại panel qua https://<tên miền>.
    if (v.ok && v.ten && location.hostname !== v.ten && location.hostname !== "127.0.0.1" && location.hostname !== "localhost") {
      $("tmBao").textContent += `\nChuyển sang https://${v.ten} sau 5 giây (đăng nhập lại)…`;
      setTimeout(() => location.href = `https://${v.ten}/`, 5000);
    }
  }, 2000);
}

async function batDau() {
  await taiTrangThai(true);
  hienMan(true);
  let tr = "hopthu"; try { tr = localStorage.getItem("kc-trang") || tr; } catch {}
  if (TOI.vai === "nv") tr = "hopthu";
  moTrang(tr);
  await taiDs();
  if (TOI.vai === "chu") taiHoc();
}
// Cập nhật mỗi 5 giây: tin mới, trạng thái kênh. Không ghi đè ô đang gõ.
setInterval(async () => {
  if ($("manChinh").classList.contains("an")) return;
  try { await taiTrangThai(false); if (CHON) await moCuoc(CHON, true); else await taiDs(); } catch {}
}, 5000);
batDau().catch(() => hienMan(false));
