/* Planner: calendar, composer, group feed and the add-channel flow. */
const { state, $, $$, api, esc, toast, modal, closeModal, loadAll, avatar, shortPlatform, openAddAccount, goto, STATUS_TEXT } = window.__app;

const DAYS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const STATUS_LABEL = { draft: "Nháp", review: "Chờ duyệt", scheduled: "Đã hẹn", publishing: "Đang đăng", published: "Đã đăng", partial: "Đăng một phần", failed: "Lỗi" };
const RES_LABEL = { ok: "Đã đăng", pending: "Chờ duyệt", failed: "Lỗi", running: "Đang đăng", skipped: "Tạm hoãn (chạm hạn mức)" };
const cal = { view: "week", anchor: startOfDay(new Date()) };
const groupCache = {}; // accountId -> {groups, hasMore, at}

function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function startOfWeek(d) { const x = startOfDay(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function sameDay(a, b) { return a.toDateString() === b.toDateString(); }
function hhmm(d) { return d.toTimeString().slice(0, 5); }
function toLocalInput(d) { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); }
function account(id) { return state.accounts.find((a) => a.id === id); }
const posts = () => state.posts || [];

async function groupsFor(accountId, fresh = false) {
  if (!fresh && groupCache[accountId]) return groupCache[accountId];
  const r = await api("GET", `/api/accounts/${accountId}/groups${fresh ? "" : "?cached=1"}`);
  groupCache[accountId] = r;
  return r;
}

/* -------------------------------- calendar ------------------------------- */

function postChip(p) {
  const t = p.scheduledAt ? hhmm(new Date(p.scheduledAt)) : "";
  const ts = p.targets.map(normTarget);
  const text = p.content || p.link || (p.media.length ? `${p.media.length} tệp` : "");
  const stack = ts.slice(0, 3).map((x) => pic(x.picture || account(x.accountId)?.picture, targetName(x), true).replace('class="pic', 'class="pic xs')).join("");
  return `<button class="chip k-${p.kind} s-${p.status}" data-post="${p.id}" title="${esc(ts.map(targetName).join(", ") + "\n" + text)}">
    <span class="stack">${stack}</span><span class="t">${t}</span><span class="x">${p.kind === "comment" ? "💬 " : ""}${esc(text.slice(0, 60))}</span>
    ${ts.length > 3 ? `<span class="n">+${ts.length - 3}</span>` : ""}
  </button>`;
}

function renderCalendar() {
  const root = $("#cal-root");
  if (!root) return;
  const isWeek = cal.view === "week";
  const start = isWeek ? startOfWeek(cal.anchor) : startOfWeek(new Date(cal.anchor.getFullYear(), cal.anchor.getMonth(), 1));
  const days = isWeek ? 7 : 42;
  const end = addDays(start, days);
  const inRange = posts().filter((p) => p.scheduledAt && new Date(p.scheduledAt) >= start && new Date(p.scheduledAt) < end);
  const drafts = posts().filter((p) => !p.scheduledAt);
  const today = startOfDay(new Date());
  const title = isWeek
    ? `${start.getDate()}/${start.getMonth() + 1} – ${addDays(end, -1).getDate()}/${addDays(end, -1).getMonth() + 1}/${addDays(end, -1).getFullYear()}`
    : `Tháng ${cal.anchor.getMonth() + 1}, ${cal.anchor.getFullYear()}`;

  let grid;
  if (isWeek) {
    const head = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(start, i);
      return `<div class="wk-day ${sameDay(d, today) ? "today" : ""}"><span>${DAYS[i]}</span><b>${d.getDate()}</b></div>`;
    }).join("");
    const rows = Array.from({ length: 24 }, (_, h) => {
      const cells = Array.from({ length: 7 }, (_, i) => {
        const d = addDays(start, i);
        const here = inRange.filter((p) => { const t = new Date(p.scheduledAt); return sameDay(t, d) && t.getHours() === h; });
        const past = new Date(d).setHours(h + 1) < Date.now();
        return `<div class="wk-cell ${past ? "past" : ""}" data-slot="${new Date(d).setHours(h)}">${here.map(postChip).join("")}</div>`;
      }).join("");
      return `<div class="wk-hour">${String(h).padStart(2, "0")}:00</div>${cells}`;
    }).join("");
    grid = `<div class="wk"><div class="wk-corner"></div>${head}<div class="wk-body">${rows}</div></div>`;
  } else {
    const head = DAYS.map((d) => `<div class="mo-head">${d}</div>`).join("");
    const cells = Array.from({ length: 42 }, (_, i) => {
      const d = addDays(start, i);
      const here = inRange.filter((p) => sameDay(new Date(p.scheduledAt), d));
      const other = d.getMonth() !== cal.anchor.getMonth();
      return `<div class="mo-cell ${other ? "other" : ""} ${sameDay(d, today) ? "today" : ""}" data-slot="${new Date(d).setHours(9)}">
        <div class="mo-n">${d.getDate()}</div>${here.slice(0, 3).map(postChip).join("")}
        ${here.length > 3 ? `<button class="more" data-day="${d.getTime()}">+${here.length - 3} bài nữa</button>` : ""}
      </div>`;
    }).join("");
    grid = `<div class="mo">${head}${cells}</div>`;
  }

  root.innerHTML = `
    <div class="cal-bar">
      <div class="seg"><button data-view="week" class="${isWeek ? "on" : ""}">Tuần</button><button data-view="month" class="${!isWeek ? "on" : ""}">Tháng</button></div>
      <button class="ghost sm" data-nav="-1" aria-label="Trước">‹</button>
      <button class="ghost sm" data-nav="0">Hôm nay</button>
      <button class="ghost sm" data-nav="1" aria-label="Sau">›</button>
      <h2 class="cal-title">${title}</h2>
      <div class="spacer"></div>
      <span class="muted">${inRange.length} bài trong ${isWeek ? "tuần" : "tháng"}</span>
    </div>
    <div class="cal-wrap">
      <div class="cal-main">${grid}</div>
      <aside class="drafts">
        <h3>Bản nháp <span class="muted">${drafts.length}</span></h3>
        ${drafts.length ? drafts.map(postChip).join("") : `<p class="muted">Bài lưu nháp sẽ nằm ở đây cho tới khi bạn hẹn giờ.</p>`}
        <button class="sm" id="cal-new-draft">＋ Viết nháp</button>
      </aside>
    </div>`;

  root.onclick = (e) => {
    const v = e.target.closest("[data-view]");
    if (v) { cal.view = v.dataset.view; return renderCalendar(); }
    const n = e.target.closest("[data-nav]");
    if (n) {
      const k = Number(n.dataset.nav);
      if (!k) cal.anchor = startOfDay(new Date());
      else if (isWeek) cal.anchor = addDays(cal.anchor, 7 * k);
      else cal.anchor = new Date(cal.anchor.getFullYear(), cal.anchor.getMonth() + k, 1);
      return renderCalendar();
    }
    const chip = e.target.closest("[data-post]");
    if (chip) return openComposer({ postId: chip.dataset.post });
    const more = e.target.closest("[data-day]");
    if (more) { cal.view = "week"; cal.anchor = new Date(Number(more.dataset.day)); return renderCalendar(); }
    if (e.target.closest("#cal-new-draft")) return openComposer({});
    const slot = e.target.closest("[data-slot]");
    if (slot) {
      const at = new Date(Number(slot.dataset.slot));
      if (at < new Date()) return toast("Khung giờ này đã qua", "warn");
      openComposer({ scheduledAt: at });
    }
  };
  // Start the week view near the working day instead of midnight.
  if (isWeek) { const box = $(".cal-main", root); if (box) box.scrollTop = 7 * 48; }
}

/* -------------------------------- composer ------------------------------- */

