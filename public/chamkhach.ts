/* Chăm khách: soạn & duyệt tin nhắn riêng cho từng lead (hàng đợi DM). */
const { state, $, api, esc, toast } = window.__app;

const STATUS_LABEL = {
  draft: "Nháp",
  approved: "Chờ gửi",
  sending: "Đang gửi",
  sent: "Đã gửi",
  failed: "Lỗi",
  skipped: "Bỏ qua",
};
const STATUS_ORDER = ["draft", "approved", "sending", "sent", "failed", "skipped"];

const ui = {
  status: "", // "" = tất cả
  q: "",
  busy: false,
  editing: "", // id đang sửa
  data: null,
  leads: null,
};

/* --------------------------------- tiện ích -------------------------------- */

function when(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

/** Số biến thể có thể lên tới hàng tỷ — chỉ hiển thị mốc dễ hiểu. */
function fmtVariants(n) {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return "trên 1 triệu";
  if (v >= 1000) return `${Math.round(v / 1000)} nghìn`;
  return String(v);
}

function initials(name) {
  return String(name || "?")
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

function platformOf(accountId) {
  const a = state.accounts.find((x) => x.id === accountId);
  return a ? a.platform : "";
}

/* --------------------------------- tải dữ liệu ----------------------------- */

async function load() {
  const qs = new URLSearchParams();
  if (ui.status) qs.set("status", ui.status);
  if (ui.q) qs.set("q", ui.q);
  const data = await api("GET", `/api/outreach${qs.toString() ? `?${qs}` : ""}`).catch(() => null);
  ui.data = data;
  return data;
}

/* ---------------------------------- render --------------------------------- */

async function render() {
  const root = $("#ck-root");
  if (!root) return;
  const data = await load();
  if (!data) {
    root.innerHTML = `<div class="panel"><p class="dim">Không đọc được dữ liệu. Kiểm tra server còn chạy không.</p></div>`;
    return;
  }
  const { items, stats, settings } = data;
  const fb = state.accounts.filter((a) => a.platform === "facebook");
  if (!ui.leads) ui.leads = await api("GET", "/api/leads").catch(() => []);
  const leads = ui.leads.length;

  root.innerHTML = `
    ${header(stats, settings, leads)}
    ${toolbar(settings, fb, stats)}
    ${settingsPanel(settings)}
    ${list(items, stats)}
  `;

  bindHeader();
  bindToolbar(fb, settings);
  bindSettings(settings);
  bindList();
}

function header(stats, settings, leads) {
  const total = stats.total || 0;
  const left = stats.leftToday;
  const pct = settings.daily ? Math.min(100, Math.round(((settings.daily - left) / settings.daily) * 100)) : 0;
  return `
    <div class="panel ck-head">
      <div class="ck-head-main">
        <h3>Chăm khách — nhắn tin riêng cho từng lead</h3>
        <p class="dim">Sau khi <b>Săn khách</b> tìm được người đang có nhu cầu, bước tiếp theo là nhắn tin riêng.
        Tin được <b>soạn sẵn theo mẫu</b> (mỗi người một câu khác nhau, không trùng), anh <b>duyệt tay</b> rồi mới gửi.
        Mặc định <b>không tự gửi</b> để tài khoản không bị Facebook gắn cờ spam.</p>
      </div>
      <div class="ck-kpis">
        <div class="ck-kpi"><span class="ck-kpi-n">${total}</span><span class="ck-kpi-l">tin trong hàng đợi</span></div>
        <div class="ck-kpi"><span class="ck-kpi-n">${stats.draft || 0}</span><span class="ck-kpi-l">chờ duyệt</span></div>
        <div class="ck-kpi"><span class="ck-kpi-n">${stats.approved || 0}</span><span class="ck-kpi-l">sẵn sàng gửi</span></div>
        <div class="ck-kpi"><span class="ck-kpi-n">${stats.sent || 0}</span><span class="ck-kpi-l">đã gửi</span></div>
        <div class="ck-kpi ck-kpi-wide">
          <span class="ck-kpi-n">${left}<small>/${settings.daily}</small></span>
          <span class="ck-kpi-l">còn lại hôm nay · ${stats.sentToday || 0} đã gửi 24h</span>
          <div class="ck-bar"><i style="width:${pct}%"></i></div>
        </div>
      </div>
    </div>`;
}

function toolbar(settings, fb, stats) {
  const q = stats.variantCount || 0;
  return `
    <div class="panel">
      <div class="ck-tools">
        <div class="ck-tools-row">
          <select id="ck-acc" ${fb.length ? "" : "disabled"}>
            ${fb.length ? fb.map((a) => `<option value="${esc(a.id)}">${esc(a.label)}</option>`).join("") : `<option value="">— chưa có tài khoản Facebook —</option>`}
          </select>
          <input id="ck-limit" type="number" min="1" max="100" value="${settings.perRun}" style="width:90px" title="Số tin soạn mỗi lượt">
          <button class="primary" id="ck-draft">✎ Soạn tin cho lead mới</button>
          <button id="ck-approve-all">✓ Duyệt tất cả nháp</button>
          <div class="spacer"></div>
          <a class="btn" href="/api/outreach/export.csv" download>⇩ Xuất CSV</a>
        </div>
        <div class="ck-tools-row">
          <input id="ck-q" class="grow" placeholder="Tìm theo tên, SĐT, nội dung, nhóm…" value="${esc(ui.q)}" style="max-width:340px">
          <select id="ck-status">
            <option value="">Tất cả trạng thái</option>
            ${STATUS_ORDER.map((s) => `<option value="${s}" ${ui.status === s ? "selected" : ""}>${STATUS_LABEL[s]}</option>`).join("")}
          </select>
          <button id="ck-reload">↻ Tải lại</button>
        </div>
        <p class="dim ck-hint">Mẫu tin hiện tại tạo được <b>${fmtVariants(q)}</b> câu khác nhau —
        gần như không khách nào nhận trùng câu của khách khác, nên không bị Facebook coi là spam hàng loạt.</p>
      </div>
    </div>`;
}

function settingsPanel(s) {
  const tpl = (s.templates || []).join("\n\n---\n\n");
  return `
    <details class="panel ck-settings">
      <summary><b>Cấu hình nhắn tin</b> <span class="dim">— hạn mức, mẫu tin, tự động gửi</span></summary>
      <div class="ck-set-grid">
        <label class="lbl">Hạn mức mỗi giờ <input id="ck-hourly" type="number" min="1" max="200" value="${s.hourly}"></label>
        <label class="lbl">Hạn mức mỗi ngày <input id="ck-daily" type="number" min="1" max="500" value="${s.daily}"></label>
        <label class="lbl">Số tin mỗi lượt <input id="ck-perrun" type="number" min="1" max="100" value="${s.perRun}"></label>
      </div>
      <div class="ck-set-flags">
        <label class="ck-flag"><input type="checkbox" id="ck-autosend" ${s.autoSend ? "checked" : ""}> Tự động gửi (không cần duyệt tay) <span class="dim">— chỉ bật khi đã thử kỹ</span></label>
        <label class="ck-flag"><input type="checkbox" id="ck-requirephone" ${s.requirePhone ? "checked" : ""}> Chỉ soạn cho lead có số điện thoại</label>
        <label class="ck-flag"><input type="checkbox" id="ck-useai" ${s.useAi ? "checked" : ""}> Dùng AI soạn tin (cần khoá RevidAPI) <span class="dim">— nếu lỗi sẽ tự quay về mẫu</span></label>
      </div>
      <label class="lbl">Mẫu tin
        <span class="dim">— cú pháp: <code>{a|b}</code> chọn ngẫu nhiên · <code>{{author}}</code> tên khách · <code>{{phone}}</code> · <code>{{group}}</code> · <code>{{snippet}}</code> · <code>{{keyword}}</code> · <code>{#if phone}…{/if}</code> chỉ chèn khi có</span>
      </label>
      <textarea id="ck-templates" rows="12" class="mono">${esc(tpl)}</textarea>
      <div class="row">
        <button id="ck-save-tpl" class="primary">Lưu mẫu & cấu hình</button>
        <button id="ck-reset-tpl">Khôi phục mẫu mặc định</button>
        <button id="ck-preview">Xem thử 3 câu</button>
        <div class="spacer"></div>
        <span class="dim">Mẫu tách nhau bằng dòng <code>---</code>. Để trống = dùng mẫu mặc định.</span>
      </div>
      <div id="ck-preview-out" class="ck-preview"></div>
    </details>`;
}

function list(items, stats) {
  if (!items.length) {
    return `<div class="panel ck-empty">
      <p><b>Chưa có tin nào.</b></p>
      <p class="dim">Bấm <b>“Soạn tin cho lead mới”</b> để tạo tin từ danh sách Săn khách. Nếu chưa có lead, hãy sang tab
      <b>Săn khách</b> quét một nhóm trước.</p>
    </div>`;
  }
  return `
    <div class="panel ck-list">
      ${items.map((it) => card(it)).join("")}
    </div>`;
}

function card(it) {
  const st = it.status;
  const editing = ui.editing === it.id;
  const acc = it.accountId ? state.accounts.find((a) => a.id === it.accountId) : null;
  const chars = (it.text || "").length;
  return `
    <article class="ck-item ck-st-${st}" data-id="${esc(it.id)}">
      <header class="ck-item-head">
        <span class="ck-av">${esc(initials(it.author))}</span>
        <div class="ck-who">
          <b>${esc(it.author || "(không rõ tên)")}</b>
          <span class="dim mono">${esc(it.phone || "chưa có SĐT")}${it.groupName ? ` · ${esc(it.groupName)}` : ""}</span>
        </div>
        <span class="ck-badge ck-b-${st}">${STATUS_LABEL[st] || st}</span>
        <span class="dim ck-when" title="soạn lúc">${when(it.draftedAt || it.createdAt)}</span>
      </header>

      ${it.snippet ? `<p class="ck-src" title="bài viết gốc">${esc(it.snippet)}</p>` : ""}

      ${editing
        ? `<textarea class="ck-edit mono" rows="4">${esc(it.text)}</textarea>
           <div class="ck-item-acts">
             <button class="primary" data-act="save-edit">Lưu</button>
             <button data-act="cancel-edit">Huỷ</button>
           </div>`
        : `<p class="ck-text">${esc(it.text)}</p>
           <div class="ck-meta">
             <span class="dim">${chars} ký tự</span>
             ${it.source === "ai" ? `<span class="ck-tag ck-tag-ai">AI${it.model ? ` · ${esc(it.model)}` : ""}</span>` : `<span class="ck-tag">mẫu</span>`}
             ${acc ? `<span class="ck-tag ck-tag-${esc(acc.platform)}">${esc(acc.label)}</span>` : ""}
             ${it.sentAt ? `<span class="dim">gửi ${when(it.sentAt)}</span>` : ""}
             ${it.error ? `<span class="ck-err">${esc(it.error)}</span>` : ""}
           </div>`}

      <div class="ck-item-acts">
        ${st === "draft" ? `<button class="primary" data-act="approve">✓ Duyệt</button>` : ""}
        ${st === "approved" ? `<button class="primary" data-act="send">➤ Gửi ngay</button>` : ""}
        ${st === "failed" ? `<button class="primary" data-act="approve">↻ Thử lại</button>` : ""}
        ${!editing && st !== "sent" ? `<button data-act="edit">✎ Sửa</button>` : ""}
        ${it.profileUrl ? `<a class="btn" href="${esc(it.profileUrl)}" target="_blank" rel="noopener">Trang cá nhân ↗</a>` : ""}
        ${it.postUrl ? `<a class="btn" href="${esc(it.postUrl)}" target="_blank" rel="noopener">Bài gốc ↗</a>` : ""}
        ${it.threadUrl ? `<a class="btn" href="${esc(it.threadUrl)}" target="_blank" rel="noopener">Hội thoại ↗</a>` : ""}
        <div class="spacer"></div>
        ${st !== "sent" ? `<button data-act="skip">Bỏ qua</button>` : ""}
        <button class="danger" data-act="del">Xoá</button>
      </div>
    </article>`;
}

/* ---------------------------------- bind ----------------------------------- */

function bindHeader() {}

function bindToolbar(fb, settings) {
  const draftBtn = $("#ck-draft");
  if (draftBtn) {
    draftBtn.onclick = async () => {
      if (ui.busy) return;
      const accountId = $("#ck-acc")?.value || "";
      if (!accountId) return toast("Chưa có tài khoản Facebook nào. Thêm tài khoản trước.", "warn");
      const limit = Math.max(1, Math.min(100, Number($("#ck-limit")?.value) || settings.perRun));
      ui.busy = true;
      draftBtn.disabled = true;
      draftBtn.textContent = "Đang soạn…";
      try {
        const r = await api("POST", "/api/outreach/draft", { accountId, limit });
        const created = r.created || 0;
        const skipped = (r.skipped || []).length;
        toast(
          created
            ? `Đã soạn ${created} tin${skipped ? `, bỏ qua ${skipped} lead` : ""}`
            : "Không có lead mới nào để soạn (lead đã có tin rồi)",
          created ? "ok" : "warn",
        );
        ui.leads = null; // lead vừa dùng có thể đã đổi
        await render();
      } catch (e) {
        toast(`Soạn tin lỗi: ${e.message}`, "err");
      } finally {
        ui.busy = false;
        draftBtn.disabled = false;
        draftBtn.textContent = "✎ Soạn tin cho lead mới";
      }
    };
  }

  const approveAll = $("#ck-approve-all");
  if (approveAll) {
    approveAll.onclick = async () => {
      const ids = (ui.data?.items || []).filter((x) => x.status === "draft").map((x) => x.id);
      if (!ids.length) return toast("Không có tin nháp nào để duyệt", "warn");
      await api("POST", "/api/outreach/approve", { ids });
      toast(`Đã duyệt ${ids.length} tin`, "ok");
      await render();
    };
  }

  const q = $("#ck-q");
  if (q) {
    let t = null;
    q.oninput = () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        ui.q = q.value.trim();
        const data = await load();
        if (data) {
          const root = $("#ck-root");
          const listEl = root?.querySelector(".ck-list, .ck-empty");
          if (listEl) listEl.outerHTML = list(data.items, data.stats);
          bindList();
        }
      }, 320);
    };
  }

  const st = $("#ck-status");
  if (st) {
    st.onchange = async () => {
      ui.status = st.value;
      await render();
    };
  }

  const rl = $("#ck-reload");
  if (rl) rl.onclick = () => render();
}

