/* Keyword comment campaigns. */
const { state, $, api, esc, toast, modal, closeModal, avatar } = window.__app;

const HOW_LABEL = { live: " · <b>bình luận thật</b>", queue: " · <b>AI soạn, chờ bạn duyệt</b>", dry: " · chạy thử (chỉ gõ, không gửi)" };
const H_LABEL = { ok: "Đã bình luận", dry: "Chạy thử", queued: "Chờ duyệt", failed: "Lỗi", scan: "Đã quét", skip: "Bỏ qua" };
let list = [];

async function render() {
  const root = $("#cp-root");
  if (!root) return;
  try { list = await api("GET", "/api/campaigns"); } catch (e) { root.innerHTML = `<div class="alert bad">${esc(e.message)}</div>`; return; }
  root.innerHTML = `
    <div class="cp-top">
      <p class="muted">Tự đọc bài mới trong nhóm, bài nào có từ khoá thì vào bình luận. Mỗi bài chỉ bình luận một lần, có giới hạn mỗi ngày.</p>
      <button class="primary sm" id="cp-new">＋ Chiến dịch mới</button>
    </div>
    ${list.length ? "" : `<div class="empty big">Chưa có chiến dịch nào.</div>`}
    <div class="cp-list">${list.map(card).join("")}</div>
    <div id="cp-guard" class="muted" style="margin-top:12px"></div>`;
  api("GET", "/api/guard").then((g) => {
    const el = $("#cp-guard", root); if (!el) return;
    el.innerHTML = `Giới hạn chung mỗi tài khoản: ${g.caps.hourly} lượt/giờ, ${g.caps.daily} lượt/24 giờ (đổi trong Cài đặt).` +
      g.accounts.filter((a) => a.last24h || a.blockedUntil).map((a) => `<div>${esc(a.label || a.id)}: ${a.last24h}/${g.caps.daily} lượt 24 giờ qua${a.blockedUntil && Date.parse(a.blockedUntil) > Date.now() ? ` · <b>đang nghỉ tới ${new Date(a.blockedUntil).toLocaleString("vi-VN")}</b> <button class="ghost sm" data-unblock="${esc(a.id)}">Cho chạy lại</button>` : ""}</div>`).join("");
  }).catch(() => {});
  $("#cp-new", root).onclick = () => openEditor();
  root.onclick = async (e) => {
    const u = e.target.closest("[data-unblock]");
    if (u) { try { await api("POST", `/api/guard/${u.dataset.unblock}/unblock`); toast("Đã cho tài khoản chạy lại", "ok"); render(); } catch (err) { toast(err.message, "bad"); } return; }
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const c = list.find((x) => x.id === b.dataset.id);
    const act = b.dataset.act;
    try {
      if (act === "edit") return openEditor(c);
      if (act === "run") { await api("POST", `/api/campaigns/${c.id}/run`); toast("Đã đưa vào hàng chờ, chạy ngầm vài phút", "ok"); }
      if (act === "toggle") await api("PATCH", `/api/campaigns/${c.id}`, { active: !c.active });
      if (act === "del") {
        if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Bấm lần nữa"; return; }
        await api("DELETE", `/api/campaigns/${c.id}`);
      }
      render();
    } catch (err) { toast(err.message, "bad"); }
  };
}

function card(c) {
  const acc = state.accounts.find((a) => a.id === c.accountId);
  const today = new Date().toDateString();
  const okToday = (c.history || []).filter((h) => h.status === "ok" && new Date(h.at).toDateString() === today).length;
  return `<article class="card cp-card">
    <header class="cp-h">
      ${acc ? avatar(acc) : ""}
      <div><h3>${esc(c.name)}</h3><div class="muted">${c.groups.length} nhóm · mỗi ${c.intervalMin} phút · hôm nay ${okToday}/${c.dailyLimit}${c.reaction ? " · kèm thả cảm xúc" : ""}${HOW_LABEL[c.how] || ""}${c.aiMode ? " · AI viết bình luận" : ""}</div></div>
      <div class="spacer"></div>
      <span class="pill ${c.running ? "s-publishing" : c.active ? "s-published" : "s-draft"}">${c.running ? "Đang chạy" : c.active ? "Đang bật" : "Đang tắt"}</span>
    </header>
    <div class="cp-kw">${c.keywords.length ? c.keywords.map((k) => `<span class="tag">${esc(k)}</span>`).join("") : `<span class="muted">Mọi bài (không lọc từ khoá)</span>`}</div>
    <div class="cp-hist">${(c.history || []).slice(0, 6).map((h) => `<div class="h h-${h.status}"><span>${H_LABEL[h.status] || h.status}</span>
      <span class="muted">${new Date(h.at).toLocaleString("vi-VN")} · ${esc(h.group || "")}</span>
      <span class="hx">${esc(h.error || h.note || h.text || "")}${h.url ? ` <a href="${esc(h.url)}" target="_blank">mở bài</a>` : ""}</span></div>`).join("") || `<div class="muted">Chưa chạy lần nào.</div>`}</div>
    <footer class="cp-f">
      <button class="sm" data-act="toggle" data-id="${c.id}">${c.active ? "Tắt" : "Bật"}</button>
      <button class="sm" data-act="run" data-id="${c.id}">Chạy ngay</button>
      <button class="ghost sm" data-act="edit" data-id="${c.id}">Sửa</button>
      <div class="spacer"></div>
      <button class="ghost sm danger" data-act="del" data-id="${c.id}">Xoá</button>
    </footer>
  </article>`;
}

