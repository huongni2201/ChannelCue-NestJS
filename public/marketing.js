/* Marketing tools: rotating group posts, comment radar + leads, auto-bump, group hunting. */
const { state, $, api, esc, toast, modal, closeModal } = window.__app;

const TABS = ["mk-rotate", "mk-radar", "mk-leads", "mk-bump", "mk-groups"];
const fbAccounts = () => state.accounts.filter((a) => a.platform === "facebook");
const accName = (aid) => state.accounts.find((a) => a.id === aid)?.label || "tài khoản đã xoá";
const shotUrl = (p) => (p ? `/shots/${String(p).split("/").pop()}` : "");
const fmt = (iso) => (iso ? new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }) : "—");
const clock = (iso) => (iso ? new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "—");
const lines = (s) => String(s || "").split("\n").map((x) => x.trim()).filter(Boolean);
const stats = (items) => `<div class="mk-stats">${items.map(([label, value, tone]) => `<div class="card mk-stat ${tone || ""}"><div class="stat-label">${esc(label)}</div><div class="mk-num">${esc(String(value))}</div></div>`).join("")}</div>`;
const top = (desc, btn) => `<div class="cp-top"><p class="muted">${desc}</p>${btn || ""}</div>`;
const err = (root, e) => { root.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; };
const accSelect = (idAttr, val) => `<select id="${idAttr}">${fbAccounts().map((a) => `<option value="${a.id}" ${a.id === val ? "selected" : ""}>${esc(a.label)}</option>`).join("")}</select>`;
let current = "";
let pollTimer = null;

async function act(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg, "ok"); return r; } catch (e) { toast(e.message, "bad"); return null; }
}

function armDelete(btn) {
  if (btn.dataset.armed === "1") return true;
  btn.dataset.armed = "1"; btn.textContent = "Bấm lần nữa để xoá";
  setTimeout(() => { if (btn.isConnected) { btn.dataset.armed = ""; btn.textContent = "Xoá"; } }, 4000);
  return false;
}

/** Group picker shared by the rotation editor and keyword scan. Returns { picked, load } */
function groupPicker(m, accSel, initial = []) {
  const picked = new Map(initial.map((g) => [g.id, g]));
  let groups = [], meta = {};
  const box = $(".mk-gbox", m), q = $(".mk-gq", m), count = $(".mk-gc", m);
  const badge = (gid) => {
    const a = meta[gid]?.approval;
    return a === "required" ? `<em class="mk-tag warn" title="${esc(meta[gid].why || "")}">cần duyệt</em>` : a === "instant" ? `<em class="mk-tag ok">đăng ngay</em>` : "";
  };
  const draw = () => {
    const s = q.value.toLowerCase();
    count.textContent = picked.size ? `${picked.size} đã chọn` : "";
    box.innerHTML = groups.filter((g) => !s || g.name.toLowerCase().includes(s)).map((g) =>
      `<label class="ce-g"><input type="checkbox" data-g='${esc(JSON.stringify({ id: g.id, name: g.name }))}' ${picked.has(g.id) ? "checked" : ""}/>${g.picture ? `<img src="${esc(g.picture)}" alt=""/>` : ""}<span>${esc(g.name)}</span>${badge(g.id)}</label>`).join("") || `<span class="muted">Không có nhóm. Vào Tài khoản để tải danh sách nhóm.</span>`;
  };
  const load = async (fresh) => {
    box.innerHTML = `<span class="spin"></span> <span class="muted">đang đọc nhóm…</span>`;
    try {
      const base = `/api/accounts/${accSel.value}/groups`;
      let d = await api("GET", base + "?cached=1");
      if (fresh || !(d.groups || []).length) d = await api("GET", base);
      groups = d.groups || [];
      meta = await api("GET", `/api/mk/approvals/${accSel.value}`).catch(() => ({}));
      for (const g of picked.values()) if (!groups.some((x) => x.id === g.id)) groups.unshift(g);
    } catch (e) { groups = [...picked.values()]; box.innerHTML = `<span class="bad-t">${esc(e.message)}</span>`; return; }
    draw();
  };
  q.oninput = draw;
  box.onchange = (e) => {
    const g = e.target.dataset.g && JSON.parse(e.target.dataset.g);
    if (!g) return;
    e.target.checked ? picked.set(g.id, g) : picked.delete(g.id);
    count.textContent = picked.size ? `${picked.size} đã chọn` : "";
  };
  $(".mk-gall", m).onclick = () => { for (const g of groups) if (meta[g.id]?.approval !== "required") picked.set(g.id, { id: g.id, name: g.name }); draw(); };
  $(".mk-gnone", m).onclick = () => { picked.clear(); draw(); };
  const chk = $(".mk-gcheck", m);
  if (chk) chk.onclick = async () => {
    if (!picked.size) return toast("Chọn nhóm trước rồi bấm kiểm tra", "bad");
    await act(() => api("POST", "/api/mk/approvals", { accountId: accSel.value, groupIds: [...picked.keys()] }), `Đang kiểm ${picked.size} nhóm ngầm, mất khoảng ${Math.ceil(picked.size * 12 / 60)} phút. Mở lại trang này để xem nhãn.`);
  };
  accSel.addEventListener("change", () => { picked.clear(); load(); });
  return { picked, load, refresh: () => load(true) };
}

const groupField = (label, withCheck) => `<div class="field"><span>${label} <b class="mk-gc"></b></span>
  <div class="mk-grow"><input class="mk-gq" placeholder="Tìm nhóm…"/><button type="button" class="ghost sm mk-gall">Chọn hết (trừ nhóm cần duyệt)</button><button type="button" class="ghost sm mk-gnone">Bỏ chọn</button>${withCheck ? `<button type="button" class="ghost sm mk-gcheck">Kiểm tra nhóm cần duyệt</button>` : ""}</div>
  <div class="ce-groups mk-gbox"><span class="spin"></span></div></div>`;

/* ───────────────────────── 1. rotations ───────────────────────── */

const ROT_STATUS = { draft: ["Nháp", "s-draft"], running: ["Đang chạy", "s-publishing"], paused: ["Tạm dừng", "s-draft"], done: ["Xong", "s-published"] };
const RES_LABEL = { ok: "Đã đăng", pending: "Chờ duyệt", skipped: "Bỏ qua", failed: "Lỗi", dry: "Chạy thử", wait: "Chờ", warn: "Lưu ý", info: "", skip: "Bỏ qua" };
let rotView = "queue";