function bindSettings(s) {
  const save = $("#ck-save-tpl");
  if (save) {
    save.onclick = async () => {
      const raw = $("#ck-templates").value.trim();
      const parts = raw ? raw.split(/\n\s*---\s*\n/).map((x) => x.trim()).filter(Boolean) : [];
      const patch = {
        hourly: Number($("#ck-hourly").value) || s.hourly,
        daily: Number($("#ck-daily").value) || s.daily,
        perRun: Number($("#ck-perrun").value) || s.perRun,
        autoSend: $("#ck-autosend").checked,
        requirePhone: $("#ck-requirephone").checked,
        useAi: $("#ck-useai").checked,
        customTemplates: parts.length > 1 ? parts.slice(1) : [],
        templateOverride: parts.length ? parts[0] : "",
      };
      try {
        await api("PATCH", "/api/outreach/settings", patch);
        toast("Đã lưu cấu hình", "ok");
        await render();
      } catch (e) {
        toast(`Lưu lỗi: ${e.message}`, "err");
      }
    };
  }

  const reset = $("#ck-reset-tpl");
  if (reset) {
    reset.onclick = async () => {
      await api("PATCH", "/api/outreach/settings", { templateOverride: "", customTemplates: [] });
      toast("Đã khôi phục mẫu mặc định", "ok");
      await render();
    };
  }

  const pv = $("#ck-preview");
  if (pv) {
    pv.onclick = async () => {
      const out = $("#ck-preview-out");
      const raw = $("#ck-templates").value.trim();
      const first = raw ? raw.split(/\n\s*---\s*\n/)[0].trim() : "";
      const lead = (ui.leads || [])[0] || {};
      out.textContent = "Đang soạn thử…";
      try {
        const r = await api("POST", "/api/outreach/preview", { template: first, lead, n: 3 });
        out.innerHTML = (r.variants || [])
          .map((v) => `<div class="ck-pv-row">${esc(v)}</div>`)
          .join("") || `<span class="dim">Không tạo được câu nào — kiểm tra lại mẫu.</span>`;
      } catch (e) {
        out.innerHTML = `<span class="ck-err">${esc(e.message)}</span>`;
      }
    };
  }
}

