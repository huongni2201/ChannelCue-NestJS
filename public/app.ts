const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const state = {
  platforms: [],
  accounts: [],
  jobs: [],
  packs: {},
  logs: [],
  settings: {},
  selectedPlatform: null,
  selectedOp: null,
  filterPlatform: "",
};

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function toast(message, kind = "") {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = message;
  $("#toasts").append(el);
  setTimeout(() => el.remove(), 4200);
}

function modal(html) {
  const host = $("#modal-host");
  $("#modal").className = "modal wide";
  $("#modal").innerHTML = html;
  host.classList.add("open");
  host.onclick = (e) => {
    if (e.target === host) closeModal();
  };
  return $("#modal");
}
function closeModal() {
  $("#modal-host").classList.remove("open");
  $("#modal").innerHTML = "";
}

/* ------------------------------- navigation ------------------------------ */

const TITLES = {
  engage: "Thả cảm xúc và bình luận hàng loạt",
  inbox: "Hộp thư — tin nhắn & bình luận",
  agent: "Trợ lý AI tự vận hành",
  campaigns: "Tự bình luận trong group",
  duyet: "Chờ duyệt",
  overview: "Tổng quan",
  accounts: "Tài khoản",
  ops: "Tính năng",
  jobs: "Hàng đợi",
  logs: "Nhật ký",
  settings: "Cài đặt",
  calendar: "Lịch đăng",
  groupfeed: "Bài trong group",
  chamkhach: "Chăm khách — nhắn tin riêng cho từng lead",
  "jv-brain": "Bộ não", "jv-chatbot": "Chatbot", "jv-write": "Trợ lý AI đăng bài — viết bài, tạo ảnh/video", "jv-skills": "Kỹ năng", "lab-biz": "Hồ sơ doanh nghiệp", "lab-research": "Nghiên cứu AI", "lab-video": "Video Lab — phân tích & làm lại",
  "kenh-chat": "Hộp chat Zalo · Telegram · Fanpage", "dung-video": "Dựng video",
  "jv-rm": "Remarketing — nhắn lại cho khách",
  "mk-rotate": "Đăng nhóm xoay vòng", "mk-radar": "Radar bình luận", "mk-leads": "Khách tiềm năng", "mk-bump": "Úp bài tự động", "mk-groups": "Săn nhóm & bài",
  "jv-hooks": "Tích hợp (webhook)",
  orchestrator: "Bảng điều phối — mọi việc đang chạy",
};

function goto(tab, kind) {
  if (tab === "inbox") window.__inboxKind = kind || window.__inboxKind || "message";
  $$("#nav button").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab && (!b.dataset.kind || b.dataset.kind === window.__inboxKind)));
  if (tab === "settings") window.__keyStatus?.();
  $$(".tab").forEach((s) => s.classList.toggle("active", s.dataset.tab === tab));
  $("#page-title").textContent = tab === "inbox" ? (window.__inboxKind === "comment" ? "Bình luận của khách" : "Tin nhắn của khách") : TITLES[tab] || tab;
  if (tab === "ops") renderOps();
  $$(`.tab[data-tab="${tab}"] iframe[data-src]`).forEach((f) => { if (!f.src) f.src = f.dataset.src; });
  window.__planner?.onTab(tab);
  window.__orchestrator?.onTab(tab);
  window.__marketing?.onTab(tab);
  window.__chamkhach?.onTab(tab);
  window.__campaigns?.onTab(tab);
  window.__engage?.onTab(tab);
  window.__inbox?.onTab(tab);
  window.__agent?.onTab(tab);
  window.__javis?.onTab(tab);
  window.__lab?.onTab(tab);
}

$("#nav").onclick = (e) => {
  const btn = e.target.closest("button[data-tab]");
  if (btn) goto(btn.dataset.tab, btn.dataset.kind);
};
document.addEventListener("click", (e) => {
  const link = e.target.closest("[data-goto]");
  if (link) {
    e.preventDefault();
    goto(link.dataset.goto);
  }
});

/* -------------------------------- loading -------------------------------- */

async function loadAll() {
  try {
    const [st, packs] = await Promise.all([api("GET", "/api/state"), api("GET", "/api/ops")]);
    state.platforms = st.platforms;
    state.accounts = st.accounts;
    state.jobs = st.jobs;
    state.logs = st.logs;
    state.settings = st.settings;
    state.stats = st.stats;
    state.bridge = st.bridge;
    state.posts = st.posts || [];
    state.packs = packs;
    if (!state.selectedPlatform) state.selectedPlatform = state.platforms[0]?.platform;
    $("#dot-server").className = "dot ok";
    $("#server-status").textContent = "Đã kết nối";
    renderAll();
  } catch (err) {
    $("#dot-server").className = "dot bad";
    $("#server-status").textContent = `Lỗi: ${err.message}`;
  }
}

function renderAll() {
  renderBadges();
  renderOverview();
  renderAccounts();
  renderPlatformSelectors();
  renderOps();
  renderJobs();
  renderLogs();
  renderSettings();
  window.__planner?.render();
}

