/* AI agent tab: give it a goal, watch each step, set limits and recurring tasks. */
const { $, api, esc, toast } = window.__app;

const TOOL_LABEL = {
  list_channels: "Xem kênh đăng", get_balance: "Kiểm tra credit", list_models: "Xem model AI",
  generate_image: "Tạo ảnh", generate_video: "Tạo video", create_post: "Đăng bài", check_posts: "Kiểm tra bài đăng",
  read_group: "Đọc nhóm", engage: "Tương tác", create_campaign: "Tạo chiến dịch", list_campaigns: "Xem chiến dịch",
};
const RUN_LABEL = { running: "Đang làm", done: "Xong", failed: "Lỗi", stopped: "Đã dừng" };
const LIMITS = [["creditsPerDay", "Credit mỗi ngày"], ["postsPerDay", "Bài đăng mỗi ngày"], ["commentsPerDay", "Bình luận mỗi ngày"], ["imagesPerDay", "Ảnh mỗi ngày"], ["videosPerDay", "Video mỗi ngày"]];
const EXAMPLES = [
  "Kiểm tra số dư và liệt kê các kênh tôi có thể đăng",
  "Tạo 1 ảnh quảng cáo cho RevidAPI rồi đăng lên trang cá nhân kèm caption hấp dẫn",
  "Làm 1 video 5 giây dọc giới thiệu RevidAPI và đăng vào nhóm phù hợp nhất",
];
let timer = null;
let st = null;