const destCache = {}; // accountId -> destinations
async function destinationsFor(accountId, fresh = false) {
  if (!fresh && destCache[accountId]) return destCache[accountId];
  const r = await api("GET", `/api/accounts/${accountId}/destinations${fresh ? "" : "?cached=1"}`);
  destCache[accountId] = r;
  return r;
}
const TYPE_LABEL = { profile: "Trang cá nhân", page: "Trang", group: "Nhóm", instagram: "Instagram" };
const FORMAT_LIST = [
  ["status", "Chỉ chữ"], ["background", "Chữ nền màu"], ["link", "Chữ + link xem trước"], ["photo", "Chữ + ảnh"], ["video", "Chữ + video"], ["reel", "Reel"], ["story", "Story"],
];
// 8 nền màu đúng thứ tự trong hộp soạn bài Facebook ("phông nền 1" … "phông nền 8").
const BG_LIST = [
  ["Tím thẫm", "#5b2bd1"], ["Đỏ đậm", "#c4161c"], ["Đen sẫm", "#1c1e21"], ["Đỏ – xanh", "linear-gradient(135deg,#f5515f,#3b8bff)"],
  ["Tím – đỏ tươi", "linear-gradient(135deg,#8e2de2,#ff2e8a)"], ["Vàng – cam – hồng", "linear-gradient(135deg,#fbd72b,#f9484a)"],
  ["Xám đen", "linear-gradient(135deg,#434343,#000)"], ["Xanh sẫm", "linear-gradient(135deg,#0f2b5b,#1e5fa8)"],
];
const tKey = (t) => `${t.accountId}:${t.type}:${t.targetId}`;
function normTarget(t) {
  const type = t.type || (t.groupId ? "group" : "profile");
  return { accountId: t.accountId, type, targetId: String(t.targetId || t.groupId || ""), targetName: t.targetName || t.groupName || "", picture: t.picture || "" };
}
function pic(src, name, round) {
  return src
    ? `<img class="pic ${round ? "round" : ""}" src="${esc(src)}" alt="" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'pic ${round ? "round" : ""}',textContent:'${esc((name || "?")[0]).replace(/'/g, "")}'}))" />`
    : `<span class="pic ${round ? "round" : ""}">${esc((name || "?")[0] || "?")}</span>`;
}
function targetName(t) {
  if (t.targetName) return t.targetName;
  const a = account(t.accountId);
  return a ? a.profileName || a.label : "?";
}

