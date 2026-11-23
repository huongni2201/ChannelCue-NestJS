/* Bảng điều phối hợp nhất: mọi việc đang treo, gắn nhãn ai khởi xướng. */
const { $, api, esc, toast } = window.__app;

const TABS = ["orchestrator"];
const WHO = {
  human: { label: "Người điều phối", short: "Người", ico: "👤" },
  ai: { label: "Trợ lý AI", short: "AI", ico: "✦" },
  schedule: { label: "Lịch tự động", short: "Lịch", ico: "⏱" },
};
const KIND_ICO = {
  post: "✎", comment: "💬", campaign: "◎", engagement: "♥",
  outreach: "✉", agentRun: "✦", job: "⟳", inbox: "📥",
};
const LIVE = new Set(["publishing", "running", "sending", "queued", "active", "approved"]);

let current = "";
let timer = null;
let filter = "";

const fmt = (iso) => {
  if (!iso) return "—";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "—";
  return new Date(t).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
};
const rel = (iso) => {
  const t = Date.parse(iso || "");
  if (Number.isNaN(t)) return "";
  const d = t - Date.now();
  const a = Math.abs(d);
  const unit = a < 60_000 ? ["giây", 1000] : a < 3_600_000 ? ["phút", 60_000] : a < 86_400_000 ? ["giờ", 3_600_000] : ["ngày", 86_400_000];
  const n = Math.round(a / unit[1]);
  return d >= 0 ? `${n} ${unit[0]} nữa` : `${n} ${unit[0]} trước`;
};

function rowHtml(r) {
  const w = WHO[r.who] || WHO.human;
  const live = LIVE.has(r.status) ? " live" : "";
  const acct = r.account?.label ? `<span class="orc-acct">${esc(r.account.label)}</span>` : "";
  const note = r.note ? `<div class="orc-note">${esc(r.note)}</div>` : "";
  return `<div class="orc-row who-${esc(r.who)}${live}" data-href="${esc(r.href || "")}">
    <div class="orc-ico" title="${esc(w.label)}">${KIND_ICO[r.kind] || "•"}</div>
    <div class="orc-main">
      <div class="orc-title"><b>${esc(r.title || "(không tiêu đề)")}</b><span class="orc-kind">${esc(r.kindLabel)}</span></div>
      <div class="orc-meta">${esc(r.detail || "")}${r.detail && acct ? " · " : ""}${acct}</div>
      ${note}
    </div>
    <div class="orc-side">
      <span class="orc-st s-${esc(r.status)}">${esc(r.statusLabel || r.status)}</span>
      <span class="orc-time" title="${esc(r.at || "")}">${esc(rel(r.at) || fmt(r.at))}</span>
    </div>
  </div>`;
}

/**
 * Khối "Hàng đợi công việc": trạng thái thật của bộ thực thi + sức khoẻ vòng lặp nền.
 *
 * Vì sao hiển thị cả tình trạng vòng lặp: nếu vòng lặp nền chết thì không có việc
 * nào được nhặt ra chạy, mà giao diện vẫn hiện "0 việc đang chờ" trông như bình
 * thường. Người vận hành phải thấy được "vòng lặp đang tắt" mới xử lý kịp.
 */
function queueBlock(qs) {
  if (!qs) {
    return `<div class="card"><p class="muted">Không đọc được hàng đợi công việc (máy chủ chưa bật bộ thực thi).</p></div>`;
  }
  const s = qs.byStatus || {};
  const cb = qs.byCreatedBy || {};
  const loop = qs.loop || {};
  const tickers = Array.isArray(qs.tickers) ? qs.tickers : [];
  const failing = tickers.filter((t) => t.lastError);
  const alive = loop.running ? "on" : "off";
  const loopTxt = loop.running
    ? `Đang chạy · nhịp ${Math.round((loop.tickMs || 10_000) / 1000)} giây · đã ${loop.ticks || 0} nhịp`
    : "ĐÃ DỪNG — không việc nào được nhặt ra chạy";

  const cells = [
    ["Đang chờ", s.queued || 0, "queued"],
    ["Đang chạy", s.running || 0, "running"],
    ["Tạm hoãn", s.blocked || 0, "blocked"],
    ["Xong", s.done || 0, "done"],
    ["Hỏng", (s.failed || 0) + (s.dead || 0), "failed"],
  ]
    .map(([label, n, cls]) => `<div class="q-cell q-${cls}"><div class="q-num">${n}</div><div class="q-lbl">${label}</div></div>`)
    .join("");

  const src = [["human", "Người"], ["ai", "AI"], ["schedule", "Lịch"]]
    .map(([k, label]) => `<span class="q-src">${label}: <b>${cb[k] || 0}</b></span>`)
    .join("");

  const lockNote = qs.lockedAccounts
    ? `<span class="q-lock">🔒 ${qs.lockedAccounts} kênh đang bận</span>`
    : "";

  const failNote = failing.length
    ? `<div class="alert warn sm">${failing.length} bộ nền đang lỗi: ${esc(failing.map((t) => t.label || t.name).join(", "))}. Việc của bộ đó sẽ không tự chạy.</div>`
    : "";

  return `<div class="card q-card">
    <div class="q-head">
      <b>Hàng đợi công việc</b>
      <span class="q-loop ${alive}">${esc(loopTxt)}</span>
    </div>
    <div class="q-grid">${cells}</div>
    <div class="q-foot">${src}${lockNote}<span class="muted">${tickers.length} bộ nền · ${tickers.length - failing.length} chạy tốt</span></div>
    ${failNote}
  </div>`;
}