async function openEditor(c, preset = {}) {
  const fbs = state.accounts.filter((a) => a.platform === "facebook");
  if (!fbs.length) return toast("Cần thêm một kênh Facebook trước", "bad");
  const v = c || { name: "", accountId: fbs[0].id, groups: [], keywords: [], comments: [], intervalMin: 480, dailyLimit: 10, active: false, dryRun: false, aiMode: true, aiPrompt: "", ...preset };
  let modelList = [];
  try { modelList = ((await api("GET", "/api/revidapi")).modelList || []).filter((m) => m.id !== "codex-auto-review"); } catch {}
  let defPrompt = "", studioImgs = [];
  try { defPrompt = (await api("GET", "/api/campaign-prompt")).prompt; } catch {}
  try { studioImgs = (await api("GET", "/api/studio")).filter((j) => j.kind === "image" && j.status === "done" && j.url); } catch {}
  const actSet = new Set(v.actAs?.length ? v.actAs : [""]);
  const imgSet = new Set(v.images || []);
  const picked = new Map(v.groups.map((g) => [g.id, g]));
  const m = modal(`<div class="cp-ed">
    <h2>${c ? "Sửa chiến dịch" : "Chiến dịch mới"}</h2>
    <label class="field"><span>Tên</span><input id="ce-name" value="${esc(v.name)}" placeholder="VD: Bình luận bài hỏi mua API" /></label>
    <label class="field"><span>Tài khoản</span><select id="ce-acc">${fbs.map((a) => `<option value="${a.id}" ${a.id === v.accountId ? "selected" : ""}>${esc(a.label)}</option>`).join("")}</select></label>
    <div class="field"><span>Bình luận với tư cách (chọn nhiều = mỗi bình luận lấy ngẫu nhiên một danh tính, như WF n8n)</span><div class="ce-ids" id="ce-ids"><span class="spin"></span></div></div>
    <div class="field"><span>Nhóm <b id="ce-gc"></b> <span class="muted" id="ce-gfrom"></span></span><input id="ce-gq" placeholder="Tìm nhóm…" /><div class="ce-groups" id="ce-groups"><span class="spin"></span></div></div>
    <label class="field"><span>Từ khoá (mỗi dòng một từ, để trống = mọi bài; không phân biệt dấu)</span><textarea id="ce-kw" rows="3">${esc(v.keywords.join("\n"))}</textarea></label>
    <label class="check"><input type="checkbox" id="ce-ai" ${v.aiMode ? "checked" : ""}/> AI đọc bài rồi viết bình luận riêng cho từng bài (trừ credit RevidAPI mỗi bình luận)</label>
    <div id="ce-ai-box">
      <label class="field"><span>Model</span><select id="ce-model"><option value="">Theo Trợ lý AI</option>${modelList.map((m) => `<option value="${esc(m.id)}" ${m.id === v.model ? "selected" : ""}>${esc(m.free ? `${m.name || m.id} — miễn phí` : `${m.name || m.id} — ~${m.creditsTurn ?? "?"} credit`)}</option>`).join("")}</select></label>
      <label class="field"><span>Hướng dẫn cho AI (để trống = mẫu có sẵn: bình luận tự nhiên + nhắc revidapi(.)com)</span><textarea id="ce-prompt" rows="10">${esc(v.aiPrompt || defPrompt)}</textarea></label>
      <div class="muted">AI đọc chữ của bài + mô tả ảnh trong bài. 8 bình luận gần nhất được gửi kèm để không lặp; trùng ý quá 60% thì viết lại một lần.</div>
    </div>
    <label class="field" id="ce-cm-box"><span>Nội dung bình luận (mỗi dòng một mẫu, dùng {chào|hi} để xoay vòng chữ)</span><textarea id="ce-cm" rows="4">${esc(v.comments.join("\n"))}</textarea></label>
    <div class="field"><span>Bình luận kèm ảnh <b id="ce-ic"></b> — chọn ảnh đã tạo ở Trợ lý AI đăng bài</span>
      <div class="ce-imgs" id="ce-imgs">${[...new Set([...(v.images || []), ...studioImgs.map((j) => j.url)])].map((u) => `<label class="ce-img"><input type="checkbox" value="${esc(u)}" ${imgSet.has(u) ? "checked" : ""}/><img src="${esc(u)}" alt=""/></label>`).join("")}<label class="ce-img ce-up" title="Tải ảnh từ máy lên"><input type="file" id="ce-upf" accept="image/png,image/jpeg,image/webp" multiple hidden/><span>＋<br/>Tải ảnh lên</span></label></div>
      <label class="field"><span>Tỉ lệ bình luận có ảnh: <b id="ce-rv">${v.imageRate || 0}%</b> (còn lại là bình luận chữ)</span><input type="range" id="ce-rate" min="0" max="100" step="10" value="${v.imageRate || 0}"/></label>
    </div>
    <div class="row2">
      <label class="field"><span>Quét lại mỗi (phút, tối thiểu 10)</span><input type="number" id="ce-int" min="10" value="${v.intervalMin}" /></label>
      <label class="field"><span>Tối đa bình luận/ngày</span><input type="number" id="ce-lim" min="1" max="50" value="${v.dailyLimit}" /></label>
    </div>
    <label class="field"><span>Thả cảm xúc kèm theo</span><select id="ce-react">${[["", "Không"], ["like", "👍 Thích"], ["love", "❤️ Yêu thích"], ["care", "🥰 Thương thương"], ["haha", "😆 Haha"], ["wow", "😮 Wow"]].map(([k, t]) => `<option value="${k}" ${(v.reaction || "") === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>
    <label class="check"><input type="checkbox" id="ce-act" ${v.active ? "checked" : ""}/> Bật tự chạy theo lịch</label>
    <div class="cp-f mt"><div class="spacer"></div><button class="ghost sm" id="ce-x">Huỷ</button><button class="primary sm" id="ce-save">Lưu</button></div>
  </div>`);
  let groups = [];
  const drawGroups = () => {
    const q = $("#ce-gq", m).value.toLowerCase();
    $("#ce-gc", m).textContent = picked.size ? `(${picked.size} đã chọn)` : "";
    $("#ce-groups", m).innerHTML = groups.filter((g) => !q || g.name.toLowerCase().includes(q)).map((g) =>
      `<label class="ce-g"><input type="checkbox" data-g='${esc(JSON.stringify({ id: g.id, name: g.name }))}' ${picked.has(g.id) ? "checked" : ""}/>${g.picture ? `<img src="${esc(g.picture)}" alt=""/>` : ""}<span>${esc(g.name)}</span></label>`).join("") || `<span class="muted">Không có nhóm</span>`;
  };
  let ids = [];
  const firstId = () => ids.find((x) => actSet.has(x.id));
  const drawIds = () => {
    $("#ce-ids", m).innerHTML = ids.map((x) => `<label class="ce-g"><input type="checkbox" data-id="${esc(x.id)}" ${actSet.has(x.id) ? "checked" : ""}/>${x.picture ? `<img src="${esc(x.picture)}" alt=""/>` : ""}<span>${esc(x.name)}${x.id ? "" : " (trang cá nhân)"}</span></label>`).join("");
  };
  const loadGroups = async (fresh) => {
    $("#ce-groups", m).innerHTML = `<span class="spin"></span> <span class="muted">đang đọc nhóm…</span>`;
    const who = firstId() || ids[0] || { id: "", name: "" };
    $("#ce-gfrom", m).textContent = `· nhóm mà ${who.name || "tài khoản"} đã tham gia`;
    const base = `/api/accounts/${$("#ce-acc", m).value}/groups?actAs=${encodeURIComponent(who.id)}`;
    let err = "";
    try {
      let d = await api("GET", base + "&cached=1");
      if (fresh || !(d.groups || []).length) d = await api("GET", base);
      groups = d.groups || [];
    } catch (e) { groups = []; err = e.message; }
    drawGroups();
    if (err) $("#ce-groups", m).innerHTML = `<span class="bad-t">Không đọc được nhóm của ${esc(who.name)}: ${esc(err)}</span>`;
  };
  const loadIds = async () => {
    try {
      const d = await api("GET", `/api/accounts/${$("#ce-acc", m).value}/destinations?cached=1`);
      ids = [{ id: "", name: d.profile?.name || "Trang cá nhân", picture: d.profile?.picture }, ...(d.pages || [])];
    } catch { ids = [{ id: "", name: "Trang cá nhân" }]; }
    drawIds(); loadGroups();
  };
  $("#ce-ids", m).onchange = (e) => {
    const k = e.target.dataset.id; if (k === undefined) return;
    const before = firstId()?.id;
    e.target.checked ? actSet.add(k) : actSet.delete(k);
    if (!actSet.size) { actSet.add(k); e.target.checked = true; return toast("Cần ít nhất một danh tính", "bad"); }
    if (firstId()?.id !== before) { picked.clear(); loadGroups(); }
  };
  const imgSync = () => { $("#ce-ic", m).textContent = imgSet.size ? `(${imgSet.size} ảnh)` : ""; $("#ce-rv", m).textContent = $("#ce-rate", m).value + "%"; };
  const autoRate = () => { if (imgSet.size && +$("#ce-rate", m).value === 0) { $("#ce-rate", m).value = 50; toast("Đã đặt tỉ lệ bình luận có ảnh 50% — kéo thanh để đổi", "info"); } };
  $("#ce-imgs", m).onchange = async (e) => {
    if (e.target.id === "ce-upf") {
      for (const f of [...e.target.files]) {
        if (f.size > 15e6) { toast(`${f.name}: ảnh quá 15MB`, "bad"); continue; }
        try {
          const dataUrl = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
          const { url } = await api("POST", "/api/media/upload", { dataUrl });
          imgSet.add(url);
          e.target.closest(".ce-up").insertAdjacentHTML("beforebegin", `<label class="ce-img"><input type="checkbox" value="${esc(url)}" checked/><img src="${esc(url)}" alt=""/></label>`);
        } catch (err) { toast(err.message, "bad"); }
      }
      e.target.value = ""; autoRate(); return imgSync();
    }
    e.target.checked ? imgSet.add(e.target.value) : imgSet.delete(e.target.value); autoRate(); imgSync();
  };
  $("#ce-rate", m).oninput = imgSync; imgSync();
  $("#ce-acc", m).onchange = () => { picked.clear(); actSet.clear(); actSet.add(""); loadIds(); };
  $("#ce-gq", m).oninput = drawGroups;
  $("#ce-groups", m).onchange = (e) => { const g = JSON.parse(e.target.dataset.g); e.target.checked ? picked.set(g.id, g) : picked.delete(g.id); drawGroups(); };
  const aiSync = () => { const on = $("#ce-ai", m).checked; $("#ce-ai-box", m).hidden = !on; $("#ce-cm-box", m).hidden = on; };
  $("#ce-ai", m).onchange = aiSync; aiSync();
  $("#ce-x", m).onclick = closeModal;
  $("#ce-save", m).onclick = async () => {
    const body = {
      name: $("#ce-name", m).value, accountId: $("#ce-acc", m).value, groups: [...picked.values()],
      keywords: $("#ce-kw", m).value, comments: $("#ce-cm", m).value,
      intervalMin: +$("#ce-int", m).value, dailyLimit: +$("#ce-lim", m).value,
      aiMode: $("#ce-ai", m).checked, aiPrompt: $("#ce-prompt", m).value, model: $("#ce-model", m).value,
      actAs: ids.filter((x) => actSet.has(x.id)).map((x) => x.id), images: [...imgSet], imageRate: +$("#ce-rate", m).value,
      dryRun: false, confirmLive: true, reaction: $("#ce-react", m).value, active: $("#ce-act", m).checked,
    };
    try {
      if (c) await api("PATCH", `/api/campaigns/${c.id}`, body); else await api("POST", "/api/campaigns", body);
      toast("Đã lưu chiến dịch", "ok"); closeModal(); render();
    } catch (err) { toast(err.message, "bad"); }
  };
  loadIds();
}

window.__campaigns = { onTab(tab) { if (tab === "campaigns") render(); }, openEditor };
setInterval(() => { if ($(".tab[data-tab='campaigns']")?.classList.contains("active") && !$("#modal-host.open")) render(); }, 10000);