function openComposer({ postId, scheduledAt, kind, postUrl, targets, content, media } = {}) {
  const existing = postId ? posts().find((p) => p.id === postId) : null;
  const draft = {
    kind: existing?.kind || kind || "post",
    format: existing?.format || (media?.length ? "photo" : "status"),
    link: existing?.link || "",
    background: existing?.background || 1,
    content: existing?.content || content || "",
    media: existing ? [...existing.media] : [...(media || [])],
    postUrl: existing?.postUrl || postUrl || "",
    scheduledAt: existing?.scheduledAt ? new Date(existing.scheduledAt) : scheduledAt || null,
  };
  const picked = new Map((existing ? existing.targets : targets || []).map((t) => { const n = normTarget(t); return [tKey(n), n]; }));
  const ui = { acc: [...picked.values()][0]?.accountId || state.accounts[0]?.id, tab: "profile", q: "", pv: 0 };
  if ([...picked.values()][0]?.type) ui.tab = [...picked.values()][0].type;

  const m = modal(`
    <div class="cmp">
      <div class="cmp-left">
        <div class="cmp-head">
          <h2>${existing ? "Sửa bài" : "Tạo bài"}</h2>
          <div class="seg"><button data-kind="post">Bài viết</button><button data-kind="comment">Bình luận</button></div>
          <div class="spacer"></div>
          <button class="ghost sm" id="cmp-x" aria-label="Đóng">✕</button>
        </div>
        <div class="cmp-body">
          <section>
            <div class="sec-title">Đăng lên <span class="muted" id="cmp-pcount"></span></div>
            <div class="dest" id="cmp-dest"></div>
            <div class="picked mt" id="cmp-picked"></div>
          </section>
          <section id="cmp-fmt-sec">
            <div class="sec-title">Loại bài</div>
            <div class="formats" id="cmp-formats">${FORMAT_LIST.map(([v, l]) => `<button class="sm" data-fmt="${v}">${l}</button>`).join("")}</div>
            <div class="bg-pick mt" id="cmp-bg" hidden><span class="muted">Nền:</span>${BG_LIST.map(([n, c], i) => `<button type="button" class="bg-sw" data-bg="${i + 1}" title="${n}" aria-label="Nền ${n}" style="background:${c}"></button>`).join("")}<span class="muted">tối đa 130 ký tự, không kèm ảnh</span></div>
            <div class="note mt" id="cmp-fmt-note" hidden></div>
          </section>
          <section id="cmp-url-sec">
            <label class="field"><span>Link bài viết cần bình luận</span>
              <input id="cmp-url" placeholder="https://www.facebook.com/groups/…/posts/…" value="${esc(draft.postUrl)}" /></label>
          </section>
          <section>
            <div class="editor">
              <textarea id="cmp-text" placeholder="Bạn muốn chia sẻ điều gì?">${esc(draft.content)}</textarea>
              <div class="media" id="cmp-media" style="padding:0 12px 12px"></div>
              <div class="bar">
                <label class="file-btn" id="cmp-file-l">＋ <span id="cmp-file-t">Ảnh</span><input type="file" id="cmp-file" multiple hidden /></label>
                <span class="count"><span id="cmp-count">0</span> ký tự</span>
              </div>
            </div>
            <label class="field mt" id="cmp-link-f"><span>Liên kết</span><input id="cmp-link" placeholder="https://…" value="${esc(draft.link)}" /></label>
          </section>
          ${existing?.results ? `<section><div class="sec-title">Kết quả đăng <span class="pill s-${existing.status}">${STATUS_LABEL[existing.status] || existing.status}</span></div>
            <div class="results">${existing.targets.map(normTarget).map((t) => { const r = existing.results[tKey(t)] || {}; return `<div class="res r-${r.status || "wait"}">
              ${pic(t.picture || account(t.accountId)?.picture, targetName(t), t.type !== "group")}
              <div class="rb"><b>${esc(targetName(t))}</b><span>${RES_LABEL[r.status] || "Chưa chạy"}${r.at ? " · " + new Date(r.at).toLocaleString("vi-VN") : ""}</span>${r.error ? `<span class="err">${esc(r.error)}</span>` : ""}</div>
              ${r.shot ? `<a class="ghost sm btnlink" href="/${esc(r.shot)}" target="_blank">Ảnh lỗi</a>` : ""}</div>`; }).join("")}</div>
            ${["failed", "partial"].includes(existing.status) ? `<button class="sm mt" id="cmp-retry">Thử lại chỗ bị lỗi</button>` : ""}</section>` : ""}
          <p class="note">Bài được đăng bằng trình duyệt thật chạy ngầm, dùng cookie của tài khoản. Mỗi nơi cách nhau 20–45 giây.</p>
        </div>
        <div class="cmp-foot">
          <input type="datetime-local" id="cmp-at" value="${draft.scheduledAt ? toLocalInput(draft.scheduledAt) : ""}" />
          <div class="quick">${[["+1 giờ", "1"], ["Tối nay 20:00", "20"], ["Sáng mai 8:00", "t8"]].map(([l, v]) => `<button class="ghost sm" data-q="${v}">${l}</button>`).join("")}</div>
          <div class="spacer"></div>
          ${existing ? `<button class="danger sm" id="cmp-del">Xoá</button>` : ""}
          ${existing?.status === "review" ? `<button class="primary sm" id="cmp-approve">Duyệt bài</button>` : ""}
          <button class="sm" id="cmp-draft">Lưu nháp</button>
          <button class="sm" id="cmp-now">Đăng ngay</button>
          <button class="primary sm" id="cmp-sched">Hẹn giờ</button>
        </div>
      </div>
      <div class="cmp-right">
        <div class="pv-top"><b style="font-size:13px">Xem trước</b><select id="cmp-pv"></select></div>
        <div class="pv-scroll" id="cmp-preview"></div>
      </div>
    </div>`);
  m.classList.add("xwide");

  /* destinations */
  const renderDest = async () => {
    const box = $("#cmp-dest", m);
    if (!state.accounts.length) {
      box.innerHTML = `<div class="dest-empty">Chưa có kênh nào. <button class="sm" id="cmp-add-ch">Thêm kênh</button></div>`;
      $("#cmp-add-ch", m).onclick = () => openAddChannel();
      return;
    }
    const countFor = (id) => [...picked.values()].filter((t) => t.accountId === id).length;
    const accs = state.accounts.map((a) => `<button class="dest-acc ${a.id === ui.acc ? "on" : ""}" data-dacc="${a.id}">${avatar(a)}<span>${esc(a.profileName || a.label)}</span>${countFor(a.id) ? `<span class="cnt">${countFor(a.id)}</span>` : ""}</button>`).join("");
    const acc = account(ui.acc);
    let d = destCache[ui.acc];
    const tabs = acc?.platform === "facebook"
      ? [["profile", "Cá nhân", 1], ["page", "Trang", d?.pages.length], ["group", "Nhóm", d?.groups.length], ["instagram", "Instagram", d?.instagram.length]]
      : [["profile", "Tài khoản", 1]];
    if (!tabs.some(([v]) => v === ui.tab)) ui.tab = "profile";
    box.innerHTML = `<div class="dest-accs">${accs}</div>
      <div class="dest-tabs">${tabs.map(([v, l, c]) => `<button data-dtab="${v}" class="${v === ui.tab ? "on" : ""}">${l}${v !== "profile" && c != null ? `<span class="c">${c}</span>` : ""}</button>`).join("")}
        <div class="tools">${ui.tab === "page" || ui.tab === "group" ? `<input id="cmp-dq" placeholder="Tìm ${ui.tab === "page" ? "trang" : "nhóm"}…" value="${esc(ui.q)}" />` : ""}
          ${acc?.platform === "facebook" ? `<button class="ghost sm" id="cmp-dre" title="Tải lại từ Facebook">↻</button>` : ""}</div></div>
      <div class="dest-list" id="cmp-dlist">${d ? "" : `<div class="dest-empty"><span class="spin"></span> Đang tải trang và nhóm…</div>`}</div>`;
    const qi = $("#cmp-dq", m);
    if (qi) qi.oninput = () => { ui.q = qi.value; drawList(); };
    if (!d) {
      try { d = await destinationsFor(ui.acc); } catch (err) { $("#cmp-dlist", m).innerHTML = `<div class="dest-empty">${esc(err.message)}</div>`; return; }
      if (ui.acc === acc.id) return renderDest();
    }
    drawList();
  };
  const drawList = () => {
    const d = destCache[ui.acc];
    const list = $("#cmp-dlist", m);
    if (!d || !list) return;
    const acc = account(ui.acc);
    let items;
    if (ui.tab === "profile") items = [{ id: d.profile?.id || "", name: d.profile?.name || acc.profileName || acc.label, picture: d.profile?.picture || acc.picture, sub: "Dòng thời gian của bạn" }];
    else items = (ui.tab === "page" ? d.pages : ui.tab === "group" ? d.groups : d.instagram).map((x) => ({ ...x, sub: ui.tab === "page" ? "Trang bạn quản lý" : ui.tab === "group" ? "Nhóm đã tham gia" : "Instagram" }));
    const q = ui.q.toLowerCase();
    if (q && ui.tab !== "profile") items = items.filter((x) => x.name.toLowerCase().includes(q));
    if (!items.length) {
      const msg = ui.tab === "instagram" ? "Chưa thấy tài khoản Instagram nào liên kết với các trang của bạn." : q ? "Không có kết quả." : ui.tab === "page" ? "Tài khoản này chưa quản lý trang nào." : "Chưa tải được danh sách nhóm. Bấm ↻ để tải lại.";
      list.innerHTML = `<div class="dest-empty">${msg}${d.errors?.length ? `<br/><small>${esc(d.errors.join("; "))}</small>` : ""}</div>`;
      return;
    }
    list.innerHTML = items.map((x) => {
      const t = { accountId: ui.acc, type: ui.tab, targetId: ui.tab === "profile" ? "" : String(x.id), targetName: ui.tab === "profile" ? "" : x.name, picture: x.picture || "" };
      const k = tKey(t);
      return `<label class="dest-item"><input type="checkbox" data-t='${esc(JSON.stringify(t))}' ${picked.has(k) ? "checked" : ""} />
        ${pic(x.picture, x.name, ui.tab !== "group")}<div><div class="nm">${esc(x.name)}</div><div class="sub">${x.sub}</div></div></label>`;
    }).join("");
  };
  const renderPicked = () => {
    const arr = [...picked.values()];
    $("#cmp-pcount", m).textContent = arr.length ? `${arr.length} nơi` : "";
    $("#cmp-picked", m).innerHTML = arr.map((t) => `<span class="pk">${pic(t.picture || account(t.accountId)?.picture, targetName(t), true)}<span class="t">${esc(targetName(t))}</span><span class="ty">${TYPE_LABEL[t.type]}</span><button data-unpick="${esc(tKey(t))}" aria-label="Bỏ">✕</button></span>`).join("");
    const sel = $("#cmp-pv", m);
    if (ui.pv >= arr.length) ui.pv = 0;
    sel.innerHTML = arr.length ? arr.map((t, i) => `<option value="${i}" ${i === ui.pv ? "selected" : ""}>${esc(targetName(t))} (${TYPE_LABEL[t.type]})</option>`).join("") : `<option>Chưa chọn nơi đăng</option>`;
    sel.disabled = !arr.length;
    checkFormat();
    preview();
  };

  /* kind + format */
  const setKind = (k) => {
    draft.kind = k;
    $$("[data-kind]", m).forEach((b) => b.classList.toggle("on", b.dataset.kind === k));
    $("#cmp-url-sec", m).hidden = k !== "comment";
    $("#cmp-fmt-sec", m).hidden = k === "comment";
    $("#cmp-text", m).placeholder = k === "comment" ? "Viết bình luận…" : "Bạn muốn chia sẻ điều gì?";
    setFormat(k === "comment" ? "status" : draft.format);
  };
  const setFormat = (f) => {
    if (draft.kind !== "comment") draft.format = f;
    $$("[data-fmt]", m).forEach((b) => b.classList.toggle("on", b.dataset.fmt === f));
    $("#cmp-link-f", m).hidden = f !== "link" || draft.kind === "comment";
    const video = f === "video" || f === "reel";
    $("#cmp-file", m).accept = video ? "video/*" : f === "story" ? "image/*,video/*" : "image/*";
    $("#cmp-file-t", m).textContent = video ? "Video" : f === "story" ? "Ảnh hoặc video" : "Ảnh";
    $("#cmp-file-l", m).hidden = f === "status" || f === "link" || f === "background";
    $("#cmp-bg", m).hidden = f !== "background" || draft.kind === "comment";
    $$("[data-bg]", m).forEach((b) => b.classList.toggle("on", Number(b.dataset.bg) === draft.background));
    checkFormat();
    preview();
  };
  const checkFormat = () => {
    const note = $("#cmp-fmt-note", m);
    const arr = [...picked.values()];
    const f = draft.format;
    let msg = "";
    if ((f === "reel" || f === "story") && arr.some((t) => t.type === "group")) msg = `<b>${f === "reel" ? "Reel" : "Story"}</b> không đăng được vào nhóm. Bỏ chọn các nhóm hoặc đổi loại bài.`;
    else if (f === "story" && arr.some((t) => t.type === "instagram") === false && arr.length && arr.every((t) => t.type === "group")) msg = "Story chỉ có trên trang cá nhân, Trang và Instagram.";
    else if (f === "reel" && !draft.media.some((x) => String(x.type || "").startsWith("video/"))) msg = "Reel cần một tệp video (dọc 9:16 là đẹp nhất).";
    else if (f === "story" && !draft.media.length) msg = "Story cần một ảnh hoặc một video.";
    else if (f === "story" && draft.media.length > 1) msg = "Story chỉ đăng tệp đầu tiên; các tệp sau bị bỏ qua.";
    else if ((f === "photo" || f === "video") && !draft.media.length) msg = "Thêm ít nhất một tệp cho loại bài này.";
    else if (f === "background" && (draft.content || "").length > 130) msg = `Chữ nền màu tối đa 130 ký tự (đang ${draft.content.length}). Dài hơn thì Facebook tự bỏ nền.`;
    note.hidden = !msg || draft.kind === "comment";
    note.innerHTML = msg;
  };

  const renderMedia = () => {
    $("#cmp-media", m).innerHTML = draft.media
      .map((x, i) => `<div class="thumb">${x.type.startsWith("video") ? `<video src="${x.dataUrl}" muted></video>` : `<img src="${x.dataUrl}" alt="${esc(x.name)}" />`}<button data-rm="${i}" aria-label="Bỏ tệp">✕</button></div>`)
      .join("");
    checkFormat();
    preview();
  };

  /* preview */
  const mediaEl = (x) => x.type.startsWith("video") ? `<video src="${x.dataUrl}" muted></video>` : `<img src="${x.dataUrl}" alt="" />`;
  const preview = () => {
    draft.content = $("#cmp-text", m).value;
    $("#cmp-count", m).textContent = draft.content.length;
    const arr = [...picked.values()];
    const t = arr[ui.pv];
    const acc = account(t?.accountId) || state.accounts[0];
    const me = acc ? acc.profileName || acc.label : "Bạn";
    const mePic = acc?.picture;
    // Who appears as the author: a Page posts as itself; profile and groups post as you.
    const author = t?.type === "page" || t?.type === "instagram" ? { name: t.targetName, picture: t.picture } : { name: me, picture: mePic };
    const text = esc(draft.content) || `<span style="color:#8a8d91">${draft.kind === "comment" ? "Bình luận của bạn…" : "Nội dung bài viết…"}</span>`;
    const out = $("#cmp-preview", m);
    if (draft.kind === "comment") {
      out.innerHTML = `<div class="pv"><div class="pv-ref">${draft.postUrl ? esc(draft.postUrl) : "Bài viết gốc"}</div>
        <div class="pv-cm">${pic(mePic, me, true)}<div class="bubble"><b>${esc(me)}</b>${text}</div></div></div>`;
      return;
    }
    if (draft.format === "reel" || draft.format === "story") {
      const x = draft.media[0];
      out.innerHTML = `<div class="pv-tall">${x ? mediaEl(x) : ""}<div class="top">${pic(author.picture, author.name, true)}${esc(author.name)}</div><div class="bot">${esc(draft.content.slice(0, 140))}</div></div>
        <div class="pv-caption">${draft.format === "reel" ? "Reel" : "Story, tự ẩn sau 24 giờ"}</div>`;
      return;
    }
    const where = t?.type === "group" ? `<span class="grp">▸ ${esc(t.targetName)}</span><br/>` : "";
    if (draft.format === "background") {
      const bg = BG_LIST[(draft.background || 1) - 1][1];
      out.innerHTML = `<div class="pv"><div class="pv-h">${pic(author.picture, author.name, true)}<div><b>${esc(author.name)}</b><small>${where}Vừa xong · Công khai</small></div></div>
        <div class="pv-bg" style="background:${bg}">${text}</div><div class="pv-f"><span>Thích</span><span>Bình luận</span><span>Chia sẻ</span></div></div>
        ${arr.length > 1 ? `<div class="pv-caption">Bài sẽ đăng lên ${arr.length} nơi</div>` : ""}`;
      return;
    }
    const imgs = draft.media.length && draft.format !== "status" && draft.format !== "link"
      ? `<div class="pv-imgs n${Math.min(draft.media.length, 4)}">${draft.media.slice(0, 4).map(mediaEl).join("")}</div>` : "";
    let host = "";
    try { host = new URL(draft.link).host; } catch {}
    const link = draft.format === "link" ? `<div class="pv-link"><small>${esc(host || "liên kết")}</small><b>${esc(draft.link || "Dán liên kết để xem thẻ")}</b></div>` : "";
    out.innerHTML = `<div class="pv"><div class="pv-h">${pic(author.picture, author.name, true)}<div><b>${esc(author.name)}</b><small>${where}${draft.scheduledAt || $("#cmp-at", m).value ? "Đã lên lịch" : "Vừa xong"} · Công khai</small></div></div>
      <div class="pv-t">${text}</div>${imgs}${link}<div class="pv-f"><span>Thích</span><span>Bình luận</span><span>Chia sẻ</span></div></div>
      ${arr.length > 1 ? `<div class="pv-caption">Bài sẽ đăng lên ${arr.length} nơi</div>` : ""}`;
  };

  /* events */
  m.onclick = (e) => {
    const kb = e.target.closest("[data-kind]");
    if (kb) return setKind(kb.dataset.kind);
    const bgb = e.target.closest("[data-bg]");
    if (bgb) { draft.background = Number(bgb.dataset.bg); $$("[data-bg]", m).forEach((b) => b.classList.toggle("on", b === bgb)); return preview(); }
    const fb = e.target.closest("[data-fmt]");
    if (fb) return setFormat(fb.dataset.fmt);
    const da = e.target.closest("[data-dacc]");
    if (da) { ui.acc = da.dataset.dacc; ui.q = ""; return renderDest(); }
    const dt = e.target.closest("[data-dtab]");
    if (dt) { ui.tab = dt.dataset.dtab; ui.q = ""; return renderDest(); }
    if (e.target.closest("#cmp-dre")) { delete destCache[ui.acc]; destinationsFor(ui.acc, true).then(renderDest).catch((err) => toast(err.message, "bad")); return renderDest(); }
    const up = e.target.closest("[data-unpick]");
    if (up) { picked.delete(up.dataset.unpick); drawList(); renderDest(); return renderPicked(); }
    const rm = e.target.closest("[data-rm]");
    if (rm) { draft.media.splice(Number(rm.dataset.rm), 1); return renderMedia(); }
    const q = e.target.closest("[data-q]");
    if (q) {
      const d = new Date();
      if (q.dataset.q === "1") d.setHours(d.getHours() + 1, d.getMinutes(), 0, 0);
      else if (q.dataset.q === "20") { d.setHours(20, 0, 0, 0); if (d < new Date()) d.setDate(d.getDate() + 1); }
      else { d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0); }
      $("#cmp-at", m).value = toLocalInput(d);
      preview();
    }
  };
  m.onchange = (e) => {
    const raw = e.target.dataset?.t;
    if (raw) {
      const t = JSON.parse(raw);
      e.target.checked ? picked.set(tKey(t), t) : picked.delete(tKey(t));
      renderPicked();
      const c = $(`[data-dacc="${ui.acc}"]`, m);
      if (c) { const n = [...picked.values()].filter((x) => x.accountId === ui.acc).length; let b = $(".cnt", c); if (!n) b?.remove(); else { if (!b) { b = document.createElement("span"); b.className = "cnt"; c.append(b); } b.textContent = n; } }
    }
    if (e.target.id === "cmp-pv") { ui.pv = Number(e.target.value); preview(); }
  };
  $("#cmp-text", m).oninput = preview;
  $("#cmp-url", m).oninput = (e) => { draft.postUrl = e.target.value.trim(); preview(); };
  $("#cmp-link", m).oninput = (e) => { draft.link = e.target.value.trim(); preview(); };
  $("#cmp-file", m).onchange = async (e) => {
    for (const f of e.target.files) {
      const max = f.type.startsWith("video") ? 30 : 4;
      if (f.size > max * 1024 * 1024) { toast(`${f.name} lớn hơn ${max}MB`, "warn"); continue; }
      const dataUrl = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(f); });
      draft.media.push({ name: f.name, type: f.type, dataUrl });
    }
    e.target.value = "";
    renderMedia();
  };
  $("#cmp-x", m).onclick = closeModal;

  const save = async (mode) => {
    const at = $("#cmp-at", m).value;
    const body = {
      kind: draft.kind,
      format: draft.kind === "comment" ? "status" : draft.format,
      link: draft.link,
      background: draft.format === "background" ? draft.background : 0,
      content: $("#cmp-text", m).value,
      media: ["status", "link", "background"].includes(draft.format) ? [] : draft.media,
      postUrl: draft.postUrl,
      targets: [...picked.values()],
    };
    if (mode === "draft") Object.assign(body, { scheduledAt: at ? new Date(at).toISOString() : null, status: "draft" });
    if (mode === "now") Object.assign(body, { scheduledAt: new Date().toISOString(), status: "scheduled" });
    if (mode === "sched") {
      if (!at) return toast("Chọn thời gian đăng trước", "warn");
      if (new Date(at) < new Date()) return toast("Thời gian đăng đã qua", "warn");
      Object.assign(body, { scheduledAt: new Date(at).toISOString(), status: "scheduled" });
    }
    try {
      if (existing) await api("PATCH", `/api/posts/${existing.id}`, body);
      else await api("POST", "/api/posts", body);
      toast(mode === "draft" ? "Đã lưu nháp" : mode === "now" ? "Đã đưa vào hàng chờ đăng" : "Đã hẹn giờ", "ok");
      closeModal();
      await loadAll();
    } catch (err) {
      toast(err.message, "bad");
    }
  };
  const approve = $("#cmp-approve", m);
  if (approve) approve.onclick = async () => {
    try { await api("POST", `/api/posts/${existing.id}/approve`); toast("Đã duyệt, bài sẽ đăng đúng giờ hẹn", "ok"); closeModal(); await loadAll(); }
    catch (err) { toast(err.message, "bad"); }
  };
  $("#cmp-draft", m).onclick = () => save("draft");
  $("#cmp-now", m).onclick = () => save("now");
  $("#cmp-sched", m).onclick = () => save("sched");
  const retry = $("#cmp-retry", m);
  if (retry) retry.onclick = async () => {
    await api("POST", `/api/posts/${existing.id}/publish`, { onlyFailed: true });
    toast("Đã đưa lại vào hàng chờ", "ok");
    closeModal();
    await loadAll();
  };
  const del = $("#cmp-del", m);
  if (del) {
    del.onclick = async () => {
      if (del.dataset.armed !== "1") { del.dataset.armed = "1"; del.textContent = "Bấm lần nữa để xoá"; return; }
      await api("DELETE", `/api/posts/${existing.id}`);
      toast("Đã xoá bài", "ok");
      closeModal();
      await loadAll();
    };
  }

  setKind(draft.kind);
  renderDest();
  renderMedia();
  renderPicked();
}

