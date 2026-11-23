/* Javis gộp vào Social: Bộ não, Chatbot, Viết content, Kỹ năng, Remarketing. AI chỉ đi qua revidapi.com/v1 (phía server). */
const { $, api, esc, toast } = window.__app;
const time = (t) => (t ? new Date(t).toLocaleString("vi-VN") : "—");
let B = null;
const chatLog = [];
let rmSel = new Set();
let rmTimer = null;

async function loadBrain() { B = await api("GET", "/api/brain"); return B; }
const skillOpts = (sel) => B.skills.map((s) => `<option value="${s.id}" ${s.id === sel ? "selected" : ""}>${esc(s.name)}</option>`).join("");

/* ------------------------------- Bộ não ------------------------------- */
async function renderBrain() {
  await loadBrain();
  const r = await api("GET", "/api/revidapi").catch(() => null);
  const ms = (r?.modelList || []).filter((m) => m.id !== "codex-auto-review");
  if (!ms.length) ms.push({ id: "", name: "(chưa đọc được danh mục model)" });
  if (B.model && !ms.some((m) => m.id === B.model)) ms.unshift({ id: B.model, name: B.model, unknown: true });
  const mLbl = (m) => m.unknown ? `${m.id} (không còn trong danh mục)` : m.free ? `${m.name || m.id} — miễn phí` : `${m.name || m.id} — ~${m.creditsTurn ?? "?"} credit`;
  $("#jv-brain").innerHTML = `
    <div class="card jv-row"><div><strong>RevidAPI</strong> <span class="pill ${r?.hasKey ? "ok" : "bad"}">${r?.hasKey ? "đã kết nối" : "chưa có key"}</span>
      <div class="muted">Cổng: ${esc(r?.base || "—")} · key lấy từ: ${esc(r?.keySource || "—")} · số dư: <b>${r?.balance != null ? Number(r.balance).toLocaleString("vi-VN") + " credit" : "—"}</b> · model: <select id="jv-model">${ms.map((m) => `<option value="${esc(m.id)}" ${m.id === B.model ? "selected" : ""}>${esc(mLbl(m))}</option>`).join("")}</select></div></div></div>
    <p class="muted">Mọi thứ ghi ở đây được đưa vào AI khi trả lời khách, viết content và nhắn remarketing. Thông tin thương hiệu chung sửa ở tab Trợ lý AI.</p>
    <div class="card"><h3>Thêm ghi nhớ</h3>
      <input id="jv-n-title" placeholder="Tiêu đề, ví dụ: Bảng giá khoá học">
      <textarea id="jv-n-content" rows="4" placeholder="Nội dung: giá, chính sách, câu hỏi thường gặp…"></textarea>
      <input type="hidden" id="jv-n-id"><button class="primary sm" data-act="note-save">Lưu ghi nhớ</button></div>
    <div class="jv-grid">${B.notes.map((n) => `<div class="card"><strong>${esc(n.title)}</strong><div class="muted">${time(n.at)}</div>
      <div class="jv-pre">${esc(n.content)}</div>
      <button class="sm" data-act="note-edit" data-id="${n.id}">Sửa</button> <button class="sm ghost" data-act="note-del" data-id="${n.id}">Xoá</button></div>`).join("") || `<div class="empty">Chưa có ghi nhớ nào. Thêm giá, chính sách, FAQ để AI trả lời đúng.</div>`}</div>`;
}

