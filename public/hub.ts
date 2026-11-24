/**
 * Điều hướng 6 khu + thanh mục con + công tắc chế độ chăm sóc + hàng chờ duyệt.
 *
 * Trước đây thanh bên có 32 mục rời nhau. Giờ gom thành 6 khu theo việc người
 * dùng cần làm; mỗi khu có hàng mục con ở đầu trang. Các nút cũ vẫn nằm trong
 * #nav (ẩn) để badge và mã cũ chạy như trước.
 */
const { $, $$, api, esc, toast, goto } = window.__app;

const HUBS = [
  { id: "today", ico: "◈", name: "Hôm nay", tabs: [["duyet", "Chờ duyệt"], ["overview", "Tổng quan"], ["orchestrator", "Đang chạy"], ["jobs", "Hàng đợi"], ["logs", "Nhật ký"]] },
  { id: "post", ico: "✍", name: "Đăng bài", tabs: [["calendar", "Lịch đăng"], ["jv-write", "Viết bài bằng AI"], ["lab-research", "Nghiên cứu trước khi đăng"], ["mk-rotate", "Đăng nhóm xoay vòng"], ["mk-bump", "Úp bài"], ["jv-skills", "Mẫu bài viết"], ["dung-video", "Dựng video"], ["lab-video", "Video Lab"]] },
  // Mục có views = nhiều trang cũ gộp làm một; chọn trang con bằng thanh nhỏ ngay dưới.
  { id: "find", ico: "⌖", name: "Tìm khách", tabs: [
    ["mk-groups", "Săn nhóm", [["mk-groups", "Tìm & vào nhóm, quét từ khoá"], ["groupfeed", "Đọc bài mới trong nhóm"]]],
    ["mk-leads", "Khách tiềm năng", [["mk-leads", "Cần trả lời (AI chấm)"], ["leads", "Tất cả khách & SĐT"]]],
    ["mk-radar", "Radar bình luận"],
    ["campaigns", "Bình luận & tương tác", [["campaigns", "Tự bình luận theo lịch"], ["engage", "Thả tim / bình luận một lượt"]]],
  ] },
  { id: "inbox", ico: "✉", name: "Hộp thư", tabs: [["inbox:message", "Tin nhắn"], ["inbox:comment", "Bình luận"], ["kenh-chat", "Zalo · Telegram"], ["chamkhach", "Chăm khách"], ["jv-rm", "Nhắn lại khách cũ"], ["jv-chatbot", "Chatbot"]] },
  { id: "ai", ico: "✦", name: "Trợ lý AI", tabs: [["agent", "Trợ lý AI"], ["lab-biz", "Hồ sơ thương hiệu"], ["jv-brain", "Bộ não"]] },
  { id: "setup", ico: "⚙", name: "Thiết lập", tabs: [["accounts", "Tài khoản"], ["settings", "Cài đặt & API key"], ["jv-hooks", "Webhook"], ["ops", "Tính năng"]] },
];
const HINT = {
  tay: "Bạn tự trả lời và đăng. AI không soạn sẵn, không gửi gì.",
  duyet: "AI soạn sẵn câu trả lời, bài, tin chăm khách. Không gì được gửi khi bạn chưa bấm Duyệt.",
  "tu-dong": "AI tự trả lời và gửi trong giới hạn mỗi ngày ở Trợ lý AI. Bạn vẫn xem lại được ở Nhật ký.",
};

const split = (key) => key.split(":");
const viewsOf = (t) => t[2] || [[t[0], t[1]]];
const owns = (t, key) => viewsOf(t).some(([k]) => k === key);
let pending = 0;
let mode = "duyet";

/* -------------------------------- khung -------------------------------- */
const nav = $("#nav");
[...nav.children].forEach((el) => el.classList.add("nav-old"));
const hubBox = document.createElement("div");
hubBox.className = "hubs";
hubBox.innerHTML = HUBS.map((h) => `<button class="hub" data-hub="${h.id}"><span class="ico">${h.ico}</span> ${h.name} <span class="badge" data-hub-badge="${h.id}" hidden>0</span></button>`).join("");
nav.prepend(hubBox);

const sub = document.createElement("div");
sub.className = "subtabs";
sub.setAttribute("role", "tablist");
$(".topbar").after(sub);
const vseg = document.createElement("div");
vseg.className = "viewseg";
vseg.hidden = true;
sub.after(vseg);