async function renderRotate(root) {
  let list;
  try { list = await api("GET", "/api/mk/rotations"); } catch (e) { return err(root, e); }
  const runningN = list.filter((r) => r.status === "running").length;
  const sum = (k) => list.reduce((n, r) => n + (r.stats?.[k] || 0), 0);
  root.innerHTML = `
    ${top("Đăng một bài vào nhiều nhóm, mỗi nhóm cách nhau ngẫu nhiên. Xoay vòng tối đa 4 phiên bản nội dung, tự bỏ qua nhóm phải chờ duyệt.", `<button class="primary sm" id="mk-rot-new">＋ Soạn bài đăng nhóm</button>`)}
    ${stats([["Đang chạy", runningN, runningN ? "info" : ""], ["Đã lên bài", sum("ok"), "ok"], ["Chờ duyệt / bỏ qua", `${sum("pending")} / ${sum("skipped")}`, sum("pending") ? "warn" : ""]])}
    <div class="seg mk-seg"><button data-v="queue" class="${rotView === "queue" ? "on" : ""}">Hàng đợi &amp; lịch</button><button data-v="history" class="${rotView === "history" ? "on" : ""}">Lịch sử</button></div>
    <div id="mk-rot-body"></div>`;
  const body = $("#mk-rot-body", root);
  if (rotView === "queue") {
    body.innerHTML = list.length ? `<div class="cp-list">${list.map(rotCard).join("")}</div>` : `<div class="empty big">Chưa có lượt đăng nào. Bấm “Soạn bài đăng nhóm” để bắt đầu.</div>`;
  } else {
    const rows = list.flatMap((r) => (r.history || []).filter((h) => h.group).map((h) => ({ ...h, name: r.name }))).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 300);
    body.innerHTML = rows.length ? `<div class="mk-table-wrap"><table class="mk-table"><thead><tr><th>Lúc</th><th>Lượt</th><th>Nhóm</th><th>Kết quả</th><th>Ghi chú</th></tr></thead><tbody>${rows.map((h) =>
      `<tr><td class="num">${fmt(h.at)}</td><td>${esc(h.name)}</td><td>${esc(h.group)}</td><td><span class="mk-res r-${h.status}">${esc(RES_LABEL[h.status] ?? h.status)}</span>${h.variant ? ` <span class="muted">· bản ${h.variant}</span>` : ""}</td><td>${h.url ? `<a href="${esc(h.url)}" target="_blank" rel="noopener">mở</a> ` : ""}${h.shot ? `<a href="${esc(shotUrl(h.shot))}" target="_blank">ảnh chụp</a> ` : ""}${esc(h.error || h.note || "")}</td></tr>`).join("")}</tbody></table></div>` : `<div class="empty big">Chưa có lịch sử.</div>`;
  }
  $("#mk-rot-new", root).onclick = () => rotEditor();
  root.onclick = async (e) => {
    const seg = e.target.closest(".mk-seg button");
    if (seg) { rotView = seg.dataset.v; return renderRotate(root); }
    const b = e.target.closest("[data-rot]");
    if (!b) return;
    const r = list.find((x) => x.id === b.dataset.id);
    const a = b.dataset.rot;
    if (a === "edit") return rotEditor(r);
    if (a === "copy") return rotEditor({ ...r, id: undefined, name: `${r.name} (bản sao)`, results: {} });
    if (a === "del") { if (!armDelete(b)) return; await act(() => api("DELETE", `/api/mk/rotations/${r.id}`), "Đã xoá"); }
    else await act(() => api("POST", `/api/mk/rotations/${r.id}/${a}`), { start: "Đã bắt đầu", pause: "Đã tạm dừng", reset: "Đã đặt lại", retry: "Đang chạy lại nhóm lỗi" }[a]);
    renderRotate(root);
  };
}

function rotCard(r) {
  const [label, cls] = ROT_STATUS[r.status] || [r.status, ""];
  const s = r.stats;
  const pct = s.total ? Math.round(((s.total - s.left) / s.total) * 100) : 0;
  const recent = (r.history || []).slice(0, 6);
  return `<article class="card cp-card">
    <header class="cp-h"><div class="grow"><h3>${esc(r.name)}</h3><div class="muted">${esc(accName(r.accountId))} · ${s.total} nhóm · ${r.variants.length} phiên bản${r.dryRun ? " · <b>chạy thử</b>" : ""}</div></div><span class="pill ${cls}">${label}</span></header>
    <div class="mk-bar" title="${pct}%"><i style="width:${pct}%"></i></div>
    <div class="mk-kv"><span>Đã đăng <b>${s.ok}</b></span><span>Chờ duyệt <b>${s.pending}</b></span><span>Bỏ qua <b>${s.skipped}</b></span><span>Lỗi <b>${s.failed}</b></span>${s.dry ? `<span>Chạy thử <b>${s.dry}</b></span>` : ""}<span>Còn <b>${s.left}</b></span></div>
    ${r.status === "running" ? `<div class="muted">Nhóm tiếp theo lúc <b>${clock(r.nextAt)}</b>${r.eta ? ` · dự kiến xong khoảng <b>${clock(r.eta)}</b>` : ""} · cách nhau ${r.gapMin}–${r.gapMax} giây</div>` : ""}
    ${recent.length ? `<div class="cp-hist">${recent.map((h) => `<div class="h h-${h.status === "ok" ? "ok" : h.status === "failed" ? "failed" : h.status === "dry" ? "dry" : ""}"><span>${esc(RES_LABEL[h.status] ?? h.status)}</span><span class="muted">${fmt(h.at)} ${esc(h.group || "")}</span>${h.error || h.note ? `<div class="hx">${esc(h.error || h.note)}</div>` : ""}${h.shot ? `<div class="hx"><a href="${esc(shotUrl(h.shot))}" target="_blank">xem ảnh chụp</a></div>` : ""}</div>`).join("")}</div>` : ""}
    <footer class="cp-f">
      ${r.status === "running" ? `<button class="sm" data-rot="pause" data-id="${r.id}">Tạm dừng</button>` : s.left ? `<button class="primary sm" data-rot="start" data-id="${r.id}">${r.status === "paused" ? "Chạy tiếp" : "Bắt đầu"}</button>` : `<button class="sm" data-rot="reset" data-id="${r.id}">Đăng lại từ đầu</button>`}
      ${s.failed && r.status !== "running" ? `<button class="sm" data-rot="retry" data-id="${r.id}">Chạy lại nhóm lỗi</button>` : ""}
      ${r.status !== "running" ? `<button class="ghost sm" data-rot="edit" data-id="${r.id}">Sửa</button>` : ""}
      <button class="ghost sm" data-rot="copy" data-id="${r.id}">Nhân bản</button>
      <div class="spacer"></div>
      <button class="ghost sm danger" data-rot="del" data-id="${r.id}">Xoá</button>
    </footer>
  </article>`;
}