/* ------------------------------- Chatbot ------------------------------ */
async function renderChatbot() {
  await loadBrain();
  $("#jv-chatbot").innerHTML = `
    <div class="card"><h3>Cài đặt chatbot</h3>
      <label class="jv-check"><input type="checkbox" id="jv-cb-auto" ${B.chatbot.autoSuggest ? "checked" : ""}> Tự soạn gợi ý trả lời cho tin mới trong Hộp thư (vẫn chờ bạn bấm gửi)</label>
      <textarea id="jv-cb-persona" rows="2" placeholder="Giọng và cách xưng hô, ví dụ: xưng em, gọi anh/chị, thân thiện">${esc(B.chatbot.persona)}</textarea>
      <button class="primary sm" data-act="cb-save">Lưu</button></div>
    <div class="card"><h3>Chat thử với bot</h3><p class="muted">Bot trả lời dựa trên Bộ não (${B.notes.length} ghi nhớ). Mỗi câu tốn credit RevidAPI.</p>
      <div id="jv-chat" class="jv-chat">${chatLog.map((m) => `<div class="jv-msg ${m.role}">${esc(m.content)}</div>`).join("") || `<div class="muted">Gõ thử câu khách hay hỏi.</div>`}</div>
      <div class="jv-row"><input id="jv-chat-in" placeholder="Ví dụ: Khoá học giá bao nhiêu?"><button class="primary sm" data-act="chat-send">Gửi</button></div></div>`;
}

/* ----------------------------- Viết content ---------------------------- */
async function renderWrite() {
  await loadBrain();
  $("#jv-write").innerHTML = `
    <div class="card"><h3>Viết content</h3>
      <div class="jv-row"><select id="jv-w-skill">${skillOpts()}</select></div>
      <textarea id="jv-w-topic" rows="3" placeholder="Chủ đề, ví dụ: Ra mắt khoá học dựng video AI cho người mới"></textarea>
      <input id="jv-w-extra" placeholder="Yêu cầu thêm (không bắt buộc)">
      <button class="primary sm" data-act="write">✦ Viết bằng AI</button></div>
    <div id="jv-studio"></div>
    <div id="jv-w-list">${B.writes.map(writeCard).join("") || `<div class="empty">Chưa viết bài nào.</div>`}</div>`;
  await renderStudio();
}
const writeCard = (w) => `<div class="card"><div class="muted">${esc(w.skill)} · ${time(w.at)} · ${w.credits} credit</div><strong>${esc(w.topic)}</strong>
  <div class="jv-pre">${esc(w.text)}</div><button class="sm" data-act="copy" data-text="${esc(w.text)}">Chép</button> <button class="sm" data-act="to-post" data-text="${esc(w.text)}">Đăng bài${PICK.size ? ` kèm ${PICK.size} ảnh` : ""}</button></div>`;

/* -------------------------------- Kỹ năng ------------------------------ */
async function renderSkills() {
  await loadBrain();
  $("#jv-skills").innerHTML = `
    <div class="card"><h3>Tạo kỹ năng</h3><input type="hidden" id="jv-s-id">
      <input id="jv-s-name" placeholder="Tên kỹ năng"><input id="jv-s-desc" placeholder="Mô tả ngắn">
      <textarea id="jv-s-prompt" rows="3" placeholder="Hướng dẫn cho AI: viết gì, dài bao nhiêu, giọng thế nào"></textarea>
      <button class="primary sm" data-act="skill-save">Lưu kỹ năng</button></div>
    <div class="jv-grid">${B.skills.map((s) => `<div class="card"><strong>${esc(s.name)}</strong> ${s.builtin ? `<span class="pill">có sẵn</span>` : `<span class="pill info">của bạn</span>`}
      <div class="muted">${esc(s.desc || "")}</div><div class="jv-pre">${esc(s.prompt)}</div>
      <button class="sm" data-act="skill-use" data-id="${s.id}">Dùng để viết</button>
      ${s.builtin ? "" : `<button class="sm" data-act="skill-edit" data-id="${s.id}">Sửa</button> <button class="sm ghost" data-act="skill-del" data-id="${s.id}">Xoá</button>`}</div>`).join("")}</div>`;
}