function renderBadges() {
  $("#badge-accounts").textContent = state.accounts.length;
  const opCount = Object.values(state.packs).reduce((n, p) => n + p.ops.length, 0);
  $("#badge-ops").textContent = opCount;
  $("#badge-jobs").textContent = state.jobs.length;
  $("#stat-accounts").textContent = state.accounts.length;
  $("#stat-ops").textContent = opCount;
  $("#stat-runs").textContent = state.stats?.total ?? 0;
  const b = state.bridge || {};
  const pill = $("#mode-pill");
  if (b.queued) {
    pill.className = "pill warn";
    pill.textContent = `bridge: ${b.queued} chờ extension`;
  } else {
    pill.className = "pill info";
    pill.textContent = "local";
  }
}

function platformLabel(p) {
  return state.platforms.find((x) => x.platform === p)?.label || p;
}

function statusPill(acc) {
  const map = { ok: ["ok", "OK"], bad: ["bad", "Lỗi"], unknown: ["unknown", "Chưa check"], blocked: ["warn", "Bị chặn"] };
  const [cls, text] = map[acc.status] || map.unknown;
  return `<span class="pill ${cls}">${text}</span>`;
}

/* ------------------------------- channels -------------------------------- */

const STATUS_DOT = { ok: "ok", bad: "bad", blocked: "warn" };
const STATUS_TEXT = { ok: "Đang hoạt động", bad: "Hết phiên", blocked: "Bị chặn", unknown: "Chưa kiểm tra" };

function avatar(a, size = "") {
  const initial = esc((a.label || "?").trim().charAt(0).toUpperCase());
  const img = a.picture ? `<img src="${esc(a.picture)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()" />` : "";
  return `<span class="ch-av ${size}" data-pf="${esc(a.platform)}">${initial}${img}<span class="st ${STATUS_DOT[a.status] || ""}"></span></span>`;
}

function shortPlatform(p) {
  return { facebook: "Facebook", tiktok: "TikTok", zalo: "Zalo" }[p] || platformLabel(p);
}

function channelSub(a) {
  const bits = [shortPlatform(a.platform)];
  if (a.pageCount) bits.push(`${a.pageCount} trang`);
  if (a.groupCount) bits.push(`${a.groupCount} nhóm`);
  return bits.join(", ");
}

function renderChannels() {
  const items = state.accounts
    .map(
      (a) => `<button class="channel" data-channel="${a.id}" title="${esc(STATUS_TEXT[a.status] || STATUS_TEXT.unknown)}">
        ${avatar(a)}
        <div><div class="nm">${esc(a.profileName || a.label)}</div><div class="pfn">${esc(channelSub(a))}</div></div>
      </button>`,
    )
    .join("");
  $("#channels").innerHTML = `<div class="channels-head">Kênh<button id="btn-add-channel" aria-label="Thêm kênh" title="Thêm kênh">＋</button></div>${items}`;

  $("#overview-strip").innerHTML =
    state.accounts
      .map(
        (a) => `<button class="strip-card" data-channel="${a.id}">
        ${avatar(a, "lg")}
        <div class="nm">${esc(a.label)}</div>
        <div class="meta">${esc(shortPlatform(a.platform))} · ${esc(STATUS_TEXT[a.status] || STATUS_TEXT.unknown)}</div>
      </button>`,
      )
      .join("") + `<button class="strip-card add" id="btn-add-channel-2"><span class="plus">＋</span>Thêm kênh</button>`;

  for (const root of [$("#channels"), $("#overview-strip")]) {
    root.onclick = (e) => {
      const ch = e.target.closest("[data-channel]");
      if (ch) return openChannel(ch.dataset.channel);
      if (e.target.closest("#btn-add-channel, #btn-add-channel-2")) (window.__planner ? window.__planner.openAddChannel() : openAddAccount());
    };
  }
}