function rotEditor(r) {
  const fbs = fbAccounts();
  if (!fbs.length) return toast("Cần thêm một tài khoản Facebook trước", "bad");
  const v = r || { name: "", accountId: fbs[0].id, groups: [], variants: [""], images: [], link: "", format: "status", background: 1, skipApproval: true, autoLike: true, firstComment: "", gapMin: 60, gapMax: 120, dryRun: false };
  const variants = [...v.variants, "", "", "", ""].slice(0, 4);
  const imgs = new Set(v.images || []);
  let fmt = v.format || (imgs.size ? ([...imgs].some((u) => /\.mp4$/i.test(u)) ? "video" : "photo") : v.link ? "link" : "status");
  let bgc = v.background || 1;
  const MR_FMT = [["status", "Chỉ chữ"], ["background", "Chữ nền màu"], ["link", "Chữ + link xem trước"], ["photo", "Chữ + ảnh"], ["video", "Chữ + video"]];
  const MR_BG = ["#5b2bd1", "#c4161c", "#1c1e21", "linear-gradient(135deg,#f5515f,#3b8bff)", "linear-gradient(135deg,#8e2de2,#ff2e8a)", "linear-gradient(135deg,#fbd72b,#f9484a)", "linear-gradient(135deg,#434343,#000)", "linear-gradient(135deg,#0f2b5b,#1e5fa8)"];
  const mediaTile = (u) => /\.mp4$/i.test(u) ? `<label class="ce-img"><input type="checkbox" value="${esc(u)}" checked/><video src="${esc(u)}" muted></video></label>` : `<label class="ce-img"><input type="checkbox" value="${esc(u)}" checked/><img src="${esc(u)}" alt=""/></label>`;
  const m = modal(`<div class="cp-ed">
    <h2>${r?.id ? "Sửa lượt đăng nhóm" : "Soạn bài đăng nhóm"}</h2>
    <div class="row2"><label class="field"><span>Tên lượt đăng</span><input id="mr-name" value="${esc(v.name)}" placeholder="VD: Sale cuối tuần"/></label>
    <label class="field"><span>Tài khoản đăng</span>${accSelect("mr-acc", v.accountId)}</label></div>
    ${groupField("Nhóm sẽ đăng", true)}
    <div class="field"><span>Loại bài</span><div class="fmt-row" id="mr-fmt">${MR_FMT.map(([k, n]) => `<button type="button" class="mr-chip${k === fmt ? " on" : ""}" data-f="${k}">${n}</button>`).join("")}</div>
      <div class="bg-pick mt" id="mr-bg"><span class="muted">Nền:</span>${MR_BG.map((c, i) => `<button type="button" class="bg-sw${i + 1 === bgc ? " on" : ""}" data-bg="${i + 1}" aria-label="Nền ${i + 1}" style="background:${c}"></button>`).join("")}<span class="muted">mỗi bản tối đa 130 ký tự, không kèm ảnh</span></div>
      <div class="note mt" id="mr-fnote" hidden></div></div>
    <div class="field"><span>Nội dung — tối đa 4 phiên bản, đăng xoay vòng. Dùng {chào|hi|xin chào} để đổi chữ mỗi lần.</span>
      <div class="seg" id="mr-vtabs">${variants.map((_, i) => `<button type="button" data-i="${i}" class="${i ? "" : "on"}">Bản ${i + 1}</button>`).join("")}</div>
      ${variants.map((t, i) => `<textarea class="mr-var" data-i="${i}" rows="7" ${i ? "hidden" : ""} placeholder="${i ? "Để trống nếu không cần" : "Nội dung bài đăng…"}">${esc(t)}</textarea>`).join("")}
      <div class="muted" id="mr-prev"></div>
    </div>
    <div class="field" id="mr-media-f"><span id="mr-media-l">Ảnh kèm bài <b id="mr-ic"></b></span><div class="ce-imgs" id="mr-imgs">${[...imgs].map(mediaTile).join("")}<label class="ce-img ce-up"><input type="file" id="mr-upf" accept="image/png,image/jpeg,image/webp" multiple hidden/><span id="mr-upl">＋<br/>Tải ảnh lên</span></label></div></div>
    <label class="field" id="mr-link-f"><span>Link sẽ hiện thẻ xem trước dưới bài</span><input id="mr-link" value="${esc(v.link)}" placeholder="https://…"/></label>
    <div class="row2"><label class="field"><span>Cách nhau ít nhất (giây)</span><input type="number" id="mr-gmin" min="30" value="${v.gapMin}"/></label><label class="field"><span>Nhiều nhất (giây)</span><input type="number" id="mr-gmax" min="30" value="${v.gapMax}"/></label></div>
    <div class="muted" id="mr-eta"></div>
    <label class="check"><input type="checkbox" id="mr-skip" ${v.skipApproval ? "checked" : ""}/> Bỏ qua nhóm phải chờ quản trị viên duyệt (máy tự nhớ sau lần đăng đầu)</label>
    <label class="check"><input type="checkbox" id="mr-like" ${v.autoLike ? "checked" : ""}/> Tự thích bài sau khi đăng</label>
    <label class="field"><span>Bình luận đầu tiên dưới bài (để trống = không bình luận)</span><input id="mr-fc" value="${esc(v.firstComment)}" placeholder="VD: {Inbox|Nhắn tin} mình để nhận báo giá nhé"/></label>
    <label class="field"><span>Bắt đầu lúc (để trống = ngay khi bấm Bắt đầu)</span><input type="datetime-local" id="mr-start" value="${esc(v.startAt || "")}"/></label>
    <div class="cp-f mt"><div class="spacer"></div><button class="ghost sm" id="mr-x">Huỷ</button><button class="sm" id="mr-save">Lưu nháp</button><button class="primary sm" id="mr-go">Lưu &amp; bắt đầu</button></div>
  </div>`);
  const accSel = $("#mr-acc", m);
  const gp = groupPicker(m, accSel, v.groups);
  gp.load();
  const updEta = () => {
    const n = gp.picked.size, a = +$("#mr-gmin", m).value || 60, b = Math.max(a, +$("#mr-gmax", m).value || 120);
    $("#mr-eta", m).textContent = n ? `${n} nhóm · ước tính xong sau khoảng ${Math.round((n * 45 + (n - 1) * (a + b) / 2) / 60)} phút (mỗi lượt mở trình duyệt mất ~45 giây).` : "";
    const filled = [...m.querySelectorAll(".mr-var")].filter((t) => t.value.trim()).length;
    $("#mr-prev", m).textContent = filled > 1 ? `${filled} phiên bản: nhóm 1 dùng bản 1, nhóm 2 dùng bản 2… rồi quay lại bản 1.` : "";
    $("#mr-ic", m).textContent = m.querySelectorAll("#mr-imgs .ce-img:not([hidden]) input:checked").length || "";
  };
  const applyFmt = () => {
    m.querySelectorAll("#mr-fmt [data-f]").forEach((b) => b.classList.toggle("on", b.dataset.f === fmt));
    $("#mr-bg", m).hidden = fmt !== "background";
    $("#mr-link-f", m).hidden = fmt !== "link";
    $("#mr-media-f", m).hidden = fmt !== "photo" && fmt !== "video";
    const vid = fmt === "video";
    $("#mr-media-l", m).firstChild.textContent = vid ? "Video kèm bài (1 video MP4, tối đa 45MB) " : "Ảnh kèm bài (tối đa 10) ";
    $("#mr-upf", m).accept = vid ? "video/mp4" : "image/png,image/jpeg,image/webp";
    $("#mr-upf", m).multiple = !vid;
    $("#mr-upl", m).innerHTML = vid ? "＋<br/>Tải video lên" : "＋<br/>Tải ảnh lên";
    m.querySelectorAll("#mr-imgs .ce-img:not(.ce-up)").forEach((t) => { t.hidden = /\.mp4$/i.test(t.querySelector("input").value) !== vid; });
    m.querySelectorAll(".mr-var").forEach((t) => { t.maxLength = fmt === "background" ? 130 : 63206; });
    checkFmt();
  };
  const checkFmt = () => {
    let msg = "";
    if (fmt === "background") {
      const long = [...m.querySelectorAll(".mr-var")].findIndex((t) => t.value.length > 130);
      if (long >= 0) msg = `Bản ${long + 1} dài quá 130 ký tự — Facebook sẽ bỏ nền màu.`;
      else msg = "Nhóm nào tắt nền màu thì lượt đó báo lỗi rõ, không đăng chữ trơn.";
    }
    $("#mr-fnote", m).hidden = !msg; $("#mr-fnote", m).textContent = msg;
  };
  $("#mr-fmt", m).onclick = (e) => { const b = e.target.closest("[data-f]"); if (b) { fmt = b.dataset.f; applyFmt(); } };
  $("#mr-bg", m).onclick = (e) => { const b = e.target.closest("[data-bg]"); if (!b) return; bgc = +b.dataset.bg; m.querySelectorAll("#mr-bg [data-bg]").forEach((x) => x.classList.toggle("on", x === b)); };
  m.addEventListener("input", checkFmt);
  applyFmt();
  m.addEventListener("input", updEta); m.addEventListener("change", updEta); setTimeout(updEta, 600);
  $("#mr-vtabs", m).onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    m.querySelectorAll("#mr-vtabs button").forEach((x) => x.classList.toggle("on", x === b));
    m.querySelectorAll(".mr-var").forEach((t) => { t.hidden = t.dataset.i !== b.dataset.i; });
  };
  $("#mr-upf", m).onchange = async (e) => {
    for (const f of [...e.target.files]) {
      const vid = f.type === "video/mp4";
      if (f.size > (vid ? 45e6 : 15e6)) { toast(`${f.name}: ${vid ? "video quá 45MB" : "ảnh quá 15MB"}`, "bad"); continue; }
      if (vid) m.querySelectorAll("#mr-imgs .ce-img:not(.ce-up) input").forEach((x) => { if (/\.mp4$/i.test(x.value)) x.checked = false; });
      const dataUrl = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = no; fr.readAsDataURL(f); });
      const res = await act(() => api("POST", "/api/media/upload", { dataUrl }));
      if (res?.url) e.target.closest(".ce-up").insertAdjacentHTML("beforebegin", mediaTile(res.url));
    }
    e.target.value = ""; updEta();
  };
  $("#mr-x", m).onclick = closeModal;
  const save = async (start) => {
    const body = {
      id: r?.id, name: $("#mr-name", m).value, accountId: accSel.value, groups: [...gp.picked.values()],
      variants: [...m.querySelectorAll(".mr-var")].map((t) => t.value),
      images: fmt === "photo" || fmt === "video" ? [...m.querySelectorAll("#mr-imgs .ce-img:not([hidden]) input:checked")].map((x) => x.value) : [],
      link: fmt === "link" ? $("#mr-link", m).value : "", format: fmt, background: bgc, gapMin: +$("#mr-gmin", m).value, gapMax: +$("#mr-gmax", m).value, skipApproval: $("#mr-skip", m).checked,
      autoLike: $("#mr-like", m).checked, firstComment: $("#mr-fc", m).value, startAt: $("#mr-start", m).value ? new Date($("#mr-start", m).value).toISOString() : "", dryRun: false,
    };
    const saved = await act(() => api("POST", "/api/mk/rotations", body));
    if (!saved) return;
    if (start) await act(() => api("POST", `/api/mk/rotations/${saved.id}/start`), "Đã bắt đầu đăng");
    else toast("Đã lưu", "ok");
    closeModal(); rotView = "queue"; refresh();
  };
  $("#mr-save", m).onclick = () => save(false);
  $("#mr-go", m).onclick = () => save(true);
}