function media(r) {
  if (!r?.url || !/^\/media\//.test(r.url)) return "";
  return /\.mp4$/.test(r.url) ? `<video src="${esc(r.url)}" controls muted class="ag-media"></video>` : `<img src="${esc(r.url)}" class="ag-media" alt="">`;
}

function stepHtml(s) {
  if (s.type === "final") return `<div class="ag-step final"><b>Báo cáo</b><p>${esc(s.text)}</p></div>`;
  if (s.type === "error") return `<div class="ag-step bad"><b>Lỗi định dạng</b> <span class="muted">${esc(s.error)}</span></div>`;
  const res = s.status === "failed" ? `<div class="ag-err">${esc(s.error)}</div>` : s.result ? `${media(s.result)}<details><summary>Kết quả</summary><pre>${esc(JSON.stringify(s.result, null, 2).slice(0, 3000))}</pre></details>` : "";
  return `<div class="ag-step s-${s.status}">
    <div class="ag-sh"><b>${TOOL_LABEL[s.tool] || esc(s.tool)}</b><span class="muted">${s.status === "running" ? "đang chạy…" : s.status === "failed" ? "lỗi" : ""}</span></div>
    ${s.thought ? `<div class="muted ag-th">${esc(s.thought)}</div>` : ""}${res}</div>`;
}

function runHtml(r) {
  return `<article class="card ag-run">
    <header class="ag-rh"><div><strong>${esc(r.goal)}</strong>
      <div class="muted">${new Date(r.createdAt).toLocaleString("vi-VN")}${r.taskId ? " · việc định kỳ" : ""} · ${Math.round(r.credits || 0)} credit</div></div>
      <div class="spacer"></div><span class="pill ag-${r.status}">${RUN_LABEL[r.status] || r.status}</span>
      ${r.status === "running" ? `<button class="sm" data-stop="${r.id}">Dừng</button>` : `<button class="ghost sm" data-del="${r.id}">Xoá</button>`}</header>
    <div class="ag-steps">${r.steps.map(stepHtml).join("")}${r.error ? `<div class="ag-err">${esc(r.error)}</div>` : ""}</div>
  </article>`;
}

function statusHtml() {
  const u = st.usage, L = st.limits;
  return `<div class="ag-stat">
    <label class="ag-kill"><input type="checkbox" id="ag-on" ${st.enabled ? "checked" : ""}> <b>${st.enabled ? "Trợ lý đang bật" : "Trợ lý đang tắt"}</b></label>
    <label class="ag-kill"><input type="checkbox" id="ag-approve" ${st.requireApproval ? "checked" : ""}> Bài do trợ lý soạn phải chờ tôi duyệt</label>
    <div>Số dư <b>${st.balance ?? "?"}</b> credit${st.balanceError ? ` <span class="bad-t">${esc(st.balanceError)}</span>` : ""}</div>
    <div>Hôm nay: ${Math.round(u.credits)}/${L.creditsPerDay} credit, ${u.posts}/${L.postsPerDay} bài, ${u.comments}/${L.commentsPerDay} bình luận, ${u.images}/${L.imagesPerDay} ảnh, ${u.videos}/${L.videosPerDay} video</div>
  </div>`;
}

async function loadRuns() {
  const runs = await api("GET", "/api/agent/runs");
  const box = $("#ag-runs");
  if (box) box.innerHTML = runs.length ? runs.map(runHtml).join("") : `<div class="empty">Chưa giao việc nào. Gõ việc cần làm ở trên.</div>`;
  clearTimeout(timer);
  const visible = $('section.tab[data-tab="agent"]')?.classList.contains("active");
  if (visible && runs.some((r) => r.status === "running")) timer = setTimeout(() => { loadRuns(); refreshStatus(); }, 3000);
}
async function refreshStatus() { st = await api("GET", "/api/agent"); const b = $("#ag-statbox"); if (b) b.innerHTML = statusHtml(); }

async function loadTasks() {
  const tasks = await api("GET", "/api/agent/tasks");
  $("#ag-tasks").innerHTML = tasks.map((t) => `<div class="ag-task"><span>${esc(t.goal)}</span><span class="muted">mỗi ${t.everyMin >= 60 ? t.everyMin / 60 + " giờ" : t.everyMin + " phút"}${t.lastRunAt ? ", lần cuối " + new Date(t.lastRunAt).toLocaleString("vi-VN") : ""}</span>
    <button class="ghost sm" data-tdel="${t.id}">Xoá</button></div>`).join("") || `<div class="muted">Chưa có việc định kỳ.</div>`;
}

async function render() {
  const root = $("#ag-root");
  if (!root) return;
  st = await api("GET", "/api/agent");
  let market = [];
  try { market = ((await api("GET", "/api/revidapi")).modelList || []).filter((m) => m.id !== "codex-auto-review"); } catch {}
  if (!market.length) market = [{ id: "", name: "(chưa đọc được danh mục model)" }];
  if (st.model && !market.some((m) => m.id === st.model)) market.unshift({ id: st.model, name: st.model, unknown: true });
  const modelLabel = (m) => m.unknown ? `${m.id} (không còn trong danh mục)` : m.free ? `${m.name || m.id} — miễn phí` : `${m.name || m.id} — ~${m.creditsTurn ?? "?"} credit/lượt`;
  root.innerHTML = `
    <div id="ag-statbox">${statusHtml()}</div>
    ${st.hasKey ? "" : `<div class="card ag-warn">Chưa có RevidAPI key. Nhập ở phần Cài đặt trợ lý bên dưới.</div>`}
    <form class="card ag-ask" id="ag-ask">
      <textarea name="goal" rows="3" placeholder="Giao việc cho trợ lý, ví dụ: tạo video 5 giây giới thiệu sản phẩm rồi đăng vào nhóm phù hợp"></textarea>
      <div class="ag-ex">${EXAMPLES.map((e) => `<button type="button" class="chip" data-ex="${esc(e)}">${esc(e)}</button>`).join("")}</div>
      <div class="ag-row"><span class="muted">Trợ lý tự quyết và tự làm, trong giới hạn bên dưới.</span><div class="spacer"></div><button class="primary" id="ag-go">Giao việc</button></div>
    </form>
    <div id="ag-runs" class="ag-runs"></div>
    <details class="card ag-cfg"><summary>Việc định kỳ</summary>
      <div id="ag-tasks"></div>
      <form id="ag-tform" class="ag-row"><input name="goal" placeholder="Ví dụ: mỗi ngày đăng 1 bài kèm ảnh về RevidAPI lên trang cá nhân" style="flex:1">
        <select name="every"><option value="360">6 giờ</option><option value="720">12 giờ</option><option value="1440" selected>mỗi ngày</option></select>
        <button class="sm">Thêm</button></form>
    </details>
    <details class="card ag-cfg"><summary>Cài đặt trợ lý</summary>
      <form id="ag-sform" class="ag-grid">
        ${LIMITS.map(([k, t]) => `<label>${t}<input type="number" min="0" name="${k}" value="${st.limits[k]}"></label>`).join("")}
        <label>Model AI <span class="muted">giá đọc live${st.effectiveModel && !st.model ? ` · đang tự chọn: ${esc(st.effectiveModel)}` : ""}</span><select name="model"><option value="" ${!st.model ? "selected" : ""}>Tự chọn model rẻ nhất còn sống</option>${market.map((m) => `<option value="${esc(m.id)}" ${m.id === st.model ? "selected" : ""}>${esc(modelLabel(m))}</option>`).join("")}</select></label>
        <label>RevidAPI key <span class="muted">${st.keySource ? "đang dùng từ " + esc(st.keySource) : ""}</span><input name="key" type="password" placeholder="để trống nếu không đổi" autocomplete="off"></label>
        <label class="wide">Thông tin thương hiệu, sản phẩm, giọng văn<textarea name="brief" rows="4">${esc(st.brief)}</textarea></label>
        <div class="wide"><button class="primary sm">Lưu cài đặt</button></div>
      </form>
    </details>`;

  const ask = $("#ag-ask", root);
  ask.onclick = (e) => { const c = e.target.closest("[data-ex]"); if (c) ask.goal.value = c.dataset.ex; };
  ask.onsubmit = async (e) => {
    e.preventDefault();
    try { await api("POST", "/api/agent/runs", { goal: ask.goal.value }); ask.goal.value = ""; toast("Trợ lý bắt đầu làm", "ok"); loadRuns(); }
    catch (err) { toast(err.message, "bad"); }
  };
  root.addEventListener("change", async (e) => {
    if (e.target.id === "ag-approve") { await api("PATCH", "/api/agent", { requireApproval: e.target.checked }); toast(e.target.checked ? "Bài của trợ lý sẽ chờ duyệt trong Lịch" : "Trợ lý tự đăng không cần duyệt", "ok"); return refreshStatus(); }
    if (e.target.id !== "ag-on") return;
    await api("PATCH", "/api/agent", { enabled: e.target.checked });
    refreshStatus(); loadRuns();
  });
  $("#ag-runs", root).onclick = async (e) => {
    const s = e.target.closest("[data-stop]"), d = e.target.closest("[data-del]");
    if (s) await api("POST", `/api/agent/runs/${s.dataset.stop}/stop`);
    if (d) await api("DELETE", `/api/agent/runs/${d.dataset.del}`);
    if (s || d) loadRuns();
  };
  $("#ag-tform", root).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try { await api("POST", "/api/agent/tasks", { goal: f.goal.value, everyMin: Number(f.every.value) }); f.goal.value = ""; loadTasks(); }
    catch (err) { toast(err.message, "bad"); }
  };
  $("#ag-tasks", root).onclick = async (e) => { const b = e.target.closest("[data-tdel]"); if (b) { await api("DELETE", `/api/agent/tasks/${b.dataset.tdel}`); loadTasks(); } };
  $("#ag-sform", root).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const body = { model: f.model.value, brief: f.brief.value, limits: Object.fromEntries(LIMITS.map(([k]) => [k, Number(f[k].value)])) };
    if (f.key.value.trim()) body.revidapiKey = f.key.value.trim();
    try { await api("PATCH", "/api/agent", body); f.key.value = ""; toast("Đã lưu", "ok"); refreshStatus(); }
    catch (err) { toast(err.message, "bad"); }
  };
  loadRuns(); loadTasks();
}

window.__agent = { onTab: (t) => { if (t === "agent") render().catch((e) => toast(e.message, "bad")); else clearTimeout(timer); } };