function openChannel(id, tab = "info") {
  const a = state.accounts.find((x) => x.id === id);
  if (!a) return;
  const isFb = a.platform === "facebook";
  const m = modal(`
    <div class="drawer-head">
      ${avatar(a, "lg")}
      <div><h2>${esc(a.label)}</h2><div class="muted">${esc(shortPlatform(a.platform))} · ${esc(STATUS_TEXT[a.status] || STATUS_TEXT.unknown)}</div></div>
      <div style="flex:1"></div>
      <button class="sm" id="ch-check">Kiểm tra đăng nhập</button>
    </div>
    <div class="tabs" role="tablist">
      <button data-t="info" class="${tab === "info" ? "on" : ""}">Thông tin</button>
      ${isFb ? `<button data-t="groups" class="${tab === "groups" ? "on" : ""}">Group đã tham gia</button>` : ""}
    </div>
    <div id="ch-body"></div>
    <div class="modal-actions"><button class="sm" id="ch-edit">Sửa</button><button class="sm" id="ch-close">Đóng</button></div>`);

  const body = $("#ch-body", m);
  const showInfo = () => {
    body.innerHTML = `<dl class="kv">
      <dt>Trạng thái</dt><dd>${esc(a.statusText || STATUS_TEXT[a.status] || "—")}</dd>
      <dt>Cookie</dt><dd>${(a.cookieNames || []).length} khoá</dd>
      <dt>Proxy</dt><dd>${a.proxy ? esc(a.proxy.replace(/\/\/.*@/, "//***@")) : "Không dùng"}</dd>
      <dt>Lần chạy cuối</dt><dd>${a.lastUsedAt ? esc(a.lastUsedAt.slice(0, 19).replace("T", " ")) : "Chưa chạy"}</dd>
    </dl>`;
  };
  const showGroups = async () => {
    body.innerHTML = `<div class="empty"><span class="spin"></span> Đang tải danh sách group…</div>`;
    try {
      const r = await api("GET", `/api/accounts/${a.id}/groups`);
      if (!r.groups.length) {
        body.innerHTML = `<div class="empty">Không thấy group nào. Kiểm tra đăng nhập rồi thử lại.</div>`;
        return;
      }
      body.innerHTML = `<p>${r.groups.length} group${r.hasMore ? " đầu tiên (khi tải bằng cookie, Facebook chỉ trả trang đầu)" : ""}.</p>
        <div class="groups">${r.groups
          .map(
            (g) => `<a class="group" href="${esc(g.url)}" target="_blank" rel="noopener">
            ${g.picture ? `<img src="${esc(g.picture)}" alt="" loading="lazy" referrerpolicy="no-referrer" />` : `<span class="ph"></span>`}
            <div><div class="nm">${esc(g.name)}</div><div class="sub">ID ${esc(g.id)}</div></div>
          </a>`,
          )
          .join("")}</div>`;
    } catch (err) {
      body.innerHTML = `<div class="alert err">Không tải được group: ${esc(err.message)}</div>`;
    }
  };
  (tab === "groups" ? showGroups : showInfo)();

  $(".tabs", m).onclick = (e) => {
    const b = e.target.closest("[data-t]");
    if (!b) return;
    $$(".tabs button", m).forEach((x) => x.classList.toggle("on", x === b));
    (b.dataset.t === "groups" ? showGroups : showInfo)();
  };
  $("#ch-close", m).onclick = closeModal;
  $("#ch-edit", m).onclick = () => openEditAccount(a.id);
  $("#ch-check", m).onclick = async (e) => {
    const btn = e.currentTarget;
    const current = $(".tabs .on", m)?.dataset.t || "info";
    btn.disabled = true;
    btn.textContent = "Đang kiểm tra…";
    try {
      const r = await api("POST", `/api/accounts/${a.id}/check`);
      toast(r.ok ? "Đăng nhập còn hiệu lực" : `Kiểm tra thất bại: ${r.error || r.statusText}`, r.ok ? "ok" : r.verdict === "blocked" ? "warn" : "bad");
      await loadAll();
      openChannel(a.id, current);
    } catch (err) {
      toast(err.message, "bad");
      btn.disabled = false;
      btn.textContent = "Kiểm tra đăng nhập";
    }
  };
}

/* ------------------------------- overview -------------------------------- */

function renderOverview() {
  renderChannels();
  const rows = state.accounts
    .slice(0, 8)
    .map(
      (a) => `<div class="row" style="justify-content:space-between; padding:6px 0; border-bottom:1px solid var(--border)">
        <div><span class="pf">${esc(platformLabel(a.platform))}</span> <span class="muted">·</span> ${esc(a.label)}</div>
        <div class="row">${statusPill(a)}<span class="mono muted">${Object.keys(a.cookieNames ? Object.fromEntries(a.cookieNames.map((n) => [n, 1])) : {}).length} cookies</span></div>
      </div>`,
    )
    .join("");
  $("#overview-accounts").innerHTML = rows || `<div class="empty">Chưa có tài khoản — thêm ở tab Tài khoản</div>`;

  const logs = state.logs
    .slice(0, 12)
    .map(
      (l) => `<div class="row" style="padding:5px 0; border-bottom:1px solid var(--border)">
        <span class="pill ${l.level === "error" ? "bad" : l.level === "warn" ? "warn" : "info"}">${l.level}</span>
        <span class="grow">${esc(l.message)}</span>
        <span class="mono muted nowrap">${esc((l.at || "").slice(11, 19))}</span>
      </div>`,
    )
    .join("");
  $("#overview-logs").innerHTML = logs || `<div class="empty">Chưa có hoạt động</div>`;
}

/* ------------------------------- accounts -------------------------------- */