/* ───────────────────────── 2. comment radar ───────────────────────── */

async function renderRadar(root) {
  let list;
  try { list = await api("GET", "/api/mk/radars"); } catch (e) { return err(root, e); }
  const active = list.filter((r) => r.active).length;
  const posts = list.reduce((n, r) => n + r.posts.length, 0);
  const fresh = list.reduce((n, r) => n + r.leadsNew, 0);
  root.innerHTML = `
    ${top("Theo dõi bình luận dưới bài của bạn. AI đọc bình luận mới, tách người hỏi mua thật khỏi người chào hàng chéo, viết sẵn câu trả lời. Mỗi lượt quét tốn credit AI theo số bình luận mới.", `<button class="primary sm" id="mk-rad-new">＋ Theo dõi bài mới</button>`)}
    ${stats([["Radar đang bật", active, active ? "info" : ""], ["Bài đang theo dõi", posts], ["Khách mới chưa xử lý", fresh, fresh ? "warn" : ""]])}
    ${list.length ? `<div class="cp-list">${list.map(radarCard).join("")}</div>` : `<div class="empty big">Chưa theo dõi bài nào. Dán link bài bạn đã đăng (bài bán hàng, bài livestream…) để AI lọc khách.</div>`}`;
  $("#mk-rad-new", root).onclick = () => radarEditor();
  root.onclick = async (e) => {
    const b = e.target.closest("[data-rad]");
    if (!b) return;
    const r = list.find((x) => x.id === b.dataset.id);
    const a = b.dataset.rad;
    if (a === "edit") return radarEditor(r);
    if (a === "leads") return window.__app.goto("mk-leads");
    if (a === "toggle") await act(() => api("POST", "/api/mk/radars", { ...r, active: !r.active }));
    if (a === "run") await act(() => api("POST", `/api/mk/radars/${r.id}/run`), "Đang quét ngầm, xong sẽ hiện ở Khách tiềm năng");
    if (a === "del") { if (!armDelete(b)) return; await act(() => api("DELETE", `/api/mk/radars/${r.id}`), "Đã xoá"); }
    renderRadar(root);
  };
}

