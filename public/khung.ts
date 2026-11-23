// Sidebar: Kênh Chat mở ra các trang con ngay trong menu trái; thanh trạng thái dưới.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
// Social chỉ lấy Hộp chat Zalo/Telegram/Fanpage (nối kênh nằm trong trang này).
// Các trang khác của Kênh Chat (văn phòng, CRM, đơn, kho, phân quyền) không thuộc Social.
const TRANG = "#/hop-chat";
const f = $('.tab[data-tab="kenh-chat"] iframe');
f.dataset.src = "/kenh-chat/bang/" + TRANG;
const nutKC = $('#nav button[data-tab="kenh-chat"]');
nutKC.innerHTML = '<span class="ico">⇆</span> Zalo · Telegram';
$('#nav button[data-tab="jv-chatbot"]')?.before(nutKC);

const CSS_NHUNG = {
  "kenh-chat": "aside{display:none!important}header.jv-glass{display:none!important}main{padding-left:0!important;padding-right:0!important}",
};
for (const fr of $$(".tab.nhung iframe")) {
  fr.addEventListener("load", () => {
    try {
      const ten = fr.closest(".tab").dataset.tab;
      if (CSS_NHUNG[ten]) { const st = fr.contentDocument.createElement("style"); st.textContent = CSS_NHUNG[ten]; fr.contentDocument.head.append(st); }
      if (ten === "kenh-chat") {
        const giu = () => { if (fr.contentWindow.location.hash !== TRANG) fr.contentWindow.location.hash = TRANG; };
        giu(); fr.contentWindow.addEventListener("hashchange", giu);
      }
    } catch {}
  });
}

const foot = document.createElement("footer");
foot.className = "kh-foot";
document.body.append(foot);
function veFoot() {
  const t = (id) => document.getElementById(id)?.textContent?.trim() || "0";
  const ok = $("#dot-server")?.className.includes("ok");
  foot.innerHTML = `<span><span class="dot ${ok ? "ok" : "bad"}"></span> ${t("server-status")}</span>
    <span>Tài khoản: <b>${t("badge-accounts")}</b></span><span>Tin nhắn mới: <b>${t("badge-msg")}</b></span>
    <span>Bình luận mới: <b>${t("badge-inbox")}</b></span><span>Hàng đợi: <b>${t("badge-jobs")}</b></span>
    <span class="spacer"></span><span class="mono">${location.host}</span>`;
}
veFoot();
setInterval(veFoot, 3000);

// Social chỉ phục vụ đăng bài: ẩn mục kỹ thuật, đổi tên cho đúng việc.
for (const t of ["jv-brain", "jv-hooks", "ops"]) { const b = $(`#nav button[data-tab="${t}"]`); if (b) b.hidden = true; }
const DOI_TEN = { "lab-biz": ["◈", "Hồ sơ thương hiệu"], "lab-research": ["⌕", "Nghiên cứu trước khi đăng"], "jv-skills": ["✧", "Mẫu bài viết"] };
for (const [t, [ico, ten]] of Object.entries(DOI_TEN)) { const b = $(`#nav button[data-tab="${t}"]`); if (b) b.innerHTML = `<span class="ico">${ico}</span> ${ten}`; }
// Nghiên cứu đặt ngay sau "Trợ lý AI đăng bài" để đi đúng thứ tự: nghiên cứu → viết → đăng.
const jw = $('#nav button[data-tab="jv-write"]'); const rs = $('#nav button[data-tab="lab-research"]'); if (jw && rs) jw.before(rs);