const care = document.createElement("div");
care.className = "care";
care.innerHTML = `<span class="care-label">Chế độ</span>
  <div class="care-seg" role="radiogroup" aria-label="Chế độ chăm sóc">
    <button data-mode="tay" role="radio">Tự tay</button>
    <button data-mode="duyet" role="radio">AI soạn, tôi duyệt</button>
    <button data-mode="tu-dong" role="radio">AI tự làm</button>
  </div>`;
$("#btn-compose").before(care);

function currentTab() {
  const s = $(".tab.active");
  if (!s) return "overview";
  return s.dataset.tab === "inbox" ? `inbox:${window.__inboxKind || "message"}` : s.dataset.tab;
}
function hubOf(key) {
  return HUBS.find((h) => h.tabs.some((t) => owns(t, key))) || HUBS[0];
}
function open(key) {
  const [tab, kind] = split(key);
  goto(tab, kind);
  if (tab === "duyet") renderDuyet();
}

function paint() {
  const key = currentTab();
  const hub = hubOf(key);
  $$(".hub", hubBox).forEach((b) => b.classList.toggle("active", b.dataset.hub === hub.id));
  const html = hub.tabs.map((t) => {
    const on = owns(t, key);
    const n = viewsOf(t).reduce((s, [k]) => s + badgeOf(k), 0);
    return `<button role="tab" data-key="${t[0]}" class="${on ? "active" : ""}" aria-selected="${on}">${esc(t[1])}${n ? ` <span class="badge">${n}</span>` : ""}</button>`;
  }).join("");
  if (sub.innerHTML !== html) sub.innerHTML = html;
  const cur = hub.tabs.find((t) => owns(t, key));
  const vhtml = cur?.[2] ? cur[2].map(([k, label]) => `<button data-key="${k}" class="${k === key ? "on" : ""}">${esc(label)}${badgeOf(k) ? ` <span class="badge">${badgeOf(k)}</span>` : ""}</button>`).join("") : "";
  if (vseg.innerHTML !== vhtml) vseg.innerHTML = vhtml;
  if (vseg.hidden !== !vhtml) vseg.hidden = !vhtml;
  for (const h of HUBS) {
    const n = h.tabs.reduce((s, t) => s + viewsOf(t).reduce((a, [k]) => a + badgeOf(k), 0), 0);
    const el = $(`[data-hub-badge="${h.id}"]`);
    // Chỉ ghi khi đổi, không thì observer trên #nav tự kích lại mãi.
    if (el.hidden !== !n) el.hidden = !n;
    if (el.textContent !== String(n)) el.textContent = n;
  }
}

// Badge của mục con đọc từ nút cũ (mã cũ vẫn cập nhật chúng).
function badgeOf(key) {
  if (key === "duyet") return pending;
  const [tab, kind] = split(key);
  const b = $(`#nav .nav-old[data-tab="${tab}"]${kind ? `[data-kind="${kind}"]` : ""} .badge, #nav .nav-old [data-tab="${tab}"]${kind ? `[data-kind="${kind}"]` : ""} .badge`);
  if (!b || b.hidden) return 0;
  const n = parseInt(b.textContent, 10);
  return Number.isFinite(n) && n > 0 && tab !== "accounts" && tab !== "ops" ? n : 0;
}

hubBox.onclick = (e) => {
  const b = e.target.closest(".hub");
  if (!b) return;
  const hub = HUBS.find((h) => h.id === b.dataset.hub);
  const first = hub.id === "today" && !pending ? "overview" : hub.tabs[0][0];
  open(first);
};
sub.onclick = vseg.onclick = (e) => {
  const b = e.target.closest("button[data-key]");
  if (b) open(b.dataset.key);
};

new MutationObserver(paint).observe($(".main"), { subtree: true, attributes: true, attributeFilter: ["class", "hidden"], childList: false });
new MutationObserver(paint).observe(nav, { subtree: true, characterData: true, childList: true });