async function render(root) {
  const q = filter ? `?who=${encodeURIComponent(filter)}` : "";
  let data;
  try {
    data = await api("GET", `/api/orchestrator${q}`);
  } catch (e) {
    root.innerHTML = `<div class="alert err">Không tải được bảng điều phối: ${esc(e.message)}</div>`;
    return;
  }
  let next = null;
  try { next = (await api("GET", "/api/orchestrator/next"))?.next || null; } catch {}

  // Hàng đợi công việc thật (src/tasks.js). Khác bảng phía trên: bảng trên là ẢNH
  // CHỤP mọi thứ đang treo ở các kho dữ liệu cũ; đây là hàng đợi mà bộ thực thi
  // thật sự nhặt việc ra chạy, có khoá kênh và đếm lượt thử lại.
  let qs = null;
  try { qs = await api("GET", "/api/tasks/stats"); } catch {}
  const c = data.counts || {};
  const chips = [["", "Tất cả", c.total], ["human", "Người", c.human], ["ai", "AI", c.ai], ["schedule", "Lịch", c.schedule]]
    .map(([k, label, n]) => `<button class="orc-chip ${filter === k ? "on" : ""}" data-who="${k}">${label} <b>${n || 0}</b></button>`)
    .join("");

  const nextLine = next
    ? `<div class="card orc-next"><span class="orc-next-ico">⏭</span><div><b>Tiếp theo:</b> ${esc(next.what)}</div><div class="spacer"></div><span class="muted">${esc(fmt(next.at))} · ${esc(rel(next.at))}</span></div>`
    : `<div class="card orc-next"><span class="orc-next-ico">✓</span><div class="muted">Không có việc nào đang hẹn giờ. Hàng đợi trống.</div></div>`;

  const rows = data.rows || [];
  const list = rows.length
    ? `<div class="orc-list">${rows.map(rowHtml).join("")}</div>`
    : `<div class="card"><p class="muted">Không có việc nào${filter ? " thuộc nhóm này" : ""}. Mọi thứ đã xử lý xong.</p></div>`;

  root.innerHTML = `
    <div class="cp-top">
      <p class="muted">Mọi việc đang treo trong hệ thống — gộp từ bài hẹn giờ, chiến dịch, tương tác, chăm khách, lượt chạy AI, job tự động và hộp thư. Mỗi dòng gắn nhãn <b>ai</b> khởi xướng.</p>
      <button class="sm" id="orc-refresh">↻ Làm mới</button>
    </div>
    <div class="orc-stats">
      <div class="card orc-stat"><div class="stat-label">Tổng việc đang treo</div><div class="orc-num">${c.total || 0}</div></div>
      <div class="card orc-stat live"><div class="stat-label">Đang chạy ngay</div><div class="orc-num">${c.live || 0}</div></div>
      <div class="card orc-stat who-human"><div class="stat-label">Người điều phối</div><div class="orc-num">${c.human || 0}</div></div>
      <div class="card orc-stat who-ai"><div class="stat-label">Trợ lý AI</div><div class="orc-num">${c.ai || 0}</div></div>
      <div class="card orc-stat who-schedule"><div class="stat-label">Lịch tự động</div><div class="orc-num">${c.schedule || 0}</div></div>
    </div>
    ${nextLine}
    ${queueBlock(qs)}
    <div class="orc-chips">${chips}</div>
    ${list}
    <p class="note">Tự làm mới mỗi 5 giây khi đang mở tab này. Nhấn một dòng để tới màn hình tương ứng.</p>`;

  $("#orc-refresh", root)?.addEventListener("click", () => refresh(true));
  for (const b of root.querySelectorAll(".orc-chip")) {
    b.addEventListener("click", () => { filter = b.dataset.who || ""; refresh(); });
  }
  for (const r of root.querySelectorAll(".orc-row")) {
    const href = r.dataset.href || "";
    if (!href) continue;
    r.style.cursor = "pointer";
    r.addEventListener("click", () => window.__app.goto?.(href.replace("#", "")));
  }
}

async function refresh(showToast = false) {
  if (!current) return;
  const root = $(`#${current}-root`);
  if (!root) return;
  if (document.querySelector("#modal-host.open")) return;
  await render(root);
  if (showToast) toast("Đã làm mới", "ok");
  badge();
}

async function badge() {
  try {
    const b = await api("GET", "/api/orchestrator/badges");
    for (const el of [document.getElementById("badge-orchestrator")]) {
      if (!el) continue;
      const n = Number(b.live || 0) || 0;
      el.textContent = String(n);
      el.hidden = !n;
      el.title = `${b.total || 0} việc đang treo, ${n} đang chạy`;
    }
  } catch {}
}

window.__orchestrator = {
  onTab(tab) {
    clearInterval(timer);
    current = TABS.includes(tab) ? tab : "";
    if (!current) return;
    refresh();
    timer = setInterval(refresh, 5000);
  },
  refresh,
  badge,
};