function bindList() {
  const root = $("#ck-root");
  if (!root) return;
  root.querySelectorAll(".ck-item").forEach((el) => {
    const id = el.dataset.id;
    el.querySelectorAll("[data-act]").forEach((btn) => {
      btn.onclick = () => act(btn.dataset.act, id, el);
    });
  });
}

async function act(kind, id, el) {
  try {
    if (kind === "approve") {
      await api("POST", "/api/outreach/approve", { ids: [id] });
      toast("Đã duyệt", "ok");
      return render();
    }
    if (kind === "skip") {
      await api("POST", "/api/outreach/skip", { ids: [id] });
      toast("Đã bỏ qua");
      return render();
    }
    if (kind === "del") {
      if (!confirm("Xoá tin này khỏi hàng đợi?")) return;
      await api("DELETE", `/api/outreach/${id}`);
      toast("Đã xoá");
      return render();
    }
    if (kind === "edit") {
      ui.editing = id;
      return render();
    }
    if (kind === "cancel-edit") {
      ui.editing = "";
      return render();
    }
    if (kind === "save-edit") {
      const text = el.querySelector(".ck-edit")?.value || "";
      if (!text.trim()) return toast("Nội dung không được để trống", "warn");
      await api("PATCH", `/api/outreach/${id}`, { text });
      ui.editing = "";
      toast("Đã lưu nội dung", "ok");
      return render();
    }
    if (kind === "send") {
      return sendNow(id);
    }
  } catch (e) {
    toast(`Lỗi: ${e.message}`, "err");
  }
}