function renderAccounts() {
  const list = state.accounts.filter((a) => !state.filterPlatform || a.platform === state.filterPlatform);
  if (!list.length) {
    $("#accounts-table").innerHTML = `<div class="empty">Chưa có tài khoản nào. Bấm “Thêm tài khoản” hoặc đồng bộ từ extension.</div>`;
    return;
  }
  api("GET", "/api/accounts/risk").then(({ warnings }) => {
    const el = $("#accounts-risk") || $("#accounts-table").insertAdjacentElement("beforebegin", Object.assign(document.createElement("div"), { id: "accounts-risk" }));
    el.innerHTML = warnings.length ? `<div class="risk-banner"><b>Các tài khoản này đang dùng chung một IP, dễ bị nền tảng khoá cùng lúc.</b> Hãy gán mỗi tài khoản một proxy riêng.<ul>${warnings.map((w) => `<li>${esc(shortPlatform ? shortPlatform(w.platform) : w.platform)} · ${w.noProxy ? "không có proxy" : `cùng proxy ${esc(w.proxy)}`}: ${w.accounts.map((a) => esc(a.label)).join(", ")}</li>`).join("")}</ul></div>` : "";
  }).catch(() => {});
  $("#accounts-table").innerHTML = `<table>
    <thead><tr><th>Nền tảng</th><th>Tên</th><th>Trạng thái</th><th>Cookie</th><th>Proxy</th><th>Lần chạy cuối</th><th></th></tr></thead>
    <tbody>${list
      .map(
        (a) => `<tr>
        <td><span class="pill info pf">${esc(platformLabel(a.platform))}</span></td>
        <td>${esc(a.label)}${a.note ? `<div class="muted mono">${esc(a.note)}</div>` : ""}</td>
        <td>${statusPill(a)} ${a.statusText ? `<span class="muted mono">${esc(a.statusText)}</span>` : ""}</td>
        <td class="mono muted">${(a.cookieNames || []).length} keys</td>
        <td class="mono muted">${a.proxy ? esc(a.proxy.replace(/\/\/.*@/, "//***@")) : "—"}</td>
        <td class="mono muted">${a.lastUsedAt ? esc(a.lastUsedAt.slice(0, 19).replace("T", " ")) : "—"}</td>
        <td class="nowrap">
          <button class="sm" data-check="${a.id}">Check</button>
          <button class="sm" data-edit="${a.id}">Sửa</button>
          <button class="sm danger" data-del="${a.id}">Xoá</button>
        </td>
      </tr>`,
      )
      .join("")}</tbody></table>`;

  $("#accounts-table").onclick = async (e) => {
    const check = e.target.closest("[data-check]");
    const del = e.target.closest("[data-del]");
    const edit = e.target.closest("[data-edit]");
    try {
      if (check) {
        check.disabled = true;
        check.textContent = "…";
        const r = await api("POST", `/api/accounts/${check.dataset.check}/check`);
        toast(r.ok ? `Check OK: ${r.statusText}` : `Check thất bại: ${r.error || r.statusText}`, r.ok ? "ok" : "bad");
      }
      if (del) {
        if (!confirm("Xoá tài khoản này?")) return;
        await api("DELETE", `/api/accounts/${del.dataset.del}`);
        toast("Đã xoá tài khoản");
      }
      if (edit) openEditAccount(edit.dataset.edit);
      await loadAll();
    } catch (err) {
      toast(err.message, "bad");
    }
  };
}

function renderPlatformSelectors() {
  const opts = state.platforms.map((p) => `<option value="${p.platform}">${esc(p.label)}</option>`).join("");
  const filter = $("#filter-platform");
  filter.innerHTML = `<option value="">Tất cả nền tảng</option>${opts}`;
  filter.value = state.filterPlatform;
  filter.onchange = () => {
    state.filterPlatform = filter.value;
    renderAccounts();
  };
  const opsSel = $("#ops-platform");
  opsSel.innerHTML = opts;
  opsSel.value = state.selectedPlatform || "";
  opsSel.onchange = () => {
    state.selectedPlatform = opsSel.value;
    state.selectedOp = null;
    renderOps();
  };
}

function openAddAccount() {
  const m = modal(`
    <div class="card-head"><h2>Thêm tài khoản</h2><div class="spacer"></div><button class="ghost sm" onclick="__close()">✕</button></div>
    <label class="field"><span>Nền tảng</span><select id="f-platform">${state.platforms
      .map((p) => `<option value="${p.platform}">${esc(p.label)} (${esc((p.requiredCookies || []).join(", "))})</option>`)
      .join("")}</select></label>
    <label class="field"><span>Tên gợi nhớ</span><input id="f-label" placeholder="vd: Acc bán hàng 1" /></label>
    <label class="field"><span>Cookie</span>
      <textarea id="f-cookies" placeholder="c_user=1000...; xs=...; datr=..."></textarea>
      <div class="hint">Dán cookie dạng “a=1; b=2” hoặc JSON {a:1}. Với Facebook cần c_user + xs; TikTok cần sessionid; Zalo cần zpsid.</div>
    </label>
    <label class="field"><span>Proxy (tuỳ chọn)</span><input id="f-proxy" placeholder="http://user:pass@host:port" /></label>
    <div class="modal-actions"><button class="ghost" onclick="__close()">Huỷ</button><button class="primary" id="f-save">Thêm</button></div>
  `);
  m.querySelector("#f-save").onclick = async () => {
    try {
      const body = {
        platform: m.querySelector("#f-platform").value,
        label: m.querySelector("#f-label").value.trim() || undefined,
        cookies: m.querySelector("#f-cookies").value.trim(),
        proxy: m.querySelector("#f-proxy").value.trim() || undefined,
      };
      await api("POST", "/api/accounts", body);
      closeModal();
      toast("Đã thêm tài khoản", "ok");
      await loadAll();
    } catch (err) {
      toast(err.message, "bad");
    }
  };
}

function openBulkImport() {
  const m = modal(`
    <div class="card-head"><h2>Import hàng loạt</h2><div class="spacer"></div><button class="ghost sm" onclick="__close()">✕</button></div>
    <label class="field"><span>Nền tảng</span><select id="b-platform">${state.platforms
      .map((p) => `<option value="${p.platform}">${esc(p.label)}</option>`)
      .join("")}</select></label>
    <label class="field"><span>Danh sách cookie (mỗi dòng 1 account)</span>
      <textarea id="b-cookies" style="min-height:160px" placeholder="c_user=1; xs=abc&#10;c_user=2; xs=def"></textarea></label>
    <label class="field"><span>Tiền tố tên</span><input id="b-prefix" placeholder="Acc" /></label>
    <div class="modal-actions"><button class="ghost" onclick="__close()">Huỷ</button><button class="primary" id="b-save">Import</button></div>
  `);
  m.querySelector("#b-save").onclick = async () => {
    try {
      const r = await api("POST", "/api/accounts/bulk", {
        platform: m.querySelector("#b-platform").value,
        cookiesText: m.querySelector("#b-cookies").value,
        labelPrefix: m.querySelector("#b-prefix").value.trim() || "Acc",
      });
      closeModal();
      toast(`Đã import ${r.created} tài khoản${r.skipped ? `, bỏ qua ${r.skipped}` : ""}`, "ok");
      await loadAll();
    } catch (err) {
      toast(err.message, "bad");
    }
  };
}