/* ------------------------------- group feed ------------------------------ */

const gf = { accountId: null, groupId: null };

async function renderGroupFeed() {
  const root = $("#gf-root");
  if (!root) return;
  const fbs = state.accounts.filter((a) => a.platform === "facebook");
  if (!fbs.length) {
    root.innerHTML = `<div class="empty big">Thêm một kênh Facebook để xem bài trong các group đã tham gia.<br/><button class="primary sm" id="gf-add">Thêm kênh</button></div>`;
    $("#gf-add", root).onclick = () => openAddChannel();
    return;
  }
  if (!fbs.some((a) => a.id === gf.accountId)) gf.accountId = fbs[0].id;
  root.innerHTML = `<div class="gf">
    <aside class="gf-side">
      <div class="gf-accs">${fbs.map((a) => `<button class="gf-acc ${a.id === gf.accountId ? "on" : ""}" data-acc="${a.id}" title="${esc(a.label)}">${avatar(a)}</button>`).join("")}</div>
      <input id="gf-q" placeholder="Tìm group…" />
      <div id="gf-groups"><div class="muted"><span class="spin"></span> Đang tải…</div></div>
    </aside>
    <div class="gf-main" id="gf-main"></div>
  </div>`;

  root.onclick = (e) => {
    const a = e.target.closest("[data-acc]");
    if (a) { gf.accountId = a.dataset.acc; gf.groupId = null; return renderGroupFeed(); }
    const g = e.target.closest("[data-gid]");
    if (g) { gf.groupId = g.dataset.gid; $$(".gf-g", root).forEach((x) => x.classList.toggle("on", x === g)); return renderFeedMain(); }
    if (e.target.closest("#gf-load")) return loadGroups(true);
  };

  const loadGroups = async (fresh) => {
    const box = $("#gf-groups", root);
    box.innerHTML = `<div class="muted"><span class="spin"></span> Đang tải…</div>`;
    try {
      let r = await groupsFor(gf.accountId, fresh);
      if (!r.at && !fresh) r = await groupsFor(gf.accountId, true);
      const draw = () => {
        const q = $("#gf-q", root).value.toLowerCase();
        box.innerHTML = r.groups
          .filter((g) => !q || g.name.toLowerCase().includes(q))
          .map((g) => `<button class="gf-g ${g.id === gf.groupId ? "on" : ""}" data-gid="${g.id}">
            ${g.picture ? `<img src="${esc(g.picture)}" alt="" referrerpolicy="no-referrer" />` : `<span class="ph"></span>`}<span>${esc(g.name)}</span></button>`)
          .join("") + `<button class="ghost sm" id="gf-load">Tải lại danh sách</button>`;
      };
      $("#gf-q", root).oninput = draw;
      draw();
    } catch (err) {
      box.innerHTML = `<div class="alert err">${esc(err.message)}</div><button class="ghost sm" id="gf-load">Thử lại</button>`;
    }
    renderFeedMain();
  };
  loadGroups(false);
}