/* ------------------------------ Remarketing ---------------------------- */
async function renderRm() {
  const days = $("#jv-rm-days")?.value ?? "0";
  const plat = $("#jv-rm-plat")?.value ?? "";
  const tpl = $("#jv-rm-tpl")?.value ?? "Chào {ten}, hôm trước mình có hỏi về \"{tin_cu}\". Bên em vẫn giữ thông tin cho mình, mình cần tư vấn thêm thì nhắn em nhé!";
  const [aud, runs] = await Promise.all([api("GET", `/api/remarketing/audience?days=${days}&platform=${plat}`), api("GET", "/api/remarketing/runs")]);
  rmSel = new Set([...rmSel].filter((k) => aud.some((c) => c.key === k)));
  $("#jv-rm").innerHTML = `
    <p class="muted">Nhắn lại khách đã từng nhắn tin hoặc bình luận. Gửi lần lượt, cách nhau khoảng 45 giây, tối đa 50 khách mỗi lượt, tính vào giới hạn bình luận/ngày.</p>
    <div class="card jv-row">
      <label>Im lặng ít nhất <input id="jv-rm-days" type="number" min="0" value="${esc(days)}" style="width:70px"> ngày</label>
      <select id="jv-rm-plat"><option value="">Mọi nền tảng</option><option value="zalo" ${plat === "zalo" ? "selected" : ""}>Zalo</option><option value="facebook" ${plat === "facebook" ? "selected" : ""}>Facebook</option></select>
      <button class="sm" data-act="rm-reload">Lọc</button></div>
    <div class="card"><h3>Khách (${aud.length}) · đã chọn <span id="jv-rm-n">${rmSel.size}</span></h3>
      <table class="jv-table"><thead><tr><th><input type="checkbox" data-act="rm-all"></th><th>Khách</th><th>Nền tảng</th><th>Tin cuối</th><th>Im lặng</th><th>Đã nhắn lại</th></tr></thead><tbody>
      ${aud.map((c) => `<tr><td><input type="checkbox" data-rm="${esc(c.key)}" ${rmSel.has(c.key) ? "checked" : ""}></td><td><b>${esc(c.name)}</b><div class="muted">${esc(c.account)}</div></td>
        <td>${c.platform === "zalo" ? "Zalo" : "Facebook"} · ${c.kind === "comment" ? "bình luận" : "tin nhắn"}</td><td>${esc(c.lastText.slice(0, 90))}</td><td>${c.idleDays} ngày</td><td>${time(c.lastRemarketAt)}</td></tr>`).join("") || `<tr><td colspan="6" class="empty">Không có khách nào im lặng từ ${esc(days)} ngày. Giảm số ngày hoặc bấm Làm mới ở Hộp thư.</td></tr>`}</tbody></table></div>
    <div class="card"><h3>Tin nhắn</h3><textarea id="jv-rm-tpl" rows="3">${esc(tpl)}</textarea>
      <div class="muted">Biến: {ten} = tên khách, {tin_cu} = tin cuối của khách.</div>
      <label class="jv-check"><input type="checkbox" id="jv-rm-ai"> Dùng AI viết riêng cho từng khách (tốn credit mỗi khách)</label>
      <div class="jv-row"><button class="sm" data-act="rm-preview">Xem trước</button><button class="primary sm" data-act="rm-send">Gửi cho khách đã chọn</button></div>
      <div id="jv-rm-pv"></div></div>
    <div class="card"><h3>Các lượt đã chạy</h3>${runs.map((r) => `<div class="jv-run"><b>${time(r.at)}</b> · <span class="pill ${r.status === "done" ? "ok" : r.status === "running" ? "info" : ""}">${r.status === "running" ? "đang gửi" : r.status === "done" ? "xong" : "đã dừng"}</span>
      gửi ${r.sent}/${r.total}, lỗi ${r.failed} ${r.status === "running" ? `<button class="sm ghost" data-act="rm-stop" data-id="${r.id}">Dừng</button>` : ""}
      ${r.log.filter((l) => !l.ok).slice(-3).map((l) => `<div class="err">${esc(l.name)}: ${esc(l.error)}</div>`).join("")}</div>`).join("") || `<div class="muted">Chưa chạy lượt nào.</div>`}</div>`;
}