async function openEditAccount(id) {
  const a = state.accounts.find((x) => x.id === id);
  if (!a) return;
  const secrets = await api("GET", `/api/accounts/${id}/secrets`).catch(() => ({ cookiePreview: [], extra: {} }));
  const extraRows = Object.entries(secrets.extra || {});
  const extraHint = extraRows.length
    ? `Đang có: ${extraRows.map(([k, v]) => `${k}=${v}`).join(", ")}. Nhập JSON mới để ghi đè (bỏ trống = giữ nguyên).`
    : "Chưa có extra. Zalo cần zaloSecretKey (32 ký tự) để mã hoá params ở chế độ server.";
  const m = modal(`
    <div class="card-head"><h2>Sửa tài khoản</h2><div class="spacer"></div><button class="ghost sm" onclick="__close()">✕</button></div>
    <label class="field"><span>Tên</span><input id="e-label" value="${esc(a.label)}" /></label>
    <label class="field"><span>Ghi chú</span><input id="e-note" value="${esc(a.note || "")}" /></label>
    <label class="field"><span>Cookie mới (để trống nếu không đổi)</span>
      <textarea id="e-cookies" placeholder="dán cookie mới để thay thế"></textarea></label>
    <label class="field"><span>Proxy</span><input id="e-proxy" value="${esc(a.proxy || "")}" /></label>
    <label class="field"><span>Extra (JSON) — vd Zalo secretKey, service map</span>
      <textarea id="e-extra" placeholder='{"zaloSecretKey":"...","serviceMap":{"friend":"https://friend.chat.zalo.me"}}'></textarea>
      <div class="hint">${esc(extraHint)}</div>
    </label>
    <p class="mono muted">Cookie hiện có: ${esc((secrets.cookiePreview || []).join("; ")) || "—"}</p>
    <div class="modal-actions"><button class="ghost" onclick="__close()">Huỷ</button><button class="primary" id="e-save">Lưu</button></div>
  `);
  m.querySelector("#e-save").onclick = async () => {
    try {
      const body = {};
      const label = m.querySelector("#e-label").value.trim();
      const note = m.querySelector("#e-note").value.trim();
      const cookies = m.querySelector("#e-cookies").value.trim();
      const proxy = m.querySelector("#e-proxy").value.trim();
      if (label) body.label = label;
      if (note !== a.note) body.note = note;
      if (cookies) body.cookies = cookies;
      if (proxy !== a.proxy) body.proxy = proxy;
      const extraText = m.querySelector("#e-extra").value.trim();
      if (extraText) {
        let parsed;
        try {
          parsed = JSON.parse(extraText);
        } catch {
          return toast("Extra không phải JSON hợp lệ", "bad");
        }
        body.extra = parsed;
      }
      await api("PATCH", `/api/accounts/${id}`, body);
      closeModal();
      toast("Đã cập nhật", "ok");
      await loadAll();
    } catch (err) {
      toast(err.message, "bad");
    }
  };
}

/* --------------------------------- ops ----------------------------------- */

function renderOps() {
  const platform = state.selectedPlatform;
  const pack = state.packs[platform];
  const filter = ($("#ops-filter").value || "").toLowerCase();
  const listEl = $("#ops-list");
  if (!pack) {
    listEl.innerHTML = `<div class="empty">Chưa có platform</div>`;
    return;
  }
  const ops = pack.ops.filter(
    (o) => !filter || o.label?.toLowerCase().includes(filter) || o.id.toLowerCase().includes(filter) || (o.category || "").toLowerCase().includes(filter),
  );
  $("#ops-count").textContent = `${ops.length} op`;
  const byCat = {};
  for (const op of ops) (byCat[op.category || "Khác"] ||= []).push(op);
  listEl.innerHTML = Object.entries(byCat)
    .map(
      ([cat, items]) => `<div class="op-cat">${esc(cat)}</div>${items
        .map(
          (op) => `<div class="op-item ${state.selectedOp === op.id ? "active" : ""}" data-op="${esc(op.id)}">
            <div><div class="name">${esc(op.label || op.id)}</div><div class="id">${esc(op.id)}${op.referenceOnly ? ' · <span class="pill muted">tham khảo</span>' : op.captureNeeded ? ' · <span class="pill warn">cần capture</span>' : ""}</div></div>
          </div>`,
        )
        .join("")}`,
    )
    .join("") || `<div class="empty">Không có op khớp</div>`;

  listEl.onclick = (e) => {
    const item = e.target.closest("[data-op]");
    if (!item) return;
    state.selectedOp = item.dataset.op;
    renderOps();
    renderOpDetail();
  };
}

