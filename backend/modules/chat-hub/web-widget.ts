interface WidgetConfig {
  name?: string;
  color?: string;
  greeting?: string;
}

interface Window {
  __KC?: WidgetConfig;
  __chatAttached?: number;
}

interface WidgetMessage {
  id: number;
  text?: string;
  image?: string[];
}

// Khung chat RevidAPI Kênh Chat — gắn vào website bằng một thẻ <script>. Máy chủ chèn
// window.__KC (tên, màu, câu chào) ở đầu tệp này khi phục vụ /web/widget.js.
(function () {
  if (window.__chatAttached) return; window.__chatAttached = 1;
  var C = window.__KC || {}, scriptTag = document.currentScript as HTMLScriptElement | null;
  // Gốc API = phần trước /web/widget.js (gồm cả /chat-hub); qua tunnel chỉ tiền tố này được mở.
  var ORIGIN = scriptTag ? scriptTag.src.replace(/\/web\/widget\.js.*$/, "") : "";
  var COLOR = C.color && /^#[0-9a-f]{3,8}$/i.test(C.color) ? C.color : "#238636";
  var visitorId: string | null = null; try { visitorId = localStorage.getItem("chat_visitor_id"); } catch (e) {}
  function randomId() { return Array.from(crypto.getRandomValues(new Uint8Array(12)), function (b) { return b.toString(16).padStart(2, "0"); }).join(""); }
  if (!/^[a-z0-9]{16,40}$/.test(visitorId || "")) {
    visitorId = randomId();
    try { localStorage.setItem("chat_visitor_id", visitorId); } catch (e) {}
  }
  var lastId = 0, isOpen = false, pollTimer: number | undefined, hasChatted = false;
  try { hasChatted = !!localStorage.getItem("chat_started"); } catch (e) {}

  var host = document.createElement("div"); host.id = "kc-goc";
  var shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = '<style>' +
    ':host{all:initial}*{box-sizing:border-box;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}' +
    '.toggle{position:fixed;right:20px;bottom:20px;width:56px;height:56px;border-radius:50%;border:0;background:' + COLOR + ';color:#fff;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.25);z-index:2147483646;display:grid;place-items:center}' +
    '.toggle svg{width:26px;height:26px}.toggle:focus-visible,button:focus-visible{outline:3px solid #222;outline-offset:2px}' +
    '.panel{position:fixed;right:20px;bottom:88px;width:360px;max-width:calc(100vw - 24px);height:520px;max-height:calc(100vh - 110px);background:#fff;color:#1f2328;border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.22);display:flex;flex-direction:column;overflow:hidden;z-index:2147483647}' +
    '.panel[hidden]{display:none}.header{background:' + COLOR + ';color:#fff;padding:12px 14px;display:flex;align-items:center;gap:8px;font-weight:600;font-size:15px}' +
    '.header span{flex:1}.close{background:none;border:0;color:#fff;font-size:22px;cursor:pointer;line-height:1}' +
    '.messages{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px;background:#f6f7f8}' +
    '.message{max-width:82%;padding:8px 11px;border-radius:14px;font-size:14px;line-height:1.45;white-space:pre-wrap;word-wrap:break-word}' +
    '.message.visitor{align-self:flex-end;background:' + COLOR + ';color:#fff;border-bottom-right-radius:4px}' +
    '.message.shop{align-self:flex-start;background:#fff;border:1px solid #e3e5e8;border-bottom-left-radius:4px}' +
    '.message.error{opacity:.55}' +
    '.message img{max-width:100%;border-radius:8px;display:block;margin-top:4px}.typing{font-size:12px;color:#6b7280;align-self:flex-start}' +
    'form{display:flex;gap:6px;padding:10px;border-top:1px solid #e3e5e8;background:#fff}' +
    'textarea{flex:1;resize:none;border:1px solid #d0d4d9;border-radius:10px;padding:8px 10px;font-size:14px;height:40px;max-height:100px;color:#1f2328;background:#fff}' +
    'form button{border:0;border-radius:10px;background:' + COLOR + ';color:#fff;padding:0 14px;font-weight:600;cursor:pointer}' +
    '@media (max-width:480px){.panel{right:12px;bottom:80px}}' +
    '</style>' +
    '<button class="toggle" aria-label="Mở khung chat"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg></button>' +
    '<div class="panel" role="dialog" aria-label="Chat" hidden><div class="header"><span></span><button class="close" aria-label="Đóng">×</button></div>' +
    '<div class="messages" aria-live="polite"></div><form><textarea rows="1" placeholder="Nhập tin nhắn…" aria-label="Tin nhắn" maxlength="1000"></textarea><button>Gửi</button></form></div>';
  var $ = function <T extends HTMLElement>(s: string) { return shadow.querySelector<T>(s)!; };
  $(".header span").textContent = C.name || "Tư vấn";
  var list = $(".messages"), input = $<HTMLTextAreaElement>("textarea"), typing: HTMLDivElement | null = null, typingTimer: number | undefined;

  // side: "visitor" = khách, "shop" = cửa hàng (tên lớp CSS, giữ nguyên)
  function addMessage(side: "visitor" | "shop", text?: string, images?: string[]) {
    var bubble = document.createElement("div"); bubble.className = "message " + side;
    if (text) bubble.textContent = text;
    (images || []).forEach(function (src) { if (/^(https:|data:image\/)/.test(src)) { var img = document.createElement("img"); img.src = src; img.alt = ""; bubble.appendChild(img); } });
    list.insertBefore(bubble, typing && typing.parentNode ? typing : null); list.scrollTop = list.scrollHeight;
    return bubble;
  }
  function setTyping(on: boolean) {
    if (on && !typing) { typing = document.createElement("div"); typing.className = "typing"; typing.textContent = "Đang trả lời…"; list.appendChild(typing); list.scrollTop = list.scrollHeight; }
    if (!on && typing) { typing.remove(); typing = null; }
    // Bot có thể im hợp lệ (nhân viên đang trả lời, ngoài giờ…): đừng treo "Đang trả lời" mãi.
    clearTimeout(typingTimer);
    if (on) typingTimer = setTimeout(function () { setTyping(false); addMessage("shop", "Shop đã nhận tin và sẽ trả lời sớm ạ."); }, 45000);
  }
  var polling = false;
  // Chỉ một lượt hỏi và một timer: hỏi chồng nhau thì tin hiện hai lần và số vòng lặp tăng mãi.
  function poll() {
    clearTimeout(pollTimer);
    if (polling) return;
    polling = true;
    var abort = new AbortController(), limit = setTimeout(function () { abort.abort(); }, 20000);
    fetch(ORIGIN + "/web/messages?code=" + visitorId + "&after=" + lastId, { signal: abort.signal }).then(function (r) { return r.json(); }).then(function (j: { messages?: WidgetMessage[] }) {
      (j.messages || []).forEach(function (m) { if (m.id <= lastId) return; lastId = m.id; setTyping(false); addMessage("shop", m.text, m.image); });
    }).catch(function () {}).finally(function () { polling = false; clearTimeout(limit); if (isOpen || hasChatted) pollTimer = setTimeout(poll, isOpen ? (typing ? 1500 : 4000) : 20000); });
  }
  function toggle() {
    isOpen = !isOpen; $(".panel").hidden = !isOpen;
    if (isOpen) { if (!list.children.length && C.greeting) addMessage("shop", C.greeting); input.focus(); poll(); }
  }
  $(".toggle").onclick = toggle; $(".close").onclick = function () { toggle(); $(".toggle").focus(); };
  $(".panel").addEventListener("keydown", function (e) { if (e.key === "Escape" && isOpen) { toggle(); $(".toggle").focus(); } });
  input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $<HTMLFormElement>("form").requestSubmit(); } });
  $("form").onsubmit = function (e) {
    e.preventDefault();
    var text = input.value.trim(); if (!text) return;
    input.value = ""; var bubble = addMessage("visitor", text); hasChatted = true; try { localStorage.setItem("chat_started", "1"); } catch (e) {} setTyping(true);
    // Gửi lỗi: đánh dấu tin, trả chữ về ô để bấm Gửi lại; không hiện lỗi thô của trình duyệt.
    var failed = function (message?: string) {
      setTyping(false); bubble.classList.add("error"); bubble.title = "Chưa gửi được";
      if (!input.value) input.value = text;
      addMessage("shop", message || "Chưa gửi được, bấm Gửi để thử lại.");
    };
    fetch(ORIGIN + "/web/messages", { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ code: visitorId, text: text, id: randomId(), page: location.href }) })
      .then(function (r) { if (r.ok) return poll(); return r.json().then(function (j) { failed(j.error); }, function () { failed(); }); }, function () { failed(); });
  };
  (document.body || document.documentElement).appendChild(host);
  // Đã từng chat: lấy tin nhân viên trả lời trong lúc khách rời trang (máy chủ trả tin trong 24 giờ).
  if (hasChatted) poll();
})();