/* -------------------------------- Sự kiện ------------------------------ */
const busy = async (b, fn) => { b.disabled = true; try { await fn(); } catch (e) { toast(e.message, "bad"); } finally { b.disabled = false; } };


/* -------------------------------- Studio ------------------------------- */
let CAT = null, stTimer = null, REF = "";
const PICK = new Set();
async function renderStudio() {
  CAT ||= await api("GET", "/api/studio/catalog").catch(() => ({ image: [], video: [] }));
  const jobs = await api("GET", "/api/studio");
  const kind = $("#jv-st-kind")?.value || "image";
  const keep = { p: $("#jv-st-prompt")?.value || "", m: $("#jv-st-model")?.value, ar: $("#jv-st-ar")?.value || (kind === "video" ? "9:16" : "1:1") };
  const models = kind === "video"
    ? CAT.video.flatMap((v) => v.options.map((o) => ({ v: `${v.id}|${o.duration}`, t: `${v.id} · ${o.duration}s · ${o.credits} credit`, c: o.credits }))).sort((a, b) => a.c - b.c)
    : CAT.image.map((m) => ({ v: m.id, t: `${m.id}${m.credits != null ? " · " + m.credits + " credit" : ""}`, c: m.credits ?? 999 })).sort((a, b) => a.c - b.c);
  $("#jv-studio").innerHTML = `
    <div class="card"><h3>Tạo ảnh / video AI</h3>
      <div class="jv-row"><select id="jv-st-kind"><option value="image" ${kind === "image" ? "selected" : ""}>Ảnh</option><option value="video" ${kind === "video" ? "selected" : ""}>Video</option></select>
        <select id="jv-st-model">${models.map((m) => `<option value="${esc(m.v)}" ${m.v === keep.m ? "selected" : ""}>${esc(m.t)}</option>`).join("")}</select>
        <select id="jv-st-ar">${["1:1", "9:16", "16:9", "4:5"].map((r) => `<option ${r === keep.ar ? "selected" : ""}>${r}</option>`).join("")}</select></div>
      <textarea id="jv-st-prompt" rows="3" placeholder="Mô tả, ví dụ: cốc cà phê sữa đá trên bàn gỗ, ánh nắng sáng, ảnh sản phẩm">${esc(keep.p)}</textarea>
      <div class="jv-row"><label class="sm jv-file">⬆ Tải ảnh mẫu lên<input type="file" id="jv-st-file" accept="image/*" hidden></label>
        <input id="jv-st-img" placeholder="hoặc dán link ảnh mẫu (không bắt buộc)" value="${esc(REF)}">
        ${REF ? `<img src="${esc(REF)}" class="jv-ref"><button class="sm ghost" data-act="st-unref">Bỏ ảnh mẫu</button>` : ""}</div>
      <div class="muted">${kind === "video" ? "Có ảnh mẫu = video chuyển động từ ảnh đó." : "Có ảnh mẫu = AI sửa/biến tấu từ ảnh đó."}</div>
      <div class="jv-row"><button class="primary sm" data-act="st-go">✦ Tạo</button></div> <span class="muted">Trừ credit RevidAPI theo giá ghi cạnh model.</span></div>
    <div class="jv-grid">${jobs.map((j) => `<div class="card"><div class="muted">${j.kind === "video" ? "Video" : "Ảnh"} · ${esc(j.model || "")} · ${time(j.createdAt)}</div>
      ${j.status === "done" ? (j.kind === "video" ? `<video src="${esc(j.url)}" controls style="width:100%"></video>` : `<img src="${esc(j.url)}" style="width:100%;border-radius:8px">`) : j.status === "error" ? `<div class="pill bad">lỗi</div><div class="muted">${esc(j.error)}</div>` : `<div class="pill">đang tạo…</div>`}
      <div class="jv-pre">${esc(j.prompt)}</div>
      ${j.status === "done" ? `<a class="sm" href="${esc(j.url)}" download>Tải về</a> ${j.kind !== "video" ? `<button class="sm" data-act="st-ref" data-id="${esc(j.mediaId)}">Dùng làm ảnh mẫu</button> <button class="sm primary" data-act="st-post" data-url="${esc(j.url)}">Đăng bài với ảnh này</button> <label class="jv-check"><input type="checkbox" data-pick="${esc(j.url)}" ${PICK.has(j.url) ? "checked" : ""}> chọn</label> ` : ""}` : ""}${j.status !== "running" ? `<button class="sm ghost" data-act="st-del" data-id="${j.id}">Xoá</button>` : ""}</div>`).join("") || `<div class="empty">Chưa tạo gì.</div>`}</div>`;
  clearInterval(stTimer);
  if (jobs.some((j) => j.status === "running")) stTimer = setInterval(() => { if (document.activeElement?.closest("#jv-studio textarea, #jv-studio input")) return; renderStudio().catch(() => {}); }, 8000);
}