function renderOpDetail() {
  const platform = state.selectedPlatform;
  const pack = state.packs[platform];
  const op = pack?.ops.find((o) => o.id === state.selectedOp);
  const el = $("#op-detail");
  if (!op) {
    el.innerHTML = `<div class="empty">Chọn một tính năng bên trái để chạy</div>`;
    return;
  }
  const accounts = state.accounts.filter((a) => a.platform === platform);
  const paramFields = (op.params || [])
    .map((p) => {
      const label = `${esc(p.label || p.name)}${p.required ? ' <span class="pill bad">bắt buộc</span>' : ""}`;
      if (p.type === "json" || p.type === "textarea") {
        return `<label class="field"><span>${label}</span><textarea name="p_${esc(p.name)}" placeholder="${esc(p.example || "")}">${esc(p.default ?? "")}</textarea></label>`;
      }
      if (p.type === "file") {
        return `<label class="field"><span>${label}</span><input type="file" name="p_${esc(p.name)}" /></label>`;
      }
      const inputType = p.type === "number" ? "number" : "text";
      return `<label class="field"><span>${label}</span><input type="${inputType}" name="p_${esc(p.name)}" placeholder="${esc(p.example || "")}" value="${esc(p.default ?? "")}" /></label>`;
    })
    .join("");

  el.innerHTML = `
    <div class="card-head"><div><h2>${esc(op.label || op.id)}</h2><div class="mono muted">${esc(platform)}/${esc(op.id)} · ${esc(op.method)}</div></div><div class="spacer"></div>
      <span class="pill ${op.referenceOnly ? "muted" : op.captureNeeded ? "warn" : "info"}">${op.referenceOnly ? "chỉ tham khảo" : op.captureNeeded ? "cần capture" : "sẵn sàng"}</span></div>
    ${op.referenceOnly ? `<div class="alert warn">Op này được ghi lại từ SDK nhưng không chạy trực tiếp từ server: ${esc(op.referenceReason || "cần ngữ cảnh trình duyệt")}. Dùng làm tài liệu đặc tả hoặc chạy thủ công trong DevTools.</div>` : ""}
    ${op.notes ? `<div class="alert ${op.captureNeeded ? "warn" : "ok"}">${esc(op.notes)}</div>` : ""}
    <label class="field"><span>Tài khoản</span>
      <select id="op-account">${accounts.map((a) => `<option value="${a.id}">${esc(a.label)}</option>`).join("")}</select>
      ${!accounts.length ? `<div class="hint">Chưa có tài khoản ${esc(platformLabel(platform))}. Thêm ở tab Tài khoản trước.</div>` : ""}
    </label>
    <div id="op-params">${paramFields}</div>
    <div class="row mt">
      <button class="primary" id="op-run" ${op.referenceOnly || !accounts.length ? "disabled" : ""}>▶ Chạy</button>
      <label class="checkbox" title="Gửi request từ chính tab đã đăng nhập của bạn — dùng khi nền tảng chặn IP server">
        <input type="checkbox" id="op-browser-mode" /> Chạy trong trình duyệt (extension)
      </label>
      <span class="muted mono" id="op-run-status"></span>
    </div>
    <div id="op-result"></div>
  `;

  el.querySelector("#op-run").onclick = async () => {
    const accountId = el.querySelector("#op-account").value;
    const browserMode = el.querySelector("#op-browser-mode")?.checked;
    if (!accountId) return toast("Chưa chọn tài khoản", "warn");
    const params = {};
    for (const p of op.params || []) {
      const input = el.querySelector(`[name="p_${CSS.escape(p.name)}"]`);
      if (!input) continue;
      let val = input.value;
      if (p.type === "file" && input.files?.[0]) {
        const file = input.files[0];
        val = { filename: file.name, contentType: file.type, base64: await toBase64(file) };
      } else if (val === "") continue;
      params[p.name] = val;
    }
    const statusEl = el.querySelector("#op-run-status");
    const btn = el.querySelector("#op-run");
    btn.disabled = true;
    statusEl.innerHTML = `<span class="spin"></span> đang chạy…`;
    try {
      const rec = await api("POST", "/api/run", { accountId, opId: op.id, params, mode: browserMode ? "browser" : "server" });
      renderRunResult(el.querySelector("#op-result"), rec);
      toast(rec.ok ? "Chạy thành công" : `Thất bại: ${rec.error || rec.statusText}`, rec.ok ? "ok" : "bad");
      await loadAll();
    } catch (err) {
      statusEl.textContent = err.message;
      toast(err.message, "bad");
    } finally {
      btn.disabled = false;
      statusEl.textContent = "";
    }
  };
}

function renderRunResult(container, rec) {
  const body = rec.response?.body ?? rec.error ?? "";
  let pretty = body;
  try {
    pretty = JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    /* keep raw */
  }
  container.innerHTML = `
    <div class="alert ${rec.ok ? "ok" : "err"} mt">${rec.ok ? "✔" : "✖"} ${esc(rec.status || rec.error || "")} · ${esc(rec.durationMs)}ms · run ${esc(rec.id)}</div>
    <div class="split">
      <div><h3>Request</h3><pre class="output">${esc(JSON.stringify(rec.request || {}, null, 2))}</pre></div>
      <div><h3>Response</h3><pre class="output">${esc(pretty)}</pre></div>
    </div>`;
}

function toBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

$("#ops-filter").oninput = () => renderOps();

/* --------------------------------- jobs ---------------------------------- */