function radarCard(r) {
  const last = (r.history || [])[0];
  return `<article class="card cp-card">
    <header class="cp-h"><div class="grow"><h3>${esc(r.name)}</h3><div class="muted">${esc(accName(r.accountId))} · ${(r.sources || []).length ? `${r.sources.length} trang (tự lấy ${r.latestN || 5} bài mới) · ` : ""}${r.posts.length} bài · quét mỗi ${r.intervalMin} phút · điểm từ ${r.minScore}</div></div><span class="pill ${r.active ? "s-published" : "s-draft"}">${r.active ? "Đang bật" : "Đang tắt"}</span></header>
    <div class="mk-kv"><span>Lần quét cuối <b>${fmt(r.lastRunAt)}</b></span><span>Đã đọc <b>${r.seenCount}</b> bình luận</span><span>Khách mới <b>${r.leadsNew}</b></span></div>
    ${last ? `<div class="muted">${esc(last.error || last.note || "")}${last.credits ? ` · ${last.credits} credit` : ""}</div>` : ""}
    <div class="mk-links">${r.posts.slice(0, 4).map((p) => `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title || p.url.replace(/^https?:\/\/(www\.)?facebook\.com\//, "").slice(0, 60))}</a>`).join("")}${r.posts.length > 4 ? `<span class="muted">+${r.posts.length - 4} bài</span>` : ""}</div>
    <footer class="cp-f"><button class="sm" data-rad="toggle" data-id="${r.id}">${r.active ? "Tắt" : "Bật"}</button><button class="sm" data-rad="run" data-id="${r.id}">Quét ngay</button>${r.leadsNew ? `<button class="primary sm" data-rad="leads" data-id="${r.id}">Xem ${r.leadsNew} khách</button>` : ""}<button class="ghost sm" data-rad="edit" data-id="${r.id}">Sửa</button><div class="spacer"></div><button class="ghost sm danger" data-rad="del" data-id="${r.id}">Xoá</button></footer>
  </article>`;
}

async function radarEditor(r) {
  const fbs = fbAccounts();
  if (!fbs.length) return toast("Cần thêm một tài khoản Facebook trước", "bad");
  const v = r || { name: "", accountId: fbs[0].id, posts: [], product: "", intervalMin: 15, minScore: 60, model: "", active: true };
  let models = [];
  try { models = ((await api("GET", "/api/revidapi")).models || []).filter((x) => x !== "codex-auto-review"); } catch {}
  const m = modal(`<div class="cp-ed">
    <h2>${r ? "Sửa radar" : "Theo dõi bình luận"}</h2>
    <div class="row2"><label class="field"><span>Tên</span><input id="ma-name" value="${esc(v.name)}" placeholder="VD: Bài sale tháng 11"/></label><label class="field"><span>Tài khoản đọc</span>${accSelect("ma-acc", v.accountId)}</label></div>
    <label class="field"><span>Theo dõi bài mới của trang cá nhân / fanpage (mỗi dòng một link trang, tối đa 5)</span><textarea id="ma-src" rows="2" placeholder="https://www.facebook.com/ten-fanpage\nhttps://www.facebook.com/profile.php?id=…">${esc((v.sources || []).join("\n"))}</textarea></label>
    <div class="row2"><label class="field"><span>Mỗi lượt lấy bao nhiêu bài mới nhất</span><input type="number" id="ma-n" min="1" max="20" value="${v.latestN || 5}"/></label><label class="field"><span>Đọc và trả lời dưới tên</span><select id="ma-as"><option value="">Trang cá nhân</option></select></label></div>
    <label class="field"><span>Hoặc dán link bài cụ thể (bài trong nhóm, trang cá nhân hay fanpage đều được; mỗi dòng một link, tối đa 30)</span><textarea id="ma-posts" rows="3" placeholder="https://www.facebook.com/groups/…/posts/…\nhttps://www.facebook.com/ten-fanpage/posts/…">${esc(v.posts.map((p) => p.url).join("\n"))}</textarea></label>
    <label class="field"><span>Bạn bán gì? (AI dựa vào đây để biết ai là khách)</span><textarea id="ma-prod" rows="3" placeholder="VD: Máy lọc nước gia đình, giá 3–8 triệu, giao toàn quốc">${esc(v.product)}</textarea></label>
    <div class="row2"><label class="field"><span>Quét lại mỗi (phút, tối thiểu 10)</span><input type="number" id="ma-int" min="10" value="${v.intervalMin}"/></label><label class="field"><span>Chỉ giữ khách có điểm từ</span><input type="number" id="ma-min" min="0" max="100" value="${v.minScore}"/></label></div>
    <label class="field"><span>Model AI</span><select id="ma-model"><option value="">Theo Trợ lý AI</option>${models.map((x) => `<option ${x === v.model ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label>
    <label class="check"><input type="checkbox" id="ma-act" ${v.active ? "checked" : ""}/> Bật tự quét theo lịch</label>
    <div class="muted">Số điện thoại khách để lại chỉ lưu trên máy này. Bình luận có số điện thoại luôn được giữ lại (điểm tối thiểu 70).</div>
    <div class="cp-f mt"><div class="spacer"></div><button class="ghost sm" id="ma-x">Huỷ</button><button class="primary sm" id="ma-save">Lưu</button></div>
  </div>`);
  $("#ma-x", m).onclick = closeModal;
  const loadAs = async () => {
    const sel = $("#ma-as", m);
    try {
      const d = await api("GET", `/api/accounts/${$("#ma-acc", m).value}/destinations?cached=1`);
      sel.innerHTML = `<option value="">${esc(d.profile?.name || "Trang cá nhân")} (cá nhân)</option>` + (d.pages || []).map((p) => `<option value="${esc(p.id)}" ${p.id === v.actAs ? "selected" : ""}>${esc(p.name)} (fanpage)</option>`).join("");
    } catch { sel.innerHTML = `<option value="">Trang cá nhân</option>`; }
  };
  $("#ma-acc", m).onchange = () => { v.actAs = ""; loadAs(); };
  loadAs();
  $("#ma-save", m).onclick = async () => {
    const old = new Map(v.posts.map((p) => [p.url, p]));
    const ok = await act(() => api("POST", "/api/mk/radars", { id: r?.id, name: $("#ma-name", m).value, accountId: $("#ma-acc", m).value, posts: lines($("#ma-posts", m).value).map((url) => old.get(url) || { url }), sources: lines($("#ma-src", m).value), latestN: +$("#ma-n", m).value, actAs: $("#ma-as", m).value, product: $("#ma-prod", m).value, intervalMin: +$("#ma-int", m).value, minScore: +$("#ma-min", m).value, model: $("#ma-model", m).value, active: $("#ma-act", m).checked }), "Đã lưu");
    if (ok) { closeModal(); refresh(); }
  };
}

/* ───────────────────────── 2b. leads ───────────────────────── */

let leadFilter = "new";
const LEAD_ST = { new: "Mới", saved: "Tiềm năng", sent: "Đã trả lời", skipped: "Bỏ qua" };

async function renderLeads(root) {
  let all;
  try { all = await api("GET", "/api/mk/leads"); } catch (e) { return err(root, e); }
  const n = (s) => all.filter((l) => l.status === s).length;
  const list = all.filter((l) => !leadFilter || l.status === leadFilter);
  root.innerHTML = `
    ${top("Người bình luận mà AI đánh giá là đang muốn mua. Sửa câu trả lời nếu cần rồi bấm Gửi — máy trả lời ngay dưới bình luận của họ.", `<button class="primary sm" id="mk-ld-radar">Quản lý radar</button>`)}
    ${stats([["Khách mới", n("new"), n("new") ? "warn" : ""], ["Đã lưu tiềm năng", n("saved"), "info"], ["Đã trả lời", n("sent"), "ok"]])}
    <div class="seg mk-seg">${[["new", "Mới"], ["saved", "Tiềm năng"], ["sent", "Đã trả lời"], ["skipped", "Bỏ qua"], ["", "Tất cả"]].map(([k, t]) => `<button data-f="${k}" class="${leadFilter === k ? "on" : ""}">${t} <span class="muted">${k ? n(k) : all.length}</span></button>`).join("")}</div>
    ${list.length ? `<div class="mk-leads">${list.map(leadCard).join("")}</div>` : `<div class="empty big">${leadFilter === "new" ? "Chưa có khách mới. Radar sẽ thêm khách ở đây sau mỗi lượt quét." : "Không có khách ở mục này."}</div>`}`;
  $("#mk-ld-radar", root).onclick = () => window.__app.goto("mk-radar");
  root.onclick = async (e) => {
    const f = e.target.closest("[data-f]");
    if (f) { leadFilter = f.dataset.f; return renderLeads(root); }
    const b = e.target.closest("[data-ld]");
    if (!b) return;
    const card = b.closest(".mk-lead");
    const lid = card.dataset.id;
    const reply = $("textarea", card)?.value;
    const a = b.dataset.ld;
    if (a === "copy") { const p = b.dataset.phone; try { await navigator.clipboard.writeText(p); toast("Đã chép số", "ok"); } catch { toast(p, "info"); } return; }
    if (a === "rewrite") {
      b.disabled = true; b.textContent = "Đang viết…";
      const l = await act(() => api("POST", `/api/mk/leads/${lid}/rewrite`));
      if (l) $("textarea", card).value = l.reply;
      b.disabled = false; b.textContent = "Viết lại"; return;
    }
    if (a === "send" || a === "dry") {
      await api("PATCH", `/api/mk/leads/${lid}`, { reply }).catch(() => {});
      await act(() => api("POST", `/api/mk/leads/${lid}/send`, { dryRun: a === "dry" }), a === "dry" ? "Đang chạy thử, mở lại sau ít phút để xem ảnh chụp" : "Đã đưa vào hàng gửi");
      return setTimeout(() => renderLeads(root), 800);
    }
    await act(() => api("PATCH", `/api/mk/leads/${lid}`, { status: a, reply }));
    renderLeads(root);
    window.__mkBadges?.();
  };
}

function leadCard(l) {
  // Lead đến từ hai nguồn: radar AI (có score/reason/radarName) và bộ quét group
  // của leads.js (chỉ có bài + tác giả). Thiếu điểm thì ẩn huy hiệu, đừng in "undefined".
  const hasScore = Number.isFinite(Number(l.score)) && l.score !== "" && l.score !== null;
  const score = hasScore ? Number(l.score) : 0;
  const tone = score >= 80 ? "ok" : score >= 60 ? "info" : "warn";
  const meta = [fmt(l.at), l.radarName].filter(Boolean).join(" · ");
  const reason = String(l.reason || "").trim();
  return `<article class="card mk-lead" data-id="${l.id}">
    <div class="mk-lead-h"><b>${esc(l.author || "Người dùng Facebook")}</b>${hasScore ? `<span class="mk-score ${tone}" title="Điểm khả năng mua">${score}</span>` : ""}<span class="muted">${meta}</span><span class="pill ${l.status === "sent" ? "s-published" : "s-draft"}">${LEAD_ST[l.status] || "Mới"}</span></div>
    <blockquote class="mk-quote">${esc(l.text)}</blockquote>
    <div class="mk-why">${reason ? `<span class="muted">AI:</span> ${esc(reason)} · ` : ""}${l.phone ? `<button class="ghost sm" data-ld="copy" data-phone="${esc(l.phone)}">☎ ${esc(l.phone)}</button> · ` : ""}<a href="${esc(l.commentUrl || l.postUrl)}" target="_blank" rel="noopener">mở bình luận</a></div>
    ${l.status !== "sent" ? `<textarea rows="2" placeholder="Câu trả lời…">${esc(l.reply)}</textarea>` : `<div class="muted">Đã trả lời lúc ${fmt(l.sentAt)}: ${esc(l.reply)}</div>`}
    ${l.error ? `<div class="alert err">${esc(l.error)}</div>` : ""}${l.lastDry?.shot ? `<div class="muted">Chạy thử ${fmt(l.lastDry.at)}: <a href="${esc(shotUrl(l.lastDry.shot))}" target="_blank">xem ảnh chụp</a></div>` : ""}
    ${l.status !== "sent" ? `<footer class="cp-f">${l.sending ? `<span class="muted"><span class="spin"></span> đang gửi…</span>` : `<button class="primary sm" data-ld="send" ${l.commentUrl ? "" : "disabled title=\"Bình luận không có link riêng\""}>Gửi</button>`}<button class="ghost sm" data-ld="rewrite">Viết lại</button>${l.status !== "saved" ? `<button class="ghost sm" data-ld="saved">Lưu tiềm năng</button>` : ""}<div class="spacer"></div>${l.status !== "skipped" ? `<button class="ghost sm" data-ld="skipped">Bỏ qua</button>` : `<button class="ghost sm" data-ld="new">Đưa về Mới</button>`}</footer>` : ""}
  </article>`;
}

/* ───────────────────────── 3. bumps ───────────────────────── */

async function renderBump(root) {
  let d;
  try { d = await api("GET", "/api/mk/bumps"); } catch (e) { return err(root, e); }
  const active = d.items.filter((b) => b.active);
  const next = active.flatMap((b) => b.times).sort().find((t) => t > new Date().toTimeString().slice(0, 5)) || active.flatMap((b) => b.times).sort()[0];
  root.innerHTML = `
    ${top("Tự bình luận vào bài của bạn theo giờ cố định để bài nổi lên đầu nhóm. Xoá bình luận úp lần trước để bài không bị rác.", `<button class="primary sm" id="mk-bp-new">＋ Thêm lịch úp</button>`)}
    ${stats([["Lịch đang bật", active.length, active.length ? "info" : ""], ["Lượt úp hôm nay", `${d.today} / ${d.cap}`, d.today >= d.cap ? "warn" : ""], ["Lượt kế tiếp", next || "—"]])}
    ${d.items.length ? `<div class="cp-list">${d.items.map(bumpCard).join("")}</div>` : `<div class="empty big">Chưa có lịch úp bài nào.</div>`}`;
  $("#mk-bp-new", root).onclick = () => bumpEditor(null, d.cap);
  root.onclick = async (e) => {
    const b = e.target.closest("[data-bp]");
    if (!b) return;
    const x = d.items.find((i) => i.id === b.dataset.id);
    const a = b.dataset.bp;
    if (a === "edit") return bumpEditor(x, d.cap);
    if (a === "toggle") await act(() => api("POST", "/api/mk/bumps", { ...x, active: !x.active }));
    if (a === "run") await act(() => api("POST", `/api/mk/bumps/${x.id}/run`), "Đang úp bài");
    if (a === "del") { if (!armDelete(b)) return; await act(() => api("DELETE", `/api/mk/bumps/${x.id}`), "Đã xoá"); }
    renderBump(root);
  };
}

function bumpCard(b) {
  const recent = (b.history || []).slice(0, 5);
  return `<article class="card cp-card">
    <header class="cp-h"><div class="grow"><h3>${esc(b.label)}</h3><div class="muted">${esc(accName(b.accountId))} · ${b.comments.length} mẫu bình luận${b.deleteOld ? " · xoá bình luận cũ" : ""}${b.dryRun ? " · <b>chạy thử</b>" : ""}</div></div><span class="pill ${b.active ? "s-published" : "s-draft"}">${b.active ? "Đang bật" : "Đang tắt"}</span></header>
    <div class="cp-kw">${b.times.map((t) => `<span class="tag">${t}</span>`).join("")}</div>
    <a class="muted mk-ell" href="${esc(b.postUrl)}" target="_blank" rel="noopener">${esc(b.postUrl)}</a>
    ${recent.length ? `<div class="cp-hist">${recent.map((h) => `<div class="h h-${h.status}"><span>${esc({ ok: "Đã úp", dry: "Chạy thử", failed: "Lỗi", skip: "Bỏ qua" }[h.status] || h.status)}</span><span class="muted">${fmt(h.at)}${h.slot ? ` · ${esc(h.slot)}` : ""}${h.deleted ? " · đã xoá bình luận cũ" : h.foundOld && h.status === "dry" ? " · thấy bình luận cũ" : ""}</span><div class="hx">${esc(h.error || h.note || h.text || "")}${h.shot ? ` <a href="${esc(shotUrl(h.shot))}" target="_blank">ảnh chụp</a>` : ""}</div></div>`).join("")}</div>` : ""}
    <footer class="cp-f"><button class="sm" data-bp="toggle" data-id="${b.id}">${b.active ? "Tắt" : "Bật"}</button><button class="sm" data-bp="run" data-id="${b.id}">Úp ngay</button><button class="ghost sm" data-bp="edit" data-id="${b.id}">Sửa</button><div class="spacer"></div><button class="ghost sm danger" data-bp="del" data-id="${b.id}">Xoá</button></footer>
  </article>`;
}

function bumpEditor(b, cap) {
  const fbs = fbAccounts();
  if (!fbs.length) return toast("Cần thêm một tài khoản Facebook trước", "bad");
  const v = b || { label: "", accountId: fbs[0].id, postUrl: "", times: ["08:30", "12:15", "20:30"], comments: ["Up", "{Còn hàng|Vẫn còn} nhé mọi người", "Ai cần {inbox|nhắn} mình nha"], deleteOld: true, active: true, dryRun: false };
  const m = modal(`<div class="cp-ed">
    <h2>${b ? "Sửa lịch úp" : "Lịch úp bài"}</h2>
    <div class="row2"><label class="field"><span>Tên gợi nhớ</span><input id="mb-label" value="${esc(v.label)}" placeholder="VD: Bài bán máy lọc nước"/></label><label class="field"><span>Tài khoản</span>${accSelect("mb-acc", v.accountId)}</label></div>
    <label class="field"><span>Link bài của bạn</span><input id="mb-url" value="${esc(v.postUrl)}" placeholder="https://www.facebook.com/groups/…/posts/…"/></label>
    <label class="field"><span>Giờ úp (mỗi dòng một giờ, dạng 08:30)</span><textarea id="mb-times" rows="3">${esc(v.times.join("\n"))}</textarea></label>
    <label class="field"><span>Mẫu bình luận úp (mỗi dòng một mẫu, xoay vòng, dùng {a|b} để đổi chữ)</span><textarea id="mb-cm" rows="4">${esc(v.comments.join("\n"))}</textarea></label>
    <label class="check"><input type="checkbox" id="mb-del" ${v.deleteOld ? "checked" : ""}/> Xoá bình luận úp lần trước rồi mới úp mới</label>
    <label class="field"><span>Giới hạn chung mọi lịch: tối đa lượt úp mỗi ngày</span><input type="number" id="mb-cap" min="1" max="200" value="${cap}"/></label>
    <label class="check"><input type="checkbox" id="mb-act" ${v.active ? "checked" : ""}/> Bật tự úp theo giờ</label>
    <div class="cp-f mt"><div class="spacer"></div><button class="ghost sm" id="mb-x">Huỷ</button><button class="primary sm" id="mb-save">Lưu</button></div>
  </div>`);
  $("#mb-x", m).onclick = closeModal;
  $("#mb-save", m).onclick = async () => {
    if (!$("#mb-url", m).value.trim()) return toast("Dán link bài cần úp trước", "bad");
    if (!lines($("#mb-times", m).value).length) return toast("Thêm ít nhất một giờ úp, ví dụ 08:30", "bad");
    const ok = await act(() => api("POST", "/api/mk/bumps", { id: b?.id, label: $("#mb-label", m).value, accountId: $("#mb-acc", m).value, postUrl: $("#mb-url", m).value, times: lines($("#mb-times", m).value), comments: lines($("#mb-cm", m).value), deleteOld: $("#mb-del", m).checked, dryRun: false, active: $("#mb-act", m).checked, bumpDailyCap: +$("#mb-cap", m).value }), "Đã lưu");
    if (ok) { closeModal(); refresh(); }
  };
}

/* ───────────────────────── 4. group hunting ───────────────────────── */

let gsView = "search";

const JOIN_TAG = { joined: ["ok", "đã tham gia"], pending: ["warn", "chờ admin duyệt"], questions: ["warn", "cần trả lời câu hỏi"], queued: ["", "đang xin vào…"], failed: ["bad", "lỗi"], open: ["", "có nút tham gia (thử)"] };
const canJoin = (g) => !g.joined && !["pending", "queued", "joined"].includes(g.joinState);
function groupCard(g, accId) {
  const st = g.joined ? "joined" : g.joinState;
  const [cls, label] = JOIN_TAG[st] || ["", "chưa tham gia"];
  return `<div class="mk-group" data-gid="${esc(g.id)}">
    <div class="mk-group-h">${canJoin(g) ? `<input type="checkbox" class="gj-pick" data-gid="${esc(g.id)}" data-url="${esc(g.url)}" aria-label="Chọn nhóm"/>` : ""}<a href="${esc(g.url)}" target="_blank" rel="noopener"><b>${esc(g.name)}</b></a></div>
    <span class="muted">${esc(g.meta || "")}</span>
    <div class="mk-group-f"><em class="mk-tag ${cls}" ${g.joinError ? `title="${esc(g.joinError)}"` : ""}>${label}</em>${g.approval === "required" ? `<em class="mk-tag warn">bài cần duyệt</em>` : ""}
    ${canJoin(g) ? `<button class="sm gj-one" data-acc="${esc(accId)}" data-gid="${esc(g.id)}" data-url="${esc(g.url)}">Tham gia</button>` : ""}</div>
    ${g.joinError ? `<div class="muted mk-err">${esc(g.joinError)}</div>` : ""}
  </div>`;
}
async function joinGroups(root, accountId, groups) {
  if (await act(() => api("POST", "/api/mk/groups/join", { accountId, groups }), `Đã xếp lịch xin vào ${groups.length} nhóm, chạy ngầm`)) renderGroups(root);
}


async function renderGroups(root) {
  let jobs;
  try { jobs = await api("GET", "/api/mk/groupscans"); } catch (e) { return err(root, e); }
  const fbs = fbAccounts();
  const searches = jobs.filter((j) => j.kind === "search"), scans = jobs.filter((j) => j.kind === "scan");
  const hits = scans.reduce((n, j) => n + j.items.length, 0);
  root.innerHTML = `
    ${top("Tìm nhóm mới theo từ khoá, hoặc đọc bài mới trong các nhóm bạn đã vào để bắt người đang hỏi mua (“cần mua”, “báo giá”…).", "")}
    ${stats([["Lượt tìm nhóm", searches.length], ["Nhóm tìm được", searches.reduce((n, j) => n + j.items.length, 0)], ["Bài khớp từ khoá", hits, hits ? "warn" : ""]])}
    <div class="seg mk-seg"><button data-v="search" class="${gsView === "search" ? "on" : ""}">Săn nhóm</button><button data-v="scan" class="${gsView === "scan" ? "on" : ""}">Quét bài theo từ khoá</button><button data-v="ext" class="${gsView === "ext" ? "on" : ""}">Chạy bằng Chrome</button></div>
    <div class="card mk-form" id="mk-gs-form"></div>
    <div id="mk-gs-res"></div>`;
  const form = $("#mk-gs-form", root);
  if (gsView === "ext") {
    root.querySelector(".mk-seg").onclick = (e) => { const b = e.target.closest("button"); if (b) { gsView = b.dataset.v; renderGroups(root); } };
    return renderExt(root, form, $("#mk-gs-res", root));
  }
  if (!fbs.length) form.innerHTML = `<div class="muted">Cần thêm một tài khoản Facebook trước.</div>`;
  else if (gsView === "search") {
    form.innerHTML = `<div class="mk-grow"><label class="field grow"><span>Từ khoá nhóm</span><input id="gs-q" placeholder="VD: mua bán đồ cũ Hà Nội"/></label><label class="field"><span>Tài khoản</span>${accSelect("gs-acc")}</label><button class="primary sm" id="gs-go">Tìm nhóm</button></div>`;
    $("#gs-go", form).onclick = async () => { if (await act(() => api("POST", "/api/mk/groupsearch", { accountId: $("#gs-acc", form).value, q: $("#gs-q", form).value }), "Đang tìm, mất khoảng 30–60 giây")) renderGroups(root); };
    $("#gs-q", form).onkeydown = (e) => { if (e.key === "Enter") $("#gs-go", form).click(); };
  } else {
    form.innerHTML = `<div class="row2"><label class="field"><span>Tài khoản</span>${accSelect("gk-acc")}</label><label class="field"><span>Từ khoá (mỗi dòng một từ, không phân biệt dấu)</span><textarea id="gk-kw" rows="2">cần mua\nbáo giá\nai bán</textarea></label></div>${groupField("Nhóm sẽ quét (tối đa 20)", false)}<div class="cp-f"><div class="spacer"></div><button class="primary sm" id="gk-go">Quét bài</button></div>`;
    const gp = groupPicker(form, $("#gk-acc", form), []);
    gp.load();
    $("#gk-go", form).onclick = async () => { if (await act(() => api("POST", "/api/mk/keywordscan", { accountId: $("#gk-acc", form).value, groups: [...gp.picked.values()], keywords: lines($("#gk-kw", form).value) }), "Đang quét ngầm, mỗi nhóm mất khoảng 30 giây")) renderGroups(root); };
  }
  const res = $("#mk-gs-res", root);
  const mine = gsView === "search" ? searches : scans;
  res.innerHTML = mine.slice(0, 8).map((j) => `<section class="card mk-job">
    <div class="mk-lead-h"><b>${esc(j.q)}</b><span class="muted">${fmt(j.at)} · ${esc(accName(j.accountId))}${j.groups ? ` · ${j.groups.length} nhóm` : ""}</span>${j.status === "running" ? `<span class="pill s-publishing"><span class="spin"></span> đang chạy${j.groups ? ` ${j.progress}/${j.groups.length}` : ""}</span>` : j.status === "failed" ? `<span class="pill bad">lỗi</span>` : `<span class="pill s-published">${j.items.length} kết quả</span>`}</div>
    ${j.error ? `<div class="alert err">${esc(j.error)}</div>` : ""}${(j.errors || []).length ? `<div class="muted">${j.errors.map(esc).join("<br/>")}</div>` : ""}
    ${j.kind === "search" ? (j.items.length ? `${j.items.some(canJoin) ? `<div class="mk-join-bar"><label><input type="checkbox" class="gj-all"/> Chọn tất cả nhóm chưa vào</label><span class="muted">Mỗi tài khoản tối đa 10 nhóm/ngày, cách nhau ~1 phút</span><button class="sm primary gj-many" data-acc="${esc(j.accountId)}" disabled>Tham gia nhóm đã chọn</button></div>` : ""}<div class="mk-groups">${j.items.map((g) => groupCard(g, j.accountId)).join("")}</div>` : "")
      : (j.items.length ? `<div class="mk-table-wrap"><table class="mk-table"><thead><tr><th>Nhóm</th><th>Người đăng</th><th>Nội dung</th><th>Từ khớp</th><th></th></tr></thead><tbody>${j.items.map((p) => `<tr><td>${esc(p.group)}</td><td>${esc(p.author || "")}${p.phone ? `<div class="muted">☎ ${esc(p.phone)}</div>` : ""}</td><td class="mk-txt">${esc(p.text)}</td><td>${p.hit.map((h) => `<span class="tag">${esc(h)}</span>`).join(" ")}</td><td><a href="${esc(p.url)}" target="_blank" rel="noopener">mở bài</a></td></tr>`).join("")}</tbody></table></div>` : (j.status === "done" ? `<div class="muted">Không có bài nào khớp.</div>` : ""))}
  </section>`).join("");
  root.querySelector(".mk-seg").onclick = (e) => { const b = e.target.closest("button"); if (b) { gsView = b.dataset.v; renderGroups(root); } };
  res.onclick = (e) => {
    const one = e.target.closest(".gj-one");
    if (one) { one.disabled = true; return joinGroups(root, one.dataset.acc, [{ id: one.dataset.gid, url: one.dataset.url }]); }
    const many = e.target.closest(".gj-many");
    if (many) {
      const sec = many.closest(".mk-job");
      const picked = [...sec.querySelectorAll(".gj-pick:checked")].map((x) => ({ id: x.dataset.gid, url: x.dataset.url }));
      if (picked.length) { many.disabled = true; joinGroups(root, many.dataset.acc, picked); }
    }
  };
  res.onchange = (e) => {
    const sec = e.target.closest(".mk-job");
    if (!sec) return;
    if (e.target.matches(".gj-all")) sec.querySelectorAll(".gj-pick").forEach((x) => (x.checked = e.target.checked));
    const n = sec.querySelectorAll(".gj-pick:checked").length;
    const btn = sec.querySelector(".gj-many");
    if (btn) { btn.disabled = !n; btn.textContent = n ? `Tham gia ${n} nhóm đã chọn` : "Tham gia nhóm đã chọn"; }
  };
  return jobs.some((j) => j.status === "running");
}

/* ───────── Chạy bằng Chrome: giao việc cho extension (phiên Facebook đang đăng nhập) ───────── */

const EXT_LABEL = { feed: "Quét nhóm lấy khách", comments: "Quét bình luận bài", groups: "Lấy nhóm đã tham gia", bump: "Úp bài" };
const EXT_ST = { pending: ["s-draft", "chờ extension"], dispatched: ["s-publishing", "đang chạy"], done: ["s-published", "xong"], failed: ["bad", "lỗi"] };
let extAction = "feed";

function extSummary(t) {
  const r = t.result || {};
  if (t.status !== "done" && t.status !== "failed") return "";
  if (r.ok === false) return `<span class="bad-t">${esc(r.error || "lỗi")}</span>`;
  if (t.action === "feed") return `Đọc ${r.scanned ?? 0} bài, giữ ${r.kept ?? 0}, có SĐT ${r.withPhone ?? 0}${r.pushed?.created != null ? ` · thêm ${r.pushed.created} khách` : ""}`;
  if (t.action === "comments") return `Đọc ${r.count ?? 0} bình luận · ${(r.leads || []).length} khách có SĐT`;
  if (t.action === "groups") return `Lấy được ${r.count ?? (r.groups || []).length} nhóm, đã lưu vào danh sách nhóm của tài khoản`;
  if (t.action === "bump") return r.sent ? "Đã bình luận úp bài" : esc(r.reason || r.note || "Không gửi được bình luận");
  return "";
}

async function renderExt(root, form, res) {
  let data;
  try { data = await api("GET", "/api/extension/run"); } catch (e) { return err(form, e); }
  const conn = data.connection || {};
  const fbs = fbAccounts();
  const fields = {
    feed: `<label class="field grow"><span>Nhóm</span><select id="ex-group"><option value="">đang đọc nhóm…</option></select><input id="ex-group-other" placeholder="Dán link nhóm" hidden/></label><label class="field grow"><span>Từ khoá giữ lại (cách nhau dấu phẩy, bỏ trống = lấy hết)</span><input id="ex-kw" placeholder="cần mua, báo giá"/></label><label class="field"><span>Số bài</span><input id="ex-max" type="number" min="5" max="100" value="30"/></label><label class="field"><span><input type="checkbox" id="ex-phone"/> Chỉ giữ bài có SĐT</span></label>`,
    comments: `<label class="field grow"><span>Link bài viết</span><input id="ex-url" placeholder="https://www.facebook.com/…/posts/…"/></label><label class="field"><span>Số bình luận</span><input id="ex-max" type="number" min="10" max="300" value="60"/></label>`,
    groups: `<div class="muted grow">Extension mở trang “Nhóm của bạn” trên Chrome và lưu toàn bộ nhóm vào tài khoản đã chọn, để dùng ở Đăng nhóm, Quét bài và Chiến dịch.</div>`,
    bump: `<label class="field grow"><span>Link bài cần úp</span><input id="ex-url" placeholder="https://www.facebook.com/groups/…/posts/…"/></label><label class="field grow"><span>Nội dung bình luận (dùng {a|b|c} để mỗi lần một kiểu chữ)</span><input id="ex-msg" placeholder="{Up|Lên|Đẩy} bài giúp mình {ạ|nhé}"/></label>`,
  };
  form.innerHTML = `
    <div class="mk-lead-h"><b>Extension trên Chrome</b><span class="pill ${conn.connected ? "s-published" : "bad"}">${conn.connected ? "đang kết nối" : "chưa kết nối"}</span><span class="muted">${conn.connected ? "Việc chạy ngay trong Chrome, bằng tài khoản Facebook đang đăng nhập ở đó." : "Mở Chrome có cài tiện ích tương thích với ChannelCue và đăng nhập Facebook. Việc giao lúc này sẽ chờ tối đa 30 phút."}</span></div>
    <div class="seg mk-seg ex-seg">${Object.entries(EXT_LABEL).map(([k, v]) => `<button data-a="${k}" class="${extAction === k ? "on" : ""}">${v}</button>`).join("")}</div>
    <div class="mk-grow">${fields[extAction]}${fbs.length ? `<label class="field"><span>Tài khoản ${extAction === "groups" ? "lưu nhóm" : "(ghi chú)"}</span>${accSelect("ex-acc")}</label>` : ""}<button class="primary sm" id="ex-go">Giao cho extension</button></div>`;
  form.querySelector(".ex-seg").onclick = (e) => { const b = e.target.closest("button"); if (b) { extAction = b.dataset.a; renderExt(root, form, res); } };
  const v = (sel) => form.querySelector(sel)?.value ?? "";
  const gSel = form.querySelector("#ex-group"), gOther = form.querySelector("#ex-group-other");
  const fillExGroups = async (fresh) => {
    if (!gSel) return;
    const acc = v("#ex-acc");
    if (!acc) { gSel.innerHTML = `<option value="__other">Dán link nhóm…</option>`; gOther.hidden = false; return; }
    gSel.innerHTML = `<option value="">đang đọc nhóm…</option>`;
    let groups = [];
    try {
      const base = `/api/accounts/${acc}/groups`;
      let d = await api("GET", base + "?cached=1");
      if (fresh || !(d.groups || []).length) d = await api("GET", base);
      groups = d.groups || [];
    } catch {}
    gSel.innerHTML = `<option value="">— Chọn nhóm (${groups.length}) —</option>` + groups.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join("")
      + `<option value="__other">Nhóm khác: dán link…</option><option value="__reload">↻ Tải lại danh sách nhóm</option>`;
    gOther.hidden = true;
  };
  if (gSel) {
    gSel.onchange = () => { if (gSel.value === "__reload") return fillExGroups(true); gOther.hidden = gSel.value !== "__other"; if (!gOther.hidden) gOther.focus(); };
    const accEl = form.querySelector("#ex-acc"); if (accEl) accEl.addEventListener("change", () => fillExGroups());
    fillExGroups();
  }
  const groupVal = () => { const x = gSel?.value || ""; if (x !== "__other") return x; const raw = gOther.value.trim(); const m = raw.match(/groups\/([^/?#]+)/); return m ? m[1] : raw; };
  $("#ex-go", form).onclick = async () => {
    if (extAction === "feed" && !groupVal()) return toast("Chọn một nhóm trước đã", "bad");
    const options = extAction === "feed" ? { groupId: groupVal(), keywords: v("#ex-kw"), maxPosts: v("#ex-max"), requirePhone: !!form.querySelector("#ex-phone")?.checked }
      : extAction === "comments" ? { url: v("#ex-url"), maxComments: v("#ex-max") }
      : extAction === "bump" ? { url: v("#ex-url"), message: v("#ex-msg") } : {};
    const r = await act(() => api("POST", "/api/extension/run", { action: extAction, accountId: v("#ex-acc") || null, options }));
    if (r) { toast(r.note || "Đã giao cho extension", r.note ? "" : "ok"); renderExt(root, form, res); }
  };
  const tasks = data.tasks || [];
  res.innerHTML = tasks.length ? `<section class="card mk-job"><div class="mk-table-wrap"><table class="mk-table"><thead><tr><th>Lúc</th><th>Việc</th><th>Trạng thái</th><th>Kết quả</th></tr></thead><tbody>${tasks.map((t) => {
    const [cls, lb] = EXT_ST[t.status] || EXT_ST.pending;
    const target = t.options?.url || t.options?.groupId || "";
    return `<tr><td class="num">${fmt(t.createdAt)}</td><td>${esc(EXT_LABEL[t.action] || t.action)}${target ? `<div class="muted mk-txt">${esc(target)}</div>` : ""}</td><td><span class="pill ${cls}">${lb}</span></td><td>${extSummary(t)}</td></tr>`;
  }).join("")}</tbody></table></div></section>` : `<div class="empty big">Chưa giao việc nào cho extension.</div>`;
  return tasks.some((t) => t.status === "pending" || t.status === "dispatched");
}

/* ───────────────────────── wiring ───────────────────────── */

const RENDER = { "mk-rotate": renderRotate, "mk-radar": renderRadar, "mk-leads": renderLeads, "mk-bump": renderBump, "mk-groups": renderGroups };

async function refresh() {
  if (!current) return;
  const root = $(`#${current}-root`);
  if (!root || document.querySelector("#modal-host.open")) return;
  await RENDER[current](root);
  window.__mkBadges?.();
}

async function badges() {
  try {
    const b = await api("GET", "/api/mk/badges");
    for (const [k, n] of Object.entries(b)) { const el = $(`#badge-mk-${k}`); if (el) { el.textContent = n; el.hidden = !n; } }
  } catch {}
}
window.__mkBadges = badges;

window.__marketing = {
  onTab(tab) {
    clearInterval(pollTimer);
    current = TABS.includes(tab) ? tab : "";
    if (!current) return;
    refresh();
    // Keep progress live while a tab is open (skipped while a dialog is open or a reply is being typed).
    pollTimer = setInterval(() => { if (!document.activeElement?.matches("textarea, input")) refresh(); }, 20_000);
  },
};
badges();
setInterval(badges, 60_000);