/* ------------------------------- Tích hợp ------------------------------ */
const EV_NAME = { "inbox.new": "Có tin nhắn/bình luận mới", "remarketing.sent": "Đã gửi remarketing", "studio.done": "Tạo ảnh/video xong" };
async function renderHooks() {
  const { events, hooks } = await api("GET", "/api/hooks");
  $("#jv-hooks").innerHTML = `
    <p class="muted">Gửi sự kiện sang n8n, Zapier, Google Sheet… bằng một lệnh POST JSON tới địa chỉ bạn nhập.</p>
    <div class="card"><h3>Thêm webhook</h3><input id="jv-h-url" placeholder="https://n8n.cua-ban.com/webhook/...">
      <div class="jv-row">${events.map((e) => `<label><input type="checkbox" class="jv-h-ev" value="${e}" checked> ${EV_NAME[e] || e}</label>`).join("")}</div>
      <button class="primary sm" data-act="h-save">Lưu webhook</button></div>
    ${hooks.map((h) => `<div class="card jv-row"><div><strong>${esc(h.url)}</strong><div class="muted">${h.events.map((e) => EV_NAME[e] || e).join(" · ")} · lần gần nhất: ${h.lastAt ? time(h.lastAt) + " → " + esc(String(h.lastStatus)) : "chưa gửi"}</div></div>
      <button class="sm" data-act="h-test" data-id="${h.id}">Gửi thử</button> <button class="sm ghost" data-act="h-del" data-id="${h.id}">Xoá</button></div>`).join("") || `<div class="empty">Chưa có webhook nào.</div>`}`;
}