function renderJobs() {
  $("#jobs-count").textContent = `${state.jobs.length} job`;
  if (!state.jobs.length) {
    $("#jobs-table").innerHTML = `<div class="empty">Chưa có job. Bấm “Tạo job” để chạy hàng loạt / hẹn giờ.</div>`;
    return;
  }
  $("#jobs-table").innerHTML = `<table>
    <thead><tr><th>Tên</th><th>Op</th><th>Accounts</th><th>Lần cuối</th><th>Lịch</th><th>Trạng thái</th><th></th></tr></thead>
    <tbody>${state.jobs
      .map(
        (j) => `<tr>
          <td><b>${esc(j.name)}</b><div class="mono muted">${esc(j.id)}</div></td>
          <td class="mono">${esc(j.platform)}/${esc(j.opId)}</td>
          <td class="mono">${j.accountIds.length}</td>
          <td class="mono muted">${j.lastRunAt ? esc(j.lastRunAt.slice(0, 19).replace("T", " ")) : "—"}
            ${j.lastResult ? `<div>${j.lastResult.ok}/${j.lastResult.total} OK</div>` : ""}</td>
          <td class="mono">${j.schedule?.type === "interval" ? `mỗi ${esc(j.schedule.everySec)}s` : "thủ công"}</td>
          <td>${j.running ? `<span class="pill warn">đang chạy</span>` : `<span class="pill ${j.lastResult?.fail ? "bad" : "ok"}">${j.lastResult ? (j.lastResult.fail ? "có lỗi" : "ổn") : "chưa chạy"}</span>`}</td>
          <td class="nowrap">
            <button class="sm primary" data-run="${j.id}">▶ Chạy</button>
            <button class="sm danger" data-del="${j.id}">Xoá</button>
          </td>
        </tr>`,
      )
      .join("")}</tbody></table>`;

  $("#jobs-table").onclick = async (e) => {
    const run = e.target.closest("[data-run]");
    const del = e.target.closest("[data-del]");
    try {
      if (run) {
        run.disabled = true;
        run.textContent = "…";
        const r = await api("POST", `/api/jobs/${run.dataset.run}/run`);
        toast(`Job xong: ${r.ok ?? 0}/${r.total ?? 0} OK`, r.fail ? "warn" : "ok");
      }
      if (del) {
        if (!confirm("Xoá job này?")) return;
        await api("DELETE", `/api/jobs/${del.dataset.del}`);
        toast("Đã xoá job");
      }
      await loadAll();
    } catch (err) {
      toast(err.message, "bad");
      await loadAll();
    }
  };
}

function openAddJob() {
  const platform = state.selectedPlatform || state.platforms[0]?.platform;
  const pack = state.packs[platform];
  const accounts = state.accounts.filter((a) => a.platform === platform);
  const m = modal(`
    <div class="card-head"><h2>Tạo job</h2><div class="spacer"></div><button class="ghost sm" onclick="__close()">✕</button></div>
    <label class="field"><span>Nền tảng</span><select id="j-platform">${state.platforms
      .map((p) => `<option value="${p.platform}" ${p.platform === platform ? "selected" : ""}>${esc(p.label)}</option>`)
      .join("")}</select></label>
    <label class="field"><span>Tên job</span><input id="j-name" placeholder="vd: Đăng 10 bài vào group" /></label>
    <label class="field"><span>Tính năng</span><select id="j-op">${(pack?.ops || [])
      .map((o) => `<option value="${esc(o.id)}">${esc(o.label || o.id)}</option>`)
      .join("")}</select></label>
    <label class="field"><span>Tài khoản (chọn nhiều)</span><select id="j-accounts" multiple size="5">${accounts
      .map((a) => `<option value="${a.id}">${esc(a.label)}</option>`)
      .join("")}</select></label>
    <label class="field"><span>Params (JSON array — mỗi phần tử là 1 bộ nội dung)</span>
      <textarea id="j-params" placeholder='[{"message":"hello"},{"message":"hi"}]'>[{}]</textarea></label>
    <label class="field"><span>Lịch</span><select id="j-schedule">
      <option value="manual">Thủ công</option>
      <option value="interval">Lặp lại mỗi N giây</option>
    </select></label>
    <label class="field hidden" id="j-interval-field"><span>Chu kỳ (giây, tối thiểu 30)</span><input id="j-interval" type="number" value="600" min="30" /></label>
    <div class="modal-actions"><button class="ghost" onclick="__close()">Huỷ</button><button class="primary" id="j-save">Tạo</button></div>
  `);
  m.querySelector("#j-schedule").onchange = (e) => {
    m.querySelector("#j-interval-field").classList.toggle("hidden", e.target.value !== "interval");
  };
  m.querySelector("#j-platform").onchange = (e) => {
    const p = e.target.value;
    const pk = state.packs[p];
    m.querySelector("#j-op").innerHTML = (pk?.ops || []).map((o) => `<option value="${esc(o.id)}">${esc(o.label || o.id)}</option>`).join("");
    const accs = state.accounts.filter((a) => a.platform === p);
    m.querySelector("#j-accounts").innerHTML = accs.map((a) => `<option value="${a.id}">${esc(a.label)}</option>`).join("");
  };
  m.querySelector("#j-save").onclick = async () => {
    try {
      const scheduleType = m.querySelector("#j-schedule").value;
      const paramSets = JSON.parse(m.querySelector("#j-params").value || "[{}]");
      const body = {
        name: m.querySelector("#j-name").value.trim(),
        platform: m.querySelector("#j-platform").value,
        opId: m.querySelector("#j-op").value,
        accountIds: [...m.querySelector("#j-accounts").selectedOptions].map((o) => o.value),
        paramSets,
        schedule: scheduleType === "interval" ? { type: "interval", everySec: Number(m.querySelector("#j-interval").value) } : { type: "manual" },
      };
      await api("POST", "/api/jobs", body);
      closeModal();
      toast("Đã tạo job", "ok");
      await loadAll();
    } catch (err) {
      toast(err.message, "bad");
    }
  };
}