const feedState = {};
function renderFeedMain() {
  const main = $("#gf-main");
  if (!main) return;
  const g = groupCache[gf.accountId]?.groups.find((x) => x.id === gf.groupId);
  if (!g) {
    main.innerHTML = `<div class="empty big">Chọn một group bên trái để xem bài và lên lịch bình luận.</div>`;
    return;
  }
  const scheduled = posts().filter((p) => p.targets.some((t) => t.accountId === gf.accountId && (t.targetId || t.groupId) === g.id));
  main.innerHTML = `
    <div class="gf-head">
      ${g.picture ? `<img src="${esc(g.picture)}" alt="" referrerpolicy="no-referrer" />` : `<span class="ph"></span>`}
      <div><h2>${esc(g.name)}</h2><a href="${esc(g.url)}" target="_blank" rel="noopener">Mở trên Facebook</a></div>
      <div class="spacer"></div>
      <button class="primary sm" id="gf-post">＋ Đăng vào group</button>
    </div>
    <section class="gf-auto" id="gf-autobox"><span class="spin"></span> Đang tải chế độ tự bình luận…</section>
    <div class="gf-comment">
      <h3>Bình luận vào một bài</h3>
      <div class="row"><input id="gf-url" placeholder="Dán link bài viết trong group này" /><button class="sm" id="gf-cm">Viết bình luận</button></div>
    </div>
    <h3>Bài viết trong group</h3>
    <div class="row"><button class="sm" id="gf-read">Đọc 15 bài mới nhất</button><span class="muted">mở trình duyệt nền, mất khoảng 20–40 giây, không tốn credit</span></div>
    <div id="gf-feed" class="feed-list"></div>
    <h3>Đã lên lịch cho group này <span class="muted">${scheduled.length}</span></h3>
    <div class="sched-list">${scheduled.length ? scheduled.map(postChip).join("") : `<p class="muted">Chưa có bài hay bình luận nào.</p>`}</div>`;

  const target = [{ accountId: gf.accountId, type: "group", targetId: g.id, targetName: g.name, picture: g.picture || "" }];
  $("#gf-post", main).onclick = () => openComposer({ targets: target });
  renderAutoBox($("#gf-autobox", main), gf.accountId, g);
  $("#gf-cm", main).onclick = () => {
    const url = $("#gf-url", main).value.trim();
    if (!/^https:\/\/(www|m|web)\.facebook\.com\//.test(url)) return toast("Dán link bài viết Facebook", "warn");
    openComposer({ kind: "comment", postUrl: url, targets: target });
  };
  const feed = $("#gf-feed", main);
  const acc = gf.accountId;
  const key = `${acc}:${g.id}`;
  const btn = $("#gf-read", main);
  const drawFeed = () => {
    const st = feedState[key];
    if (!st) return;
    btn.disabled = st.status === "loading";
    if (st.status === "loading") {
      const sec = Math.round((Date.now() - st.started) / 1000);
      feed.innerHTML = `<div class="gf-wait"><span class="spin"></span> Đang mở Facebook nền và đọc bài… <b>${sec}s</b> <span class="muted">(thường 40–60 giây; có thể chuyển trang khác, kết quả vẫn giữ)</span></div>`;
      return;
    }
    if (st.status === "error") { feed.innerHTML = `<div class="alert err">Đọc bài lỗi: ${esc(st.error)}. Bấm "Đọc lại" để thử lần nữa.</div>`; btn.textContent = "Đọc lại"; return; }
    const list = st.posts;
    btn.textContent = "Đọc lại";
    feed.innerHTML = (list.length ? `<p class="muted">${list.length} bài · đọc lúc ${new Date(st.at).toLocaleTimeString("vi-VN")}</p>` + list.map((p, i) => `<article class="gf-post">
        <div><b>${esc(p.author || "Ẩn danh")}</b> <a class="muted" href="${esc(p.url)}" target="_blank" rel="noopener">mở bài</a></div>
        <div>${esc(String(p.text || p.imgAlt || "(bài không có chữ)").slice(0, 600))}</div>
        ${p.image ? `<img class="gf-pic" src="${esc(p.image)}" alt="" referrerpolicy="no-referrer"/>` : ""}
        <div class="row"><button class="sm" data-cms="${i}">Xem bình luận</button><button class="ghost sm" data-reply="${i}">Bình luận</button></div>
        <div class="gf-cms" id="gf-cms-${i}"></div></article>`).join("") : `<p class="muted">Không đọc được bài nào. Có thể nhóm cần duyệt thành viên, tài khoản chưa vào nhóm, hoặc phiên Facebook đã hết (đăng nhập lại bằng extension).</p>`);
  };
  feed.onclick = async (ev) => {
    const list = feedState[key]?.posts || [];
    const r = ev.target.closest("[data-reply]"), c = ev.target.closest("[data-cms]");
    if (r) return openComposer({ kind: "comment", postUrl: list[r.dataset.reply].url, targets: target });
    if (!c) return;
    const box = $(`#gf-cms-${c.dataset.cms}`, feed);
    c.disabled = true; box.innerHTML = `<span class="spin"></span> Đang đọc bình luận…`;
    try {
      const { comments } = await api("GET", `/api/accounts/${acc}/post-comments?url=${encodeURIComponent(list[c.dataset.cms].url)}`);
      box.innerHTML = comments.length ? comments.map((m) => `<div class="gf-cm ${m.reply ? "reply" : ""}"><b>${esc(m.author)}</b> ${esc(m.text)}${m.img ? ` <a href="${esc(m.img)}" target="_blank" rel="noopener">[ảnh]</a>` : ""}</div>`).join("") : `<p class="muted">Bài chưa có bình luận.</p>`;
    } catch (err) { box.innerHTML = `<div class="alert err">${esc(err.message)}</div>`; }
    c.disabled = false;
  };
  // Kết quả gắn với nhóm chứ không với khung đang hiện: khung bị vẽ lại (tải
  // xong danh sách nhóm, đổi nhóm rồi quay lại) vẫn thấy bài / tiến độ.
  const redrawIfShown = () => { if (gf.accountId === acc && gf.groupId === g.id && document.contains(feed)) drawFeed(); else if (gf.accountId === acc && gf.groupId === g.id) renderFeedMain(); };
  btn.onclick = async () => {
    const fresh = feedState[key]?.status === "done";
    const st = (feedState[key] = { status: "loading", started: Date.now() });
    const tick = setInterval(() => { if (feedState[key] !== st) return clearInterval(tick); if (document.contains(feed)) drawFeed(); }, 1000);
    drawFeed();
    try {
      const { posts: list } = await api("GET", `/api/accounts/${acc}/group-feed/${g.id}${fresh ? "?fresh=1" : ""}`);
      Object.assign(st, { status: "done", posts: list || [], at: Date.now() });
    } catch (err) { Object.assign(st, { status: "error", error: err.message }); }
    clearInterval(tick);
    if (feedState[key] === st) redrawIfShown();
  };
  if (feedState[key]) {
    drawFeed();
    if (feedState[key].status === "loading") {
      const st = feedState[key];
      const tick = setInterval(() => { if (feedState[key] !== st || st.status !== "loading" || !document.contains(feed)) return clearInterval(tick); drawFeed(); }, 1000);
    }
  }
  main.querySelector(".sched-list").onclick = (e) => {
    const c = e.target.closest("[data-post]");
    if (c) openComposer({ postId: c.dataset.post });
  };
}

/* ------------------- tự bình luận bài mới trong một nhóm ------------------- */

const AUTO_HOW = { live: "AI viết và đăng luôn", queue: "AI viết, chờ bạn duyệt ở mục Duyệt", dry: "chỉ thử, không đăng" };
const H_LABEL = { ok: "Đã bình luận", queued: "Chờ duyệt", failed: "Lỗi", skip: "Bỏ qua", scan: "Quét", dry: "Thử" };

async function renderAutoBox(box, accountId, g) {
  if (!box) return;
  let list;
  try { list = await api("GET", "/api/campaigns"); } catch (err) { box.innerHTML = `<div class="alert err">${esc(err.message)}</div>`; return; }
  if (!document.contains(box)) return;
  const c = list.find((x) => x.accountId === accountId && x.groups.some((y) => y.id === g.id));
  const redraw = () => renderAutoBox(box, accountId, g);
  if (!c) {
    box.innerHTML = `<div class="gf-auto-head"><h3>Tự bình luận bài mới</h3><span class="pill">Đang tắt</span></div>
      <p class="muted">Cứ mỗi khoảng thời gian, app đọc bài mới trong nhóm này, AI viết bình luận theo nội dung từng bài và đăng bằng tài khoản đang chọn. Mỗi bài chỉ bình luận một lần.</p>
      <div class="gf-auto-form">
        <label class="field"><span>Quét mỗi</span><select id="ga-int"><option value="15">15 phút</option><option value="30" selected>30 phút</option><option value="60">1 giờ</option><option value="180">3 giờ</option></select></label>
        <label class="field"><span>Tối đa / ngày</span><input id="ga-lim" type="number" min="1" max="50" value="10" /></label>
        <label class="field grow"><span>Chỉ bài có từ khoá (để trống = mọi bài mới)</span><input id="ga-kw" placeholder="vd: cần mua, báo giá, tư vấn" /></label>
      </div>
      <div class="row"><button class="primary sm" id="ga-on">Bật tự bình luận</button><button class="ghost sm" id="ga-more">Tuỳ chỉnh thêm (lời nhắc AI, ảnh, page)…</button></div>`;
    const preset = () => ({ name: "Bình luận AI · " + g.name, accountId, groups: [{ id: g.id, name: g.name }], aiMode: true,
      intervalMin: Number($("#ga-int", box).value), dailyLimit: Number($("#ga-lim", box).value) || 10,
      keywords: $("#ga-kw", box).value.split(/[,\n]/).map((x) => x.trim()).filter(Boolean) });
    $("#ga-more", box).onclick = () => window.__campaigns?.openEditor(null, { ...preset(), active: true });
    $("#ga-on", box).onclick = async (e) => {
      e.currentTarget.disabled = true;
      try {
        const n = await api("POST", "/api/campaigns", { ...preset(), active: true, dryRun: false, confirmLive: true });
        toast("Đã bật tự bình luận, đang quét lượt đầu", "ok");
        api("POST", `/api/campaigns/${n.id}/run`).catch(() => {});
      } catch (err) { toast(err.message, "err"); }
      setTimeout(redraw, 800);
    };
    return;
  }
  const day = new Date().toDateString();
  const today = (c.history || []).filter((h) => ["ok", "queued"].includes(h.status) && new Date(h.at).toDateString() === day).length;
  const next = c.active && c.lastRunAt ? new Date(Date.parse(c.lastRunAt) + c.intervalMin * 60000) : null;
  const hist = (c.history || []).slice(0, 6);
  box.innerHTML = `<div class="gf-auto-head"><h3>Tự bình luận bài mới</h3>
      <span class="pill ${c.active ? "on" : ""}">${c.running ? "Đang quét…" : c.active ? "Đang bật" : "Đang tắt"}</span>
      <div class="spacer"></div>
      <button class="sm" id="ga-run" ${c.running ? "disabled" : ""}>Quét ngay</button>
      <button class="sm ${c.active ? "" : "primary"}" id="ga-tg">${c.active ? "Tắt" : "Bật"}</button>
      <button class="ghost sm" id="ga-edit">Sửa</button></div>
    <p class="muted">Mỗi ${c.intervalMin >= 60 ? c.intervalMin / 60 + " giờ" : c.intervalMin + " phút"} · ${c.keywords.length ? "bài có: " + esc(c.keywords.join(", ")) : "mọi bài mới"} · hôm nay ${today}/${c.dailyLimit} · ${AUTO_HOW[c.how] || ""}${c.lastRunAt ? ` · quét lần cuối ${new Date(c.lastRunAt).toLocaleTimeString("vi-VN")}` : ""}${next ? ` · lần tới ~${next.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}` : ""}</p>
    ${hist.length ? `<div class="gf-auto-hist">${hist.map((h) => `<div><span class="pill sm ${h.status}">${H_LABEL[h.status] || h.status}</span> ${h.url ? `<a href="${esc(h.url)}" target="_blank" rel="noopener">bài</a> ` : ""}${esc(h.text || h.note || h.error || "")} <span class="muted">${new Date(h.at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}</span></div>`).join("")}</div>` : `<p class="muted">Chưa quét lượt nào.</p>`}`;
  $("#ga-edit", box).onclick = () => window.__campaigns?.openEditor(c);
  $("#ga-tg", box).onclick = async () => {
    try { await api("PATCH", `/api/campaigns/${c.id}`, { active: !c.active, confirmLive: true }); toast(c.active ? "Đã tắt" : "Đã bật", "ok"); } catch (err) { toast(err.message, "err"); }
    redraw();
  };
  $("#ga-run", box).onclick = async () => {
    try { await api("POST", `/api/campaigns/${c.id}/run`); toast("Đang quét nhóm, khoảng 1 phút", "ok"); } catch (err) { toast(err.message, "err"); }
    setTimeout(redraw, 1500);
  };
  if (c.running) setTimeout(() => { if (document.contains(box)) redraw(); }, 5000);
}

/* ------------------------------ add channel ------------------------------ */

function openAddChannel() {
  const m = modal(`
    <div class="card-head"><h2>Thêm kênh</h2><div class="spacer"></div><button class="ghost sm" id="ac-x" aria-label="Đóng">✕</button></div>
    <div class="pf-pick">${["facebook", "tiktok", "zalo"].map((p, i) => `<label class="pf-opt"><input type="radio" name="ac-pf" value="${p}" ${i ? "" : "checked"} /><span class="ch-av" data-pf="${p}">${p[0].toUpperCase()}</span>${shortPlatform(p)}</label>`).join("")}</div>
    <div class="methods">
      <section class="method">
        <h3>Dùng extension RevidAPI</h3>
        <p>Đăng nhập trong Chrome của bạn như bình thường. Extension thấy phiên đăng nhập và tự gửi về đây.</p>
        <ol><li>Cài và bật extension RevidAPI</li><li>Mở trang đăng nhập bên dưới, đăng nhập tài khoản</li><li>Quay lại đây, kênh mới sẽ tự xuất hiện</li></ol>
        <button class="primary sm" id="ac-ext">Mở trang đăng nhập</button>
        <div class="wait" id="ac-wait" hidden><span class="spin"></span> Đang chờ extension gửi phiên…</div>
      </section>
      <section class="method">
        <h3>Đăng nhập trực tiếp</h3>
        <p>Mở một cửa sổ trình duyệt riêng cho kênh này (hồ sơ riêng, proxy riêng). Bạn tự đăng nhập; khi xong, cookie được lưu lại. Mật khẩu không được lưu.</p>
        <label class="field"><span>Tên gợi nhớ</span><input id="ac-label" placeholder="vd: Acc bán hàng 2" /></label>
        <label class="field"><span>Proxy (không bắt buộc)</span><input id="ac-proxy" placeholder="http://user:pass@host:port" /></label>
        <button class="sm" id="ac-direct">Mở cửa sổ đăng nhập</button>
        <div class="wait" id="ac-wait2" hidden><span class="spin"></span> Đang chờ đăng nhập…</div>
      </section>
    </div>
    <p class="muted alt">Đã có cookie sẵn? <a href="#" id="ac-paste">Dán cookie thủ công</a></p>`);
  m.classList.remove("xwide");
  const pf = () => $("input[name=ac-pf]:checked", m).value;
  const URLS = { facebook: "https://www.facebook.com/", tiktok: "https://www.tiktok.com/login", zalo: "https://chat.zalo.me/" };
  $("#ac-x", m).onclick = closeModal;
  $("#ac-paste", m).onclick = (e) => { e.preventDefault(); openAddAccount(); };
  $("#ac-ext", m).onclick = () => {
    window.open(URLS[pf()], "_blank", "noopener");
    const before = new Set(state.accounts.map((a) => a.id));
    $("#ac-wait", m).hidden = false;
    const started = Date.now();
    const timer = setInterval(async () => {
      if (!document.body.contains(m) || !$("#ac-wait", m)) return clearInterval(timer);
      await loadAll();
      const fresh = state.accounts.find((a) => !before.has(a.id));
      if (fresh) { clearInterval(timer); toast(`Đã thêm kênh ${fresh.label}`, "ok"); closeModal(); }
      else if (Date.now() - started > 180000) { clearInterval(timer); $("#ac-wait", m).innerHTML = "Chưa nhận được phiên. Kiểm tra extension đã bật và đã đăng nhập xong."; }
    }, 4000);
  };
  $("#ac-direct", m).onclick = async (e) => {
    const btn = e.currentTarget;
    const wait = $("#ac-wait2", m);
    btn.disabled = true;
    btn.textContent = "Đang mở cửa sổ…";
    try {
      const r = await api("POST", "/api/login-sessions", { platform: pf(), label: $("#ac-label", m).value, proxy: $("#ac-proxy", m).value });
      toast(r.message || "Đã mở cửa sổ đăng nhập", "ok");
      wait.hidden = false;
      wait.className = "hint";
      wait.textContent = "Đang chờ đăng nhập…";
      const sid = r.id;
      const started = Date.now();
      const timer = setInterval(async () => {
        if (!document.body.contains(m) || !$("#ac-wait2", m)) return clearInterval(timer);
        let s;
        try {
          s = await api("GET", `/api/login-sessions/${sid}`);
        } catch { return; }
        if (s.status === "done") {
          clearInterval(timer);
          wait.className = "hint ok";
          wait.textContent = s.message || "Đăng nhập thành công";
          await loadAll();
          setTimeout(closeModal, 900);
        } else if (["error", "timeout", "cancelled", "closed"].includes(s.status)) {
          clearInterval(timer);
          wait.className = "hint warn";
          wait.textContent = s.message || "Đăng nhập thất bại";
          btn.disabled = false;
          btn.textContent = "Mở cửa sổ đăng nhập";
        } else {
          wait.textContent = s.message || "Đang chờ đăng nhập…";
          if (Date.now() - started > 11 * 60000) {
            clearInterval(timer);
            wait.className = "hint warn";
            wait.textContent = "Hết thời gian chờ.";
            btn.disabled = false;
            btn.textContent = "Mở cửa sổ đăng nhập";
          }
        }
      }, 2000);
    } catch (err) {
      toast(err.message, "warn");
      btn.disabled = false;
      btn.textContent = "Mở cửa sổ đăng nhập";
    }
  };
}

/* --------------------------------- hooks --------------------------------- */

function currentTab() { return $("#nav button.active")?.dataset.tab; }

window.__planner = {
  openAddChannel,
  openComposer,
  render() {
    const t = currentTab();
    if (t === "calendar") renderCalendar();
    if (t === "groupfeed") renderFeedMain();
  },
  onTab(tab) {
    if (tab === "calendar") renderCalendar();
    if (tab === "groupfeed") renderGroupFeed();
    if (tab === "leads") renderLeads();
  },
};
$("#btn-compose").onclick = () => openComposer({});
// While something is due or publishing, refresh every 8s so results show up.
setInterval(() => {
  const now = Date.now();
  const live = posts().some((p) => p.status === "publishing" || (p.status === "scheduled" && p.scheduledAt && Date.parse(p.scheduledAt) <= now));
  if (live && !document.querySelector("#modal-host.open")) loadAll();
}, 8000);

/* ------------------------------ Săn khách ------------------------------ */

const LEAD_STATUS = ["new", "contacted", "saved", "ignored"];
const LEAD_STATUS_LABEL = { new: "mới", contacted: "đã liên hệ", saved: "đã lưu", ignored: "bỏ qua" };
const INTENT_LABEL = { buyer: "người mua", seller: "người bán", unknown: "—" };

function leadSource(l) {
  const s = l.source || "";
  if (s.startsWith("extension")) return "extension";
  if (l.scanId && l.accountId) return "trình duyệt";
  return s || "—";
}

async function renderLeads() {
  const root = $("#ld-root");
  if (!root) return;
  const [leads, scans, accounts, ext] = await Promise.all([
    api("GET", "/api/leads").catch(() => []),
    api("GET", "/api/lead-scans").catch(() => []),
    api("GET", "/api/accounts").catch(() => []),
    api("GET", "/api/extension/status").catch(() => null),
  ]);
  const fb = accounts.filter((a) => a.platform === "facebook");
  const withPhone = leads.filter((l) => (l.phones || []).length).length;
  const extLeads = leads.filter((l) => leadSource(l) === "extension").length;

  root.innerHTML = `
    <div class="panel">
      <h3>Săn khách trong nhóm Facebook</h3>
      <p class="dim">Quét bài trong nhóm theo từ khoá, bắt số điện thoại Việt Nam, lưu lead và xuất CSV.
      Có hai cách quét: <b>qua extension</b> (dùng tab Facebook đang đăng nhập của bạn — nhanh, không mở trình duyệt ẩn)
      hoặc <b>qua server</b> (mở Chrome ẩn bằng profile của tài khoản đã lưu).</p>
      <div class="row">
        <select id="ld-acc">${fb.map((a) => `<option value="${a.id}">${esc(a.label)}</option>`).join("")}</select>
        <select id="ld-group" style="max-width:320px"><option value="">Đang tải nhóm…</option></select>
        <input id="ld-group-other" placeholder="Dán link nhóm" style="width:220px" hidden>
        <input id="ld-kw" placeholder="Từ khoá, cách nhau dấu phẩy (vd: cần, mua, tìm)" style="flex:1">
        <label class="chk"><input type="checkbox" id="ld-cmt" checked> đọc bình luận</label>
        <button class="primary" id="ld-scan">Quét bằng server</button>
      </div>
      <div id="ld-scanmsg" class="dim"></div>
      <div class="row" style="margin-top:8px;gap:14px">
        <span class="dim">Lead: <b>${leads.length}</b></span>
        <span class="dim">Có SĐT: <b>${withPhone}</b></span>
        <span class="dim">Từ extension: <b>${extLeads}</b></span>
        <span class="dim">Lượt quét: <b>${scans.length}</b></span>
        ${ext ? `<span class="dim">Op đã ghi: <b>${ext.customOps}</b></span>` : ""}
      </div>
    </div>
    <div class="panel">
      <h3>Quét bằng extension <span class="dim" style="font-size:12px;font-weight:400">— nhanh nhất, dùng tab đang đăng nhập</span></h3>
      <ol class="dim" style="margin:6px 0 0 18px;line-height:1.7">
        <li>Cài extension: mở <code>chrome://extensions</code> → bật <i>Developer mode</i> → <i>Load unpacked</i> → chọn thư mục thư mục tiện ích Chrome đã giải nén
            (hoặc giải nén <code>dist/revidapi-social-extension.zip</code>).</li>
        <li>Mở nhóm Facebook cần săn khách, bấm icon extension → mục <b>Săn khách</b> → <b>Quét nhóm → đẩy lead</b>.</li>
        <li>Extension đọc feed bằng <b>GraphQL nội bộ của Facebook</b> (tự học <code>doc_id</code> từ chính request Facebook gửi, không hard-code)
            nên nhanh và sâu hơn đọc DOM; nếu chưa học được thì tự rơi về đọc DOM. Muốn extension học nhanh, cứ cuộn feed nhóm một lượt rồi quét.</li>
        <li>Lead tự chảy về bảng bên dưới. Extension có hạn mức an toàn/ngày: 1200 đọc bài · 600 đọc bình luận · 30 đẩy bài · 10 vào nhóm.</li>
      </ol>
      <div class="row" style="margin-top:8px">
        <a class="sm" href="/revidapi-social-extension.zip" download>⬇ Tải bản extension mới nhất (v1.4.0)</a>
      </div>
    </div>
    <div class="panel">
      <h3>Lead (${leads.length}) <a href="/api/leads/export.csv" class="sm">⬇ CSV</a></h3>
      <table class="tbl" id="ld-tbl">
        <thead><tr><th>Ngày</th><th>Tác giả</th><th>SĐT</th><th>Nội dung</th><th>Ý định</th><th>Nguồn</th><th>Trạng thái</th><th></th></tr></thead>
        <tbody>
          ${leads.map((l) => `
            <tr>
              <td class="dim">${new Date(l.at).toLocaleDateString("vi-VN")}</td>
              <td>${esc(l.author) || "<span class=dim>—</span>"}</td>
              <td>${(l.phones || []).map((p) => `<a href="tel:${p}">${p}</a>`).join(" ") || "<span class=dim>—</span>"}</td>
              <td class="wrap">${l.postUrl ? `<a href="${l.postUrl}" target="_blank">↗</a>` : ""} ${esc((l.text || "").slice(0, 120))}</td>
              <td class="dim">${INTENT_LABEL[l.intent] || "—"}</td>
              <td class="dim">${leadSource(l)}</td>
              <td><select data-lead="${l.id}" class="ld-st">
                ${LEAD_STATUS.map((s) => `<option value="${s}" ${l.status === s ? "selected" : ""}>${LEAD_STATUS_LABEL[s]}</option>`).join("")}
              </select></td>
              <td><button class="sm ld-del" data-lead="${l.id}">✕</button></td>
            </tr>`).join("") || `<tr><td colspan="8" class="dim">Chưa có lead nào. Quét một nhóm để bắt đầu.</td></tr>`}
        </tbody>
      </table>
    </div>
    ${scans.length ? `
    <div class="panel">
      <h3>Lịch sử quét (${scans.length})</h3>
      <table class="tbl">
        <thead><tr><th>Lúc</th><th>Nguồn</th><th>Nhóm</th><th>Đã quét</th><th>Khớp</th><th>Lead mới</th><th>Trạng thái</th></tr></thead>
        <tbody>
          ${scans.slice(0, 20).map((s) => `
            <tr>
              <td class="dim">${new Date(s.at).toLocaleString("vi-VN")}</td>
              <td class="dim">${esc(s.source || (s.accountId ? "trình duyệt" : "—"))}</td>
              <td class="dim" data-gid="${esc(s.groupId || "")}">${esc(s.groupId || "—")}</td>
              <td>${s.scanned ?? "—"}</td>
              <td>${s.found ?? "—"}</td>
              <td>${s.newLeads ?? "—"}</td>
              <td class="dim">${esc(s.status || "")}${s.error ? ` · ${esc(s.error.slice(0, 60))}` : ""}</td>
            </tr>`).join("")}
        </tbody>
      </table>
    </div>` : ""}`;
  const gName = {};
  const fillGroups = async (fresh) => {
    const sel = $("#ld-group");
    if (!sel || !$("#ld-acc")?.value) { if (sel) sel.innerHTML = `<option value="">Chưa có tài khoản Facebook</option>`; return; }
    sel.innerHTML = `<option value="">Đang tải nhóm…</option>`;
    try {
      let r = await groupsFor($("#ld-acc").value, fresh);
      if (!r.at && !fresh) r = await groupsFor($("#ld-acc").value, true);
      r.groups.forEach((g) => { gName[g.id] = g.name; });
      sel.innerHTML = (r.groups.length ? `<option value="">— Chọn nhóm (${r.groups.length}) —</option>` : `<option value="">Chưa lấy được nhóm nào</option>`)
        + r.groups.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join("")
        + `<option value="__other">Nhóm khác (dán link)…</option><option value="__reload">↻ Tải lại danh sách nhóm</option>`;
    } catch (e) { sel.innerHTML = `<option value="">Lỗi tải nhóm: ${esc(e.message)}</option><option value="__other">Nhóm khác (dán link)…</option><option value="__reload">↻ Thử lại</option>`; }
    root.querySelectorAll("td[data-gid]").forEach((td) => { if (gName[td.dataset.gid]) td.textContent = gName[td.dataset.gid]; });
  };
  $("#ld-acc").onchange = () => fillGroups(false);
  $("#ld-group").onchange = (e) => {
    if (e.target.value === "__reload") { e.target.value = ""; return fillGroups(true); }
    $("#ld-group-other").hidden = e.target.value !== "__other";
  };
  fillGroups(false);
  $("#ld-scan").onclick = async () => {
    const btn = $("#ld-scan");
    const pickedRaw = $("#ld-group").value === "__other" ? $("#ld-group-other").value.trim() : $("#ld-group").value;
    const groupId = (pickedRaw.match(/groups\/([^/?#]+)/) || [])[1] || pickedRaw;
    if (!groupId || groupId.startsWith("__")) { $("#ld-scanmsg").textContent = "Chọn một nhóm trong danh sách (hoặc chọn Nhóm khác rồi dán link)."; return; }
    btn.disabled = true; $("#ld-scanmsg").textContent = "Đang quét… (mở Chrome headless, có thể mất 1-2 phút)";
    try {
      const r = await api("POST", "/api/lead-scans", {
        accountId: $("#ld-acc").value,
        groupId,
        keywords: $("#ld-kw").value.split(",").map((s) => s.trim()).filter(Boolean),
        readComments: $("#ld-cmt").checked,
        limit: 15,
      });
      $("#ld-scanmsg").textContent = `Xong: quét ${r.scanned} bài, khớp ${r.found}, lead mới ${r.newLeads}.`;
      setTimeout(renderLeads, 600);
    } catch (e) {
      $("#ld-scanmsg").textContent = "Lỗi: " + (/failed to fetch/i.test(e.message) ? "mất kết nối tới app local (app vừa khởi động lại hoặc đã tắt). Đợi vài giây rồi bấm quét lại." : e.message);
      btn.disabled = false;
    }
  };
  for (const sel of root.querySelectorAll(".ld-st")) {
    sel.onchange = () => api("PATCH", `/api/leads/${sel.dataset.lead}`, { status: sel.value }).catch((e) => alert(e.message));
  }
  for (const b of root.querySelectorAll(".ld-del")) {
    b.onclick = () => confirm("Xoá lead này?") && api("DELETE", `/api/leads/${b.dataset.lead}`).then(renderLeads).catch((e) => alert(e.message));
  }
}