async function toMedia(urls) {
  return Promise.all(urls.map(async (u) => { const bl = await (await fetch(u)).blob(); const dataUrl = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(bl); }); return { name: u.split("/").pop(), type: bl.type, dataUrl }; }));
}
async function onClick(e) {
  const pk = e.target.closest("[data-pick]");
  if (pk) { pk.checked ? PICK.add(pk.dataset.pick) : PICK.delete(pk.dataset.pick); document.querySelectorAll('#jv-w-list [data-act="to-post"]').forEach((x) => x.textContent = PICK.size ? `Đăng bài kèm ${PICK.size} ảnh` : "Đăng bài"); return; }
  const rm = e.target.closest("[data-rm]");
  if (rm) { rm.checked ? rmSel.add(rm.dataset.rm) : rmSel.delete(rm.dataset.rm); $("#jv-rm-n").textContent = rmSel.size; return; }
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const a = b.dataset.act, x = b.dataset.id;
  if (a === "rm-all") { document.querySelectorAll("[data-rm]").forEach((c) => { c.checked = b.checked; b.checked ? rmSel.add(c.dataset.rm) : rmSel.delete(c.dataset.rm); }); $("#jv-rm-n").textContent = rmSel.size; return; }
  await busy(b, async () => {
    if (a === "note-save") { await api("POST", "/api/brain/notes", { id: $("#jv-n-id").value, title: $("#jv-n-title").value, content: $("#jv-n-content").value }); toast("Đã lưu ghi nhớ", "ok"); await renderBrain(); }
    else if (a === "note-edit") { const n = B.notes.find((n) => n.id === x); $("#jv-n-id").value = n.id; $("#jv-n-title").value = n.title; $("#jv-n-content").value = n.content; $("#jv-n-title").focus(); }
    else if (a === "note-del") { if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Bấm lần nữa để xoá"; return; } await api("DELETE", `/api/brain/notes/${x}`); await renderBrain(); }
    else if (a === "cb-save") { await api("PATCH", "/api/brain/chatbot", { autoSuggest: $("#jv-cb-auto").checked, persona: $("#jv-cb-persona").value }); toast("Đã lưu", "ok"); }
    else if (a === "chat-send") {
      const t = $("#jv-chat-in").value.trim(); if (!t) return;
      chatLog.push({ role: "user", content: t }); await renderChatbot();
      try { const r = await api("POST", "/api/chatbot/test", { messages: chatLog }); chatLog.push({ role: "assistant", content: r.text }); }
      catch (err) { chatLog.pop(); throw err; } finally { await renderChatbot(); }
    }
    else if (a === "write") { toast("Đang viết…", "info"); await api("POST", "/api/write", { skillId: $("#jv-w-skill").value, topic: $("#jv-w-topic").value, extra: $("#jv-w-extra").value }); await renderWrite(); toast("Đã viết xong", "ok"); }
    else if (a === "copy") { await navigator.clipboard.writeText(b.dataset.text); toast("Đã chép", "ok"); }
    else if (a === "to-post") { const media = await toMedia([...PICK]); window.__app.goto?.("calendar"); window.__planner?.openComposer({ content: b.dataset.text, media }); }
    else if (a === "st-post") { const media = await toMedia([b.dataset.url]); window.__app.goto?.("calendar"); window.__planner?.openComposer({ content: "", media }); }
    else if (a === "skill-save") { await api("POST", "/api/brain/skills", { id: $("#jv-s-id").value, name: $("#jv-s-name").value, desc: $("#jv-s-desc").value, prompt: $("#jv-s-prompt").value }); toast("Đã lưu kỹ năng", "ok"); await renderSkills(); }
    else if (a === "skill-edit") { const s = B.skills.find((s) => s.id === x); $("#jv-s-id").value = s.id; $("#jv-s-name").value = s.name; $("#jv-s-desc").value = s.desc || ""; $("#jv-s-prompt").value = s.prompt; }
    else if (a === "skill-del") { await api("DELETE", `/api/brain/skills/${x}`); await renderSkills(); }
    else if (a === "skill-use") { window.__app.goto?.("jv-write"); await renderWrite(); $("#jv-w-skill").value = x; }
    else if (a === "rm-reload") await renderRm();
    else if (a === "st-go") {
      const kind = $("#jv-st-kind").value, [model, dur] = $("#jv-st-model").value.split("|");
      await api("POST", "/api/studio", { kind, model, duration: dur ? Number(dur) : undefined, aspect_ratio: $("#jv-st-ar").value, prompt: $("#jv-st-prompt").value, img_url: $("#jv-st-img").value.trim() || undefined });
      $("#jv-st-prompt").value = ""; REF = ""; toast("Đang tạo — kết quả hiện bên dưới", "ok"); await renderStudio();
    }
    else if (a === "st-ref") { toast("Đang chuẩn bị ảnh mẫu…", "info"); REF = (await api("POST", "/api/studio/upload", { mediaId: x })).url; await renderStudio(); window.scrollTo({ top: 0, behavior: "smooth" }); toast("Đã đặt ảnh mẫu — chọn Ảnh hoặc Video rồi bấm Tạo", "ok"); }
    else if (a === "st-unref") { REF = ""; await renderStudio(); }
    else if (a === "st-del") { await api("DELETE", `/api/studio/${x}`); await renderStudio(); }
    else if (a === "h-save") { await api("POST", "/api/hooks", { url: $("#jv-h-url").value.trim(), events: [...document.querySelectorAll(".jv-h-ev:checked")].map((c) => c.value) }); toast("Đã lưu", "ok"); await renderHooks(); }
    else if (a === "h-test") { const h = await api("POST", `/api/hooks/${x}/test`); toast(`Kết quả: ${h.lastStatus}`, String(h.lastStatus).startsWith("2") ? "ok" : "bad"); await renderHooks(); }
    else if (a === "h-del") { if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Bấm lần nữa để xoá"; return; } await api("DELETE", `/api/hooks/${x}`); await renderHooks(); }
    else if (a === "rm-preview") {
      if (!rmSel.size) return toast("Chọn ít nhất 1 khách", "bad");
      const pv = await api("POST", "/api/remarketing/preview", { keys: [...rmSel], template: $("#jv-rm-tpl").value, useAi: $("#jv-rm-ai").checked });
      $("#jv-rm-pv").innerHTML = pv.map((p) => `<div class="ib-sent"><b>${esc(p.name)}:</b> ${esc(p.text)}</div>`).join("");
    }
    else if (a === "rm-send") {
      if (!rmSel.size) return toast("Chọn ít nhất 1 khách", "bad");
      if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = `Bấm lần nữa để gửi cho ${rmSel.size} khách`; return; }
      await api("POST", "/api/remarketing/runs", { keys: [...rmSel], template: $("#jv-rm-tpl").value, useAi: $("#jv-rm-ai").checked });
      toast("Đã bắt đầu gửi", "ok"); rmSel.clear(); await renderRm();
    }
    else if (a === "rm-stop") { await api("POST", `/api/remarketing/runs/${x}/stop`); await renderRm(); }
  });
}

const VIEWS = { "jv-brain": renderBrain, "jv-chatbot": renderChatbot, "jv-write": renderWrite, "jv-skills": renderSkills, "jv-rm": renderRm, "jv-hooks": renderHooks };
window.__javis = {
  onTab(t) {
    clearInterval(rmTimer); clearInterval(stTimer);
    const fn = VIEWS[t]; if (!fn) return;
    const root = $("#" + t); root.onclick = onClick;
    root.onchange = async (e) => {
      if (e.target.id === "jv-model") { await api("PATCH", "/api/agent", { model: e.target.value }); B.model = e.target.value; return toast("Đã đổi model", "ok"); }
      if (e.target.id === "jv-st-file" && e.target.files[0]) {
        const f = e.target.files[0]; if (f.size > 20e6) return toast("Ảnh quá 20MB", "bad");
        toast("Đang tải ảnh lên…", "info");
        const dataUrl = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(f); });
        try { REF = (await api("POST", "/api/studio/upload", { dataUrl })).url; toast("Đã tải ảnh mẫu", "ok"); await renderStudio(); } catch (err) { toast(err.message, "bad"); }
        return;
      }
      if (e.target.id === "jv-st-img") REF = e.target.value.trim();
      if (e.target.id === "jv-st-kind") { $("#jv-st-ar").value = e.target.value === "video" ? "9:16" : "1:1"; $("#jv-st-model").value = ""; renderStudio(); } };
    root.onkeydown = (e) => { if (e.key === "Enter" && e.target.id === "jv-chat-in") root.querySelector('[data-act="chat-send"]').click(); };
    fn().catch((e) => toast(e.message, "bad"));
    if (t === "jv-rm") rmTimer = setInterval(() => { if (!document.activeElement?.closest("#jv-rm textarea, #jv-rm input")) renderRm().catch(() => {}); }, 30000);
  },
};