/* --------------------------- chế độ chăm sóc --------------------------- */
function paintCare() {
  $$(".care-seg button", care).forEach((b) => {
    const on = b.dataset.mode === mode;
    b.classList.toggle("on", on);
    b.setAttribute("aria-checked", on);
    b.title = HINT[b.dataset.mode];
  });
  care.dataset.mode = mode;
}
care.onclick = async (e) => {
  const b = e.target.closest("button[data-mode]");
  if (!b || b.dataset.mode === mode) return;
  try {
    const r = await api("POST", "/api/cham-soc", { mode: b.dataset.mode });
    mode = r.mode;
    paintCare();
    toast(`Đã chuyển sang "${r.label}". ${HINT[mode]}`, "ok");
    if (currentTab() === "duyet") renderDuyet();
  } catch (err) {
    toast(err.message, "bad");
  }
};

/* ------------------------------ chờ duyệt ------------------------------ */
const KIND = { agent: "Trợ lý AI", post: "Bài viết", outreach: "Chăm khách", inbox: "Hộp thư" };
const root = $("#duyet-root");
let items = [];

async function refreshCount() {
  try {
    const r = await api("GET", "/api/cham-soc");
    pending = r.pending;
    mode = r.mode;
    paintCare();
    paint();
  } catch {}
}

async function renderDuyet() {
  let r;
  try { r = await api("GET", "/api/duyet"); } catch (err) { root.innerHTML = `<div class="empty big">${esc(err.message)}</div>`; return; }
  items = r.items;
  pending = items.length;
  mode = r.mode;
  paintCare();
  paint();
  const head = `<div class="dy-head card">
      <div><h3>${esc(r.label)}</h3><p>${esc(HINT[r.mode])}</p></div>
      ${items.length > 1 ? `<button class="sm" id="dy-all">Duyệt tất cả (${items.length})</button>` : ""}
    </div>`;
  if (!items.length) {
    root.innerHTML = head + `<div class="empty big">Không có gì chờ duyệt. Khi AI soạn câu trả lời, bài viết hay tin chăm khách, chúng sẽ hiện ở đây trước khi gửi.</div>`;
    return;
  }
  root.innerHTML = head + `<div class="dy-list">${items.map((x) => `
    <article class="dy-item" data-id="${esc(x.id)}">
      <div class="dy-meta"><span class="pill dy-${x.kind}">${KIND[x.kind] || x.kind}</span><b>${esc(x.title)}</b><span class="muted">${x.at ? new Date(x.at).toLocaleString("vi-VN") : ""}</span></div>
      ${x.note ? `<div class="dy-note">${esc(x.note)}</div>` : ""}
      ${x.kind === "agent" && !/^".*"$/.test(x.text) && x.title !== "Trả lời khách" ? `<div class="dy-text">${esc(x.text)}</div>` : `<textarea class="dy-edit" id="dy-${esc(x.id)}" rows="3">${esc(x.text)}</textarea>`}
      <div class="dy-act"><button class="ghost sm" data-a="bo">Bỏ qua</button><button class="primary sm" data-a="ok">Duyệt &amp; gửi</button></div>
    </article>`).join("")}</div>`;
}

async function decide(id, a, el) {
  const ta = el?.querySelector("textarea");
  const btns = el ? [...el.querySelectorAll("button")] : [];
  btns.forEach((b) => (b.disabled = true));
  try {
    await api("POST", `/api/duyet/${encodeURIComponent(id)}/${a}`, a === "ok" && ta ? { text: ta.value } : {});
    if (el) el.remove();
    return true;
  } catch (err) {
    toast(err.message, "bad");
    btns.forEach((b) => (b.disabled = false));
    return false;
  }
}

root.onclick = async (e) => {
  if (e.target.id === "dy-all") {
    e.target.disabled = true;
    let n = 0;
    for (const el of $$(".dy-item", root)) if (await decide(el.dataset.id, "ok", el)) n++;
    toast(`Đã duyệt ${n} mục`, "ok");
    return renderDuyet();
  }
  const b = e.target.closest("button[data-a]");
  if (!b) return;
  const el = b.closest(".dy-item");
  if (await decide(el.dataset.id, b.dataset.a, el)) {
    toast(b.dataset.a === "ok" ? "Đã duyệt" : "Đã bỏ qua", "ok");
    renderDuyet();
  }
};

paintCare();
paint();
refreshCount();
setInterval(refreshCount, 30_000);
window.__hub = { open }; // vỏ React nhúng trang này qua /cu/#<khoá> (khoá dạng "inbox:message")
