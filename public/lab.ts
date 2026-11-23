/* Doanh nghiệp, Nghiên cứu (AI Research), Video Lab (rea-video phân tích + làm lại). */
const { $, api, esc, toast } = window.__app;
const time = (t) => (t ? new Date(t).toLocaleString("vi-VN") : "—");
let timer = null;
let current = "";

async function busy(b, fn) {
  const old = b.textContent; b.disabled = true; b.textContent = "Đang chạy…";
  try { await fn(); } catch (e) { toast(e.message, "bad"); } finally { if (b.isConnected) { b.disabled = false; b.textContent = old; } }
}
async function toMedia(urls) {
  return Promise.all(urls.map(async (u) => { const bl = await (await fetch(u)).blob(); const dataUrl = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(bl); }); return { name: u.split("/").pop(), type: bl.type, dataUrl }; }));
}
function toComposer(content, media = []) { window.__app.goto?.("calendar"); window.__planner?.openComposer({ content, media }); }
const md = (s) => esc(s || "").replace(/^## (.+)$/gm, "<h4>$1</h4>").replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
const pill = (st) => `<span class="pill ${st === "done" ? "ok" : st === "error" ? "bad" : ""}">${st === "done" ? "xong" : st === "error" ? "lỗi" : "đang chạy"}</span>`;

/* ----------------------------- Doanh nghiệp ----------------------------- */
const BIZ = [
  ["name", "Tên doanh nghiệp / thương hiệu", "input", "Ví dụ: Tiệm bánh Mây"],
  ["industry", "Ngành", "input", "Ví dụ: bánh ngọt, giao trong nội thành Hà Nội"],
  ["products", "Sản phẩm / dịch vụ chính, giá", "textarea", "Bánh kem bắp 250k, bánh mousse 180k…"],
  ["audience", "Khách hàng mục tiêu", "textarea", "Dân văn phòng 25-35 tuổi, mua sinh nhật, quà tặng"],
  ["usp", "Điểm khác biệt", "textarea", "Ít ngọt, làm trong ngày, giao 2 giờ"],
  ["tone", "Giọng thương hiệu", "input", "Thân thiện, xưng mình – bạn"],
  ["avoid", "Điều không được nói", "textarea", "Không hứa giảm cân, không so sánh tên đối thủ"],
];
async function renderBiz() {
  const b = await api("GET", "/api/business");
  $("#lab-biz").innerHTML = `
    <p class="muted">AI dùng hồ sơ này cho mọi việc: nghiên cứu, viết bài, chatbot, làm lại video. Điền càng cụ thể, bài càng đúng giọng.</p>
    <div class="card">${BIZ.map(([k, t, tag, ph]) => `<label class="field"><span>${t}</span>${tag === "input"
      ? `<input id="biz-${k}" value="${esc(b[k] || "")}" placeholder="${esc(ph)}">`
      : `<textarea id="biz-${k}" rows="2" placeholder="${esc(ph)}">${esc(b[k] || "")}</textarea>`}</label>`).join("")}
      <button class="primary sm" data-act="biz-save">Lưu hồ sơ</button> <span class="muted">${b.at ? "Lưu lần cuối " + time(b.at) : ""}</span></div>`;
}

/* ------------------------------ Nghiên cứu ------------------------------ */
let RS = [];
async function renderResearch() {
  RS = await api("GET", "/api/research");
  const keep = { t: $("#rs-topic")?.value, g: $("#rs-goal")?.value };
  $("#lab-research").innerHTML = `
    <div class="card"><h3>Nghiên cứu trước khi đăng</h3>
      <p class="muted">Tìm 6 nguồn trên mạng, đọc 3 nguồn tốt nhất, AI tóm tắt kèm trích nguồn, gợi ý góc viết và viết sẵn một bài theo hồ sơ doanh nghiệp. Khoảng 25 credit + phần AI viết.</p>
      <input id="rs-topic" placeholder="Chủ đề, ví dụ: xu hướng quà tặng 20/11 năm nay" value="${esc(keep.t || "")}">
      <input id="rs-goal" placeholder="Mục tiêu bài (không bắt buộc), ví dụ: bán combo bánh + hoa" value="${esc(keep.g || "")}">
      <button class="primary sm" data-act="rs-start">Nghiên cứu</button></div>
    ${RS.map((r) => `<div class="card">
      <div class="jv-row"><div><strong>${esc(r.topic)}</strong> ${pill(r.status)} <span class="muted">${time(r.at)} · ${r.credits || 0} credit</span></div></div>
      ${r.step ? `<div class="muted">${esc(r.step)}</div>` : ""}${r.error ? `<div class="bad">${esc(r.error)}</div>` : ""}
      ${r.report ? `<div class="jv-pre">${md(r.report)}</div>` : ""}
      ${r.sources?.length ? `<details><summary class="muted">Nguồn (${r.sources.length})</summary><ol>${r.sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noreferrer">${esc(s.title)}</a></li>`).join("")}</ol></details>` : ""}
      <div class="jv-row">${r.post ? `<button class="primary sm" data-act="rs-post" data-id="${r.id}">Đưa bài vào lịch đăng</button>` : ""}
      <button class="sm ghost" data-act="rs-del" data-id="${r.id}">Xoá</button></div></div>`).join("") || `<div class="empty">Chưa có nghiên cứu nào.</div>`}`;
}

/* ------------------------------- Video Lab ------------------------------ */
let LV = [];
async function renderVideo() {
  const [list, st] = await Promise.all([api("GET", "/api/lab/videos"), api("GET", "/api/lab/status").catch(() => ({}))]);
  LV = list;
  const keepUrl = $("#lv-url")?.value;
  const topics = {}; document.querySelectorAll("[data-topic]").forEach((x) => (topics[x.dataset.topic] = x.value));
  $("#lab-video").innerHTML = `
    <div class="card"><h3>Phân tích video mẫu</h3>
      <p class="muted">Dán link TikTok/YouTube/Facebook hoặc chọn tệp. Máy bạn tự cắt cảnh, đọc chữ, đo nhịp, tách hook (bằng rea-video, 0 credit; tải từ link 5 credit). Sau đó AI viết kịch bản làm lại cho sản phẩm của bạn.</p>
      ${st.reaVideo === false ? `<div class="bad">ChannelCue chưa tìm thấy bộ phân tích rea-video trên máy.</div>` : ""}
      <div class="jv-row"><input id="lv-url" placeholder="https://www.tiktok.com/@.../video/..." value="${esc(keepUrl || "")}"><button class="primary sm" data-act="lv-add">Phân tích</button>
      <label class="sm ghost" style="cursor:pointer">hoặc chọn tệp<input type="file" id="lv-file" accept="video/*" hidden></label></div></div>
    ${LV.map((v) => `<div class="card">
      <div class="jv-row"><div><strong>${esc(v.source)}</strong> ${pill(v.status)} <span class="muted">${time(v.at)} · ${v.credits || 0} credit${v.meta?.shots ? ` · ${v.meta.shots} cảnh` : ""}${v.meta?.duration ? ` · ${Math.round(v.meta.duration)}s` : ""}</span></div></div>
      ${v.step ? `<div class="muted">${esc(v.step)}</div>` : ""}${v.error ? `<div class="bad">${esc(v.error)}</div>` : ""}
      ${v.status === "done" ? `
        <div class="jv-row"><a class="sm" href="/lab/${v.id}/report.html" target="_blank">Mở báo cáo phân tích</a> <a class="sm ghost" href="/lab/${v.id}/VIDEO.md" target="_blank">VIDEO.md</a></div>
        <img src="/lab/${v.id}/storyboard.jpg" alt="" style="max-width:100%;border-radius:8px;margin:8px 0" onerror="this.remove()">
        <div class="jv-row"><input data-topic="${v.id}" placeholder="Làm lại cho sản phẩm/chủ đề nào?" value="${esc(topics[v.id] || v.remake?.topic || "")}"><button class="primary sm" data-act="lv-remake" data-id="${v.id}">AI viết kịch bản làm lại</button></div>` : ""}
      ${v.remake ? `<div class="jv-pre"><b>Hook:</b> ${esc(v.remake.hook || "")}
${v.remake.shots.map((s, i) => `<b>Cảnh ${i + 1} (${s.duration}s):</b> ${esc(s.text)}\n  <span class="muted">${esc(s.prompt)}</span>`).join("\n")}

<b>Caption:</b> ${esc(v.remake.caption || "")}</div>
        <div class="jv-row"><button class="sm" data-act="lv-cap" data-id="${v.id}">Đăng caption (không video)</button>
        ${v.render?.status === "running" ? `<span class="muted">${esc(v.render.step || "Đang dựng…")}</span>`
          : `<button class="primary sm" data-act="lv-render" data-id="${v.id}">Dựng video AI (~${v.remake.shots.length * 23} credit)</button>`}</div>` : ""}
      ${v.render?.error ? `<div class="bad">Dựng lỗi: ${esc(v.render.error)}</div>` : ""}
      ${v.render?.url ? `<video src="${v.render.url}" controls style="max-width:260px;border-radius:8px;display:block;margin:8px 0"></video><button class="primary sm" data-act="lv-post" data-id="${v.id}">Đưa video vào lịch đăng</button>` : ""}
      <div><button class="sm ghost" data-act="lv-del" data-id="${v.id}">Xoá</button></div></div>`).join("") || `<div class="empty">Chưa có video nào.</div>`}`;
}

const VIEWS = { "lab-biz": renderBiz, "lab-research": renderResearch, "lab-video": renderVideo };
const running = () => (current === "lab-research" ? RS : current === "lab-video" ? LV : []).some((x) => x.status === "running" || x.render?.status === "running");

async function onClick(e) {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const a = b.dataset.act, x = b.dataset.id;
  if (a.endsWith("-del") && b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Bấm lần nữa để xoá"; return; }
  await busy(b, async () => {
    if (a === "biz-save") { const body = {}; BIZ.forEach(([k]) => (body[k] = $("#biz-" + k).value)); await api("PATCH", "/api/business", body); toast("Đã lưu hồ sơ doanh nghiệp", "ok"); await renderBiz(); }
    else if (a === "rs-start") { await api("POST", "/api/research", { topic: $("#rs-topic").value, goal: $("#rs-goal").value }); $("#rs-topic").value = ""; toast("Đang nghiên cứu, khoảng 1 phút", "info"); await renderResearch(); }
    else if (a === "rs-post") toComposer(RS.find((r) => r.id === x).post);
    else if (a === "rs-del") { await api("DELETE", `/api/research/${x}`); await renderResearch(); }
    else if (a === "lv-add") { await api("POST", "/api/lab/videos", { url: $("#lv-url").value }); $("#lv-url").value = ""; await renderVideo(); }
    else if (a === "lv-remake") { await api("POST", `/api/lab/videos/${x}/remake`, { topic: document.querySelector(`[data-topic="${x}"]`).value }); toast("Đã có kịch bản", "ok"); await renderVideo(); }
    else if (a === "lv-cap") { const v = LV.find((v) => v.id === x); toComposer(v.remake.caption || ""); }
    else if (a === "lv-render") {
      const v = LV.find((v) => v.id === x), n = v.remake.shots.length;
      if (b.dataset.armed !== "1") { b.dataset.armed = "1"; setTimeout(() => (b.textContent = `Xác nhận tiêu ~${n * 23} credit cho ${n} cảnh`), 0); return; }
      await api("POST", `/api/lab/videos/${x}/render`, { confirm: true }); toast("Đang dựng, vài phút mỗi cảnh", "info"); await renderVideo();
    }
    else if (a === "lv-post") { const v = LV.find((v) => v.id === x); toComposer(v.remake?.caption || "", await toMedia([v.render.url])); }
    else if (a === "lv-del") { await api("DELETE", `/api/lab/videos/${x}`); await renderVideo(); }
  });
}

window.__lab = {
  onTab(t) {
    clearInterval(timer);
    const fn = VIEWS[t]; current = t; if (!fn) return;
    const root = $("#" + t); root.onclick = onClick;
    root.onchange = async (e) => {
      if (e.target.id !== "lv-file" || !e.target.files[0]) return;
      const f = e.target.files[0]; if (f.size > 45e6) return toast("Video quá 45MB, cắt ngắn rồi thử lại", "bad");
      toast("Đang tải video lên…", "info");
      const dataUrl = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(f); });
      try { await api("POST", "/api/lab/videos", { dataUrl, name: f.name }); await renderVideo(); } catch (err) { toast(err.message, "bad"); }
    };
    fn().catch((e) => toast(e.message, "bad"));
    timer = setInterval(() => { if (running() && !document.activeElement?.matches("input,textarea")) fn().catch(() => {}); }, 5000);
  },
};
