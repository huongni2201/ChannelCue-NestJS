import { sleep } from "./dom.ts";

// Chăm khách: gửi 1 tin nhắn riêng trên trang Messenger.
// Cố ý dùng DOM chứ không dùng GraphQL: gửi tin KHÔNG cần doc_id nên không
// phụ thuộc việc người dùng đã từng gửi tay để "học" operation hay chưa.

const MAIN_SEL = '[role="main"]';
const COMPOSER_SEL = 'div[contenteditable="true"][role="textbox"]';

async function waitFor<T>(fn: () => T, timeoutMs = 15000, step = 150) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    let v = null;
    try {
      v = fn();
    } catch {
      v = null;
    }
    if (v) return v;
    if (Date.now() >= until) return null;
    await sleep(step);
  }
}

function isMessenger() {
  const host = location.hostname.replace(/^www\./, "");
  return host.endsWith("facebook.com") && /^\/messages(\/|$)/.test(location.pathname);
}

function findComposer() {
  const root = document.querySelector(MAIN_SEL) || document.body;
  const all = Array.from(root.querySelectorAll<HTMLElement>(COMPOSER_SEL));
  return all.find((el) => el.getClientRects().length > 0) || null;
}

/** Text hiện có trong ô soạn tin, đã chuẩn hoá khoảng trắng. */
function composerText(el: HTMLElement) {
  return String(el?.innerText ?? el?.textContent ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

/* --------------------------- xác minh người nhận ------------------------- */

/** Bỏ dấu tiếng Việt + hạ chữ thường để so tên không phân biệt hoa/thường. */
function foldName(s: string) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Tên hội thoại đang mở, đọc từ tiêu đề trong cột phải của Messenger.
 * Trả "" nếu không đọc được — khi đó chỉ dựa vào kiểm tra URL.
 */
function conversationTitle() {
  const root = document.querySelector(MAIN_SEL);
  if (!root) return "";
  // Messenger đặt tên người/nhóm trong thẻ heading ở đầu khung hội thoại.
  for (const sel of ['h2', 'h1', '[role="heading"]']) {
    const els = Array.from(root.querySelectorAll(sel));
    for (const el of els) {
      if (!el.getClientRects().length) continue;
      const t = String(el.textContent || "").replace(/\s+/g, " ").trim();
      if (t && t.length <= 120) return t;
    }
  }
  return "";
}

/**
 * Kiểm tra tab đang mở ĐÚNG hội thoại cần gửi, trước khi gõ bất cứ thứ gì.
 *
 * Vì sao cần: nếu link hồ sơ sai (người dùng đổi username, lead cũ thiếu
 * authorUrl…), Messenger sẽ hiện hộp thư hoặc một hội thoại khác. Không kiểm
 * tra thì tin nhắn rơi vào người không liên quan — không thể thu hồi.
 *
 * @returns {{ok:boolean, reason?:string, title?:string}}
 */
function verifyRecipient({ expect = null, expectName = null }: any = {}) {
  const path = location.pathname;
  const title = conversationTitle();

  // 1) Đường dẫn phải trỏ tới đúng hội thoại (id số hoặc username).
  if (expect) {
    const want = String(expect).toLowerCase();
    const have = decodeURIComponent(path).toLowerCase();
    if (!have.includes(want)) {
      return {
        ok: false,
        reason: `đang mở "${path}" nhưng cần hội thoại "${expect}"`,
        title,
      };
    }
  } else if (!/^\/messages\/t\/[^/]+/.test(path)) {
    // Không có id để đối chiếu thì bắt buộc URL phải là một hội thoại cụ thể,
    // không được là /messages/ (danh sách) hay /messages/requests.
    return { ok: false, reason: `chưa mở hội thoại cụ thể (đang ở "${path}")`, title };
  }

  // 2) Nếu có tên khách và đọc được tiêu đề thì đối chiếu thêm cho chắc.
  if (expectName && title) {
    const a = foldName(expectName);
    const b = foldName(title);
    if (a && b && !b.includes(a) && !a.includes(b)) {
      return { ok: false, reason: `hội thoại đang mở là "${title}", không phải "${expectName}"`, title };
    }
  }

  return { ok: true, title };
}

function selectAllIn(el: HTMLElement) {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  sel.removeAllRanges();
  sel.addRange(range);
}

/**
 * Gõ chữ vào contenteditable theo cách Lexical/Draft của Facebook hiểu được.
 * execCommand("insertText") phát sinh beforeinput đúng chuẩn; nếu trình duyệt
 * chặn thì chèn text node rồi tự phát beforeinput/input.
 */
function typeInto(el: HTMLElement, txt: string) {
  el.focus();
  selectAllIn(el);
  if (composerText(el)) {
    try {
      document.execCommand("delete", false);
    } catch {
      el.textContent = "";
    }
  }
  let ok = false;
  try {
    ok = document.execCommand("insertText", false, txt);
  } catch {
    ok = false;
  }
  if (!ok || composerText(el).length < Math.ceil(txt.length * 0.5)) {
    el.textContent = txt;
    selectAllIn(el);
    const sel = window.getSelection();
    if (sel && sel.rangeCount) sel.collapseToEnd();
    const ev = { bubbles: true, cancelable: true, inputType: "insertText", data: txt };
    try {
      el.dispatchEvent(new InputEvent("beforeinput", ev));
      el.dispatchEvent(new InputEvent("input", ev));
    } catch {
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
  return composerText(el);
}

function pressEnter(el: HTMLElement) {
  const base = {
    key: "Enter",
    code: "Enter",
    keyCode: 13,
    which: 13,
    bubbles: true,
    cancelable: true,
  };
  el.dispatchEvent(new KeyboardEvent("keydown", base));
  el.dispatchEvent(new KeyboardEvent("keypress", base));
  el.dispatchEvent(new KeyboardEvent("keyup", base));
}

/**
 * Gửi một tin nhắn. Yêu cầu tab hiện tại đang ở trang hội thoại Messenger.
 * Trả {ok, sent, typed} hoặc ném lỗi kèm lý do cụ thể.
 *
 * Bắt buộc kiểm người nhận TRƯỚC khi gõ: tin nhắn đã gửi là không thu hồi được,
 * nên thà báo lỗi còn hơn rơi vào hội thoại của người khác.
 */
export async function sendDm({ text, expect = null, expectName = null, timeoutMs = 20000 }: any = {}) {
  const txt = String(text || "").replace(/\s+/g, " ").trim();
  if (!txt) throw new Error("nội dung tin nhắn trống");
  if (!isMessenger()) {
    throw new Error("tab không phải trang Messenger — mở facebook.com/messages trước");
  }
  const el = await waitFor(findComposer, timeoutMs);
  if (!el) throw new Error("không thấy ô soạn tin (hội thoại chưa tải xong?)");

  const who = verifyRecipient({ expect, expectName });
  if (!who.ok) throw new Error(`không gửi vì ${who.reason}`);

  const typed = typeInto(el, txt);
  if (!typed) throw new Error("không gõ được nội dung vào ô soạn tin");

  pressEnter(el);

  // Messenger gửi xong thì ô soạn tin trống lại.
  const cleared = await waitFor(() => (composerText(el) === "" ? "cleared" : null), 12000);
  if (!cleared) {
    return {
      ok: false,
      sent: false,
      typed,
      error: "đã gõ nhưng chưa thấy ô soạn tin trống — kiểm tra tay trước khi chạy tiếp",
    };
  }
  return { ok: true, sent: true, typed, to: who.title || null };
}

/** Chỉ báo trạng thái tab Messenger hiện tại (không gửi gì). */
export function dmStatus({ expect = null, expectName = null }: any = {}) {
  return {
    isMessenger: isMessenger(),
    path: location.pathname,
    title: conversationTitle(),
    hasComposer: !!findComposer(),
    verify: verifyRecipient({ expect, expectName }),
  };
}