/* --------------------------------- logs ---------------------------------- */

function renderLogs() {
  const level = $("#logs-level").value;
  const filter = ($("#logs-filter").value || "").toLowerCase();
  const list = state.logs.filter((l) => (!level || l.level === level) && (!filter || l.message.toLowerCase().includes(filter)));
  $("#logs-count").textContent = String(list.length);
  $("#logs-table").innerHTML = list.length
    ? `<table><thead><tr><th>Thời gian</th><th>Mức</th><th>Nội dung</th></tr></thead><tbody>${list
        .map(
          (l) => `<tr>
            <td class="mono muted nowrap">${esc((l.at || "").slice(0, 19).replace("T", " "))}</td>
            <td><span class="pill ${l.level === "error" ? "bad" : l.level === "warn" ? "warn" : "info"}">${l.level}</span></td>
            <td>${esc(l.message)}</td>
          </tr>`,
        )
        .join("")}</tbody></table>`
    : `<div class="empty">Không có log</div>`;
}

$("#logs-level").onchange = renderLogs;
$("#logs-filter").oninput = renderLogs;

/* ------------------------------- settings -------------------------------- */

function renderSettings() {
  $("#set-delay").value = state.settings.runDelayMs ?? 1500;
  $("#set-timeout").value = state.settings.requestTimeoutMs ?? 30000;
  $("#set-maxlogs").value = state.settings.maxLogs ?? 500;
  $("#set-hcap").value = state.settings.accountHourlyCap ?? 6;
  $("#set-dcap").value = state.settings.accountDailyCap ?? 25;
  $("#server-url").textContent = location.origin;
}

async function keyStatus() {
  const el = $("#key-status"); if (!el) return;
  try {
    const r = await api("GET", "/api/revidapi");
    el.innerHTML = r.hasKey ? `Đang dùng key từ <b>${esc(r.keySource)}</b> · số dư <b>${r.balance ?? "?"}</b> credit${r.balance == null ? " — key sai hoặc không kết nối được" : ""}` : "Chưa có key — AI trong app sẽ không chạy.";
  } catch (e) { el.textContent = e.message; }
}
$("#btn-save-key").onclick = async () => {
  const v = $("#set-key").value.trim(); if (!v) return toast("Dán key vào ô trước", "bad");
  await api("PATCH", "/api/settings", { revidapiKey: v }); $("#set-key").value = ""; toast("Đã lưu key", "ok"); keyStatus();
};
$("#btn-clear-key").onclick = async () => { await api("PATCH", "/api/settings", { revidapiKey: "" }); toast("Đã xoá key nhập tay", "ok"); keyStatus(); };
window.__keyStatus = keyStatus;
$("#btn-save-settings").onclick = async () => {
  try {
    await api("PATCH", "/api/settings", {
      runDelayMs: Number($("#set-delay").value),
      requestTimeoutMs: Number($("#set-timeout").value),
      maxLogs: Number($("#set-maxlogs").value),
      accountHourlyCap: Number($("#set-hcap").value),
      accountDailyCap: Number($("#set-dcap").value),
    });
    toast("Đã lưu cài đặt", "ok");
    await loadAll();
  } catch (err) {
    toast(err.message, "bad");
  }
};

/* -------------------------------- wiring --------------------------------- */

$("#btn-refresh").onclick = () => loadAll();
$("#btn-add-account").onclick = openAddAccount;
$("#btn-bulk-import").onclick = openBulkImport;
$("#btn-add-job").onclick = openAddJob;
window.__close = closeModal;

loadAll();
setInterval(async () => {
  try {
    const st = await api("GET", "/api/state");
    state.accounts = st.accounts;
    state.jobs = st.jobs;
    state.logs = st.logs;
    state.stats = st.stats;
    state.bridge = st.bridge;
    renderBadges();
    renderOverview();
    renderAccounts();
    if ($(".tab[data-tab='jobs']").classList.contains("active")) renderJobs();
    if ($(".tab[data-tab='logs']").classList.contains("active")) renderLogs();
    $("#dot-server").className = "dot ok";
  } catch {
    $("#dot-server").className = "dot bad";
    $("#server-status").textContent = "Mất kết nối";
  }
}, 4000);

window.__app = { state, $, $$, api, esc, toast, modal, closeModal, loadAll, avatar, shortPlatform, openAddAccount, goto, STATUS_TEXT };

/* ------------------------------ embed mode ------------------------------- */
// Vỏ React ("/") nhúng trang này ở /cu/#<tab>: mở đúng tab, nhận lệnh "compose" / "refresh" từ vỏ.
if (window.self !== window.top) {
  document.documentElement.classList.add("nhung-frame");
  const openHash = () => { const key = location.hash.slice(1); if (key) window.__hub ? window.__hub.open(key) : goto(...key.split(":")); };
  window.addEventListener("load", openHash); // sau khi mọi script tab đã đăng ký window.__x
  window.addEventListener("hashchange", openHash);
  window.addEventListener("message", (e) => {
    if (e.origin !== location.origin) return;
    if (e.data?.type === "composer") window.__planner?.openComposer(e.data.preset || {});
    else if (e.data?.type === "refresh") $("#btn-refresh").click();
  });
}