/**
 * Gửi ngay MỘT tin qua extension.
 *
 * Luồng: server xếp việc vào hàng đợi bridge → extension (đang mở Chrome) tự mở
 * đúng hội thoại Messenger, gõ và gửi → báo kết quả về server → server cập nhật
 * trạng thái sent/failed. Vì vậy ở đây phải CHỜ kết quả thật, không được báo
 * "đã gửi" ngay sau khi xếp hàng.
 */
async function sendNow(id) {
  const item = (ui.data?.items || []).find((x) => x.id === id);
  if (!item) return;
  try {
    await api("POST", "/api/outreach/send", { id, accountId: item.accountId || null });
    toast("Đã chuyển tin cho extension, đang gửi…", "ok");
    await render();

    // Chờ tối đa ~40 giây: extension mở tab, chờ tải, gõ, gửi rồi báo về.
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      const fresh = await api("GET", "/api/outreach").catch(() => null);
      const now = (fresh?.items || []).find((x) => x.id === id);
      if (!now) break;
      if (now.status === "sent") {
        toast("Đã gửi xong.", "ok");
        ui.data = fresh;
        return render();
      }
      if (now.status === "failed") {
        toast(`Gửi lỗi: ${now.error || "không rõ"}`, "err");
        ui.data = fresh;
        return render();
      }
    }
    const st = await api("GET", "/api/extension/status").catch(() => null);
    if (!st?.connected) {
      toast("Extension chưa kết nối. Mở Chrome có extension rồi bấm Gửi lại — tin vẫn nằm trong hàng đợi.", "warn");
    } else {
      toast("Chưa thấy phản hồi từ extension. Tin vẫn ở trạng thái đang gửi — bấm Gửi lại sau ít phút.", "warn");
    }
    await render();
  } catch (e) {
    toast(`Không gửi được: ${e.message}`, "err");
    await render();
  }
}

/* ----------------------------------- hook ---------------------------------- */

window.__chamkhach = {
  async onTab(tab) {
    if (tab !== "chamkhach") return;
    await render();
  },
};
