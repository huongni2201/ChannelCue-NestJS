/* Hộp thư: tin nhắn Zalo + bình luận Facebook trên bài app đã đăng. */
const { $, api, esc, toast } = window.__app;

const PLAT = { facebook: "Facebook", zalo: "Zalo" };
const ST = { new: "Mới", read: "Đã xem", replied: "Đã trả lời", ignored: "Bỏ qua" };
let filter = "";
let timer = null;
const time = (t) => (t ? new Date(t).toLocaleString("vi-VN") : "—");

function accCard(a) {
  return `<div class="card ib-acc">
    <div><strong>${esc(a.label)}</strong> <span class="pill">${PLAT[a.platform]}</span>${a.live ? ` <span class="pill info">${esc(a.live)}</span>` : ""}
      <div class="muted">Quét lần cuối: ${time(a.lastPollAt)} · lần tới: ${time(a.nextAt)}</div>
      ${a.error ? `<div class="err">${esc(a.error)}</div>` : ""}</div>
    <button class="sm" data-act="refresh" data-id="${a.id}">Làm mới</button>
  </div>`;
}

function itemCard(it, accs) {
  const a = accs.find((x) => x.id === it.accountId);
  return `<article class="card ib-item s-${it.status}" data-id="${it.id}">
    <div class="ib-meta"><span class="pill">${PLAT[it.platform]} · ${it.kind === "comment" ? "Bình luận" : "Tin nhắn"}</span>
      <strong>${esc(it.author || "Ẩn danh")}</strong><span class="muted">→ ${esc(a?.label || it.accountId)} · ${time(it.at)}</span>
      <span class="pill ${it.status === "replied" ? "ok" : it.status === "new" ? "info" : ""}">${ST[it.status] || it.status}</span>
      ${it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener">Mở</a>` : ""}</div>
    <div class="ib-text">${esc(it.text)}</div>
    ${it.reply ? `<div class="ib-sent">✓ Đã gửi lúc ${time(it.reply.at)}: “${esc(it.reply.text)}”</div>` : `
    <div class="ib-reply"><textarea rows="2" placeholder="Viết câu trả lời…">${esc(it.suggestion || "")}</textarea>
      <div class="ib-actions">
        <button class="sm" data-act="suggest">✦ AI gợi ý</button>
        <button class="sm primary" data-act="send">Gửi trả lời</button>
        ${it.status === "new" ? `<button class="sm ghost" data-act="read">Đánh dấu đã xem</button>` : ""}
        <button class="sm ghost" data-act="ignore">Bỏ qua</button>
      </div></div>`}
  </article>`;
}

async function load() {
  const root = $("#ib-root");
  if (!root) return;
  const data = await api("GET", "/api/inbox" + (filter ? `?status=${filter}` : ""));
  const kind = window.__inboxKind || "message";
  badges(data);
  data.items = data.items.filter((it) => (it.kind === "comment") === (kind === "comment"));
  root.innerHTML = `<p class="muted">${kind === "comment" ? "Bình luận mới trên các bài app đã đăng." : "Tin nhắn Zalo/Messenger của khách."} Mỗi tài khoản được quét tối đa 10 phút/lần. Trả lời chỉ gửi khi bạn bấm, và tính vào giới hạn bình luận/ngày của Trợ lý AI.</p>
    <div class="ib-accs">${data.accounts.map(accCard).join("") || `<div class="muted">Chưa có tài khoản Facebook/Zalo.</div>`}</div>
    <div class="ib-filters">${[["", "Tất cả"], ["new", "Mới"], ["replied", "Đã trả lời"], ["read", "Đã xem"]].map(([k, t]) => `<button class="chip ${k === filter ? "on" : ""}" data-f="${k}">${t}</button>`).join("")}</div>
    <div id="ib-list">${data.items.map((it) => itemCard(it, data.accounts)).join("") || `<div class="empty">Chưa có tin nào.</div>`}</div>`;
}

async function onClick(e) {
  const f = e.target.closest("[data-f]");
  if (f) { filter = f.dataset.f; return load(); }
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const card = b.closest(".ib-item");
  const iid = card?.dataset.id;
  b.disabled = true;
  try {
    if (b.dataset.act === "refresh") {
      toast("Đang quét… có thể mất 1–2 phút", "info");
      const r = await api("POST", `/api/inbox/refresh/${b.dataset.id}`);
      r.note ? toast(r.note, "info") : toast(`Xong: ${r.added} tin mới`, "ok");
    } else if (b.dataset.act === "suggest") {
      const it = await api("POST", `/api/inbox/${iid}/suggest`);
      card.querySelector("textarea").value = it.suggestion || "";
      return;
    } else if (b.dataset.act === "send") {
      const text = card.querySelector("textarea").value.trim();
      if (!text) return toast("Nội dung trả lời đang trống", "bad");
      if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Bấm lần nữa để gửi"; return; }
      await api("POST", `/api/inbox/${iid}/reply`, { text });
      toast("Đã gửi trả lời", "ok");
    } else if (b.dataset.act === "read") await api("PATCH", `/api/inbox/${iid}`, { status: "read" });
    else if (b.dataset.act === "ignore") await api("PATCH", `/api/inbox/${iid}`, { status: "ignored" });
    await load();
  } catch (err) { toast(err.message, "bad"); } finally { b.disabled = false; }
}

window.__inbox = {
  onTab(t) {
    clearInterval(timer);
    if (t !== "inbox") return;
    $("#ib-root").onclick = onClick;
    load().catch((err) => toast(err.message, "bad"));
    timer = setInterval(() => { if (!document.querySelector(".ib-reply textarea:focus")) load().catch(() => {}); }, 60_000);
  },
};
function badges(d) {
  const n = (k) => d.items.filter((it) => it.status === "new" && (it.kind === "comment") === k).length;
  const c = $("#badge-inbox"), m = $("#badge-msg");
  if (c) c.textContent = n(true); if (m) m.textContent = n(false);
}
api("GET", "/api/inbox").then(badges).catch(() => {});
