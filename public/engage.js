/* Bulk engagement: react + comment on post links with several accounts. */
const { state, $, $$, api, esc, toast, avatar } = window.__app;

const REACTS = [["", "Không thả"], ["like", "👍 Thích"], ["love", "❤️ Yêu thích"], ["care", "🥰 Thương thương"], ["haha", "😆 Haha"], ["wow", "😮 Wow"], ["sad", "😢 Buồn"], ["angry", "😡 Phẫn nộ"]];
const IT_LABEL = { pending: "Chờ", running: "Đang làm", ok: "Xong", dry: "Chạy thử", failed: "Lỗi" };
const JOB_LABEL = { queued: "Trong hàng chờ", running: "Đang chạy", done: "Hoàn tất", stopped: "Đã dừng" };
let jobs = [];
let timer = null;
let reaction = "like";

function form() {
  const fb = state.accounts.filter((a) => a.platform === "facebook");
  return `<form class="card eg-form" id="eg-form">
    <div class="eg-col">
      <label class="lbl">Link bài viết <span class="muted">mỗi dòng một link</span></label>
      <textarea name="urls" rows="5" placeholder="https://www.facebook.com/groups/…/posts/…"></textarea>
      <label class="lbl">Cảm xúc</label>
      <div class="eg-reacts">${REACTS.map(([k, t]) => `<button type="button" class="chip ${k === reaction ? "on" : ""}" data-r="${k}">${t}</button>`).join("")}</div>
      <label class="lbl">Bình luận <span class="muted">mỗi dòng một mẫu, chọn ngẫu nhiên; hỗ trợ {chào|hi}. Để trống nếu chỉ thả cảm xúc</span></label>
      <textarea name="comments" rows="3" placeholder="{Hay quá|Cảm ơn bạn} đã chia sẻ!"></textarea>
    </div>
    <div class="eg-col">
      <label class="lbl">Tài khoản thực hiện</label>
      <div class="eg-accs">${fb.map((a) => `<label class="eg-acc"><input type="checkbox" name="acc" value="${a.id}" ${fb.length === 1 ? "checked" : ""}>${avatar(a)}<span>${esc(a.profileName || a.label || a.id)}</span></label>`).join("") || `<div class="muted">Chưa có tài khoản Facebook.</div>`}</div>
      <p class="muted eg-note">Mỗi lượt cách nhau 20–45 giây để giống người thật. Tối đa 100 lượt mỗi lần.</p>
      <button class="primary" type="submit" id="eg-go">Bắt đầu tương tác</button>
    </div>
  </form>`;
}

function jobCard(j) {
  const n = (s) => j.items.filter((x) => x.status === s).length;
  const done = j.items.length - n("pending") - n("running");
  const react = j.reaction ? REACTS.find((r) => r[0] === j.reaction)?.[1] : "";
  const acc = (id) => state.accounts.find((a) => a.id === id);
  const title = [react, j.comments.length ? `💬 ${j.comments.length} mẫu bình luận` : ""].filter(Boolean).join(" + ");
  return `<article class="card eg-job">
    <header class="eg-jh">
      <div><strong>${title}</strong>
        <div class="muted">${new Date(j.createdAt).toLocaleString("vi-VN")} · ${j.urls.length} bài × ${j.accountIds.length} tài khoản${j.dryRun ? " · chạy thử" : ""}</div></div>
      <div class="spacer"></div>
      <span class="pill eg-${j.status}">${JOB_LABEL[j.status] || j.status}</span>
    </header>
    <div class="eg-bar"><i style="width:${(done / j.items.length) * 100}%"></i></div>
    <div class="muted eg-cnt">${done}/${j.items.length} lượt · ${n("ok")} xong · ${n("dry")} thử · ${n("failed")} lỗi</div>
    <div class="eg-items">${j.items.map((it) => {
      const a = acc(it.accountId);
      const extra = (it.error ? esc(it.error) + " " : "") + (it.already ? "Đã thả cảm xúc từ trước. " : "") + (!it.error && it.text ? "“" + esc(it.text) + "”" : "") + (it.shot ? ` <a href="/${esc(it.shot)}" target="_blank">ảnh</a>` : "");
      return `<div class="eg-it i-${it.status}">
      <span class="st">${IT_LABEL[it.status] || it.status}</span>
      <span class="who">${esc(a?.profileName || a?.label || it.accountId)}</span>
      <a href="${esc(it.url)}" target="_blank" class="u">${esc(it.url.replace(/^https?:\/\/(www\.)?facebook\.com/, ""))}</a>
      ${extra ? `<span class="x">${extra}</span>` : ""}
    </div>`;
    }).join("")}</div>
    <footer class="cp-f"><div class="spacer"></div>
      ${["queued", "running"].includes(j.status) ? `<button class="sm" data-act="stop" data-id="${j.id}">Dừng</button>` : `<button class="ghost sm danger" data-act="del" data-id="${j.id}">Xoá</button>`}
    </footer>
  </article>`;
}

async function loadJobs() {
  jobs = await api("GET", "/api/engage");
  const box = $("#eg-jobs");
  if (box) box.innerHTML = jobs.length ? jobs.map(jobCard).join("") : `<div class="empty">Chưa có lượt tương tác nào.</div>`;
  clearTimeout(timer);
  const visible = $('section.tab[data-tab="engage"]')?.classList.contains("active");
  if (visible && jobs.some((j) => ["queued", "running"].includes(j.status))) timer = setTimeout(loadJobs, 5000);
}

async function render() {
  const root = $("#eg-root");
  if (!root) return;
  root.innerHTML = `<p class="muted eg-intro">Thả cảm xúc và bình luận vào một loạt bài bằng nhiều tài khoản. Dán link bài, chọn việc cần làm, chọn tài khoản.</p>
    ${form()}<h3 class="eg-h">Lịch sử</h3><div id="eg-jobs" class="eg-jobs"></div>`;
  const f = $("#eg-form", root);
  f.onclick = (e) => {
    const c = e.target.closest("[data-r]");
    if (!c) return;
    reaction = c.dataset.r;
    $$(".eg-reacts .chip", f).forEach((x) => x.classList.toggle("on", x === c));
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = $("#eg-go", f);
    btn.disabled = true;
    try {
      const body = {
        urls: f.urls.value, comments: f.comments.value, reaction,
        accountIds: $$('input[name="acc"]:checked', f).map((x) => x.value), dryRun: false, confirmLive: true,
      };
      await api("POST", "/api/engage", body);
      toast("Đã đưa vào hàng chờ, theo dõi tiến độ bên dưới", "ok");
      f.urls.value = "";
      loadJobs();
    } catch (err) { toast(err.message, "bad"); } finally { btn.disabled = false; }
  };
  $("#eg-jobs", root).onclick = async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    try {
      if (b.dataset.act === "stop") await api("POST", `/api/engage/${b.dataset.id}/stop`);
      if (b.dataset.act === "del") {
        if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Bấm lần nữa"; return; }
        await api("DELETE", `/api/engage/${b.dataset.id}`);
      }
      loadJobs();
    } catch (err) { toast(err.message, "bad"); }
  };
  loadJobs().catch((err) => toast(err.message, "bad"));
}

window.__engage = { onTab: (t) => { if (t === "engage") render(); else clearTimeout(timer); } };
