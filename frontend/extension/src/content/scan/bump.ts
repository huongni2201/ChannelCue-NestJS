import { norm, sleep } from "./dom.ts";

/** Random hoá spin-text: "Chào {anh|chị} ạ" → "Chào anh ạ". */
function spin(text: string) {
  return String(text || "").replace(/\{([^{}]*)\}/g, (_m, group) => {
    const opts = group.split("|");
    return opts[Math.floor(Math.random() * opts.length)];
  });
}

function findVisible(sel: string) {
  for (const el of document.querySelectorAll<HTMLElement>(sel)) {
    const r = el.getBoundingClientRect();
    if (r.width > 40 && r.height > 4) return el;
  }
  return null;
}

/**
 * Đẩy bài (up-bài): bấm vào ô bình luận, gõ nội dung, Enter.
 * Chạy trong tab của người dùng nên là thao tác thật — chỉ gọi khi người dùng bấm.
 */
export async function bump({ message, dryRun = false }: any = {}) {
  const text = spin(message || "").trim();
  if (!text) return { ok: false, error: "chưa có nội dung bình luận" };
  if (dryRun) return { ok: true, kind: "bump", dryRun: true, message: text };

  const editor =
    findVisible('div[role="textbox"][contenteditable="true"]') ||
    findVisible('div[contenteditable="true"][data-lexical-editor="true"]') ||
    findVisible('div[contenteditable="true"]');
  if (!editor) return { ok: false, error: "không thấy ô bình luận (mở bài viết rồi thử lại)" };

  editor.focus();
  editor.click();
  await sleep(400);

  // Gõ từng ký tự để Lexical/Draft nhận sự kiện beforeinput.
  for (const ch of text) {
    editor.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: ch, bubbles: true, cancelable: true }));
    if (document.execCommand) {
      try { document.execCommand("insertText", false, ch); } catch { /* bỏ qua */ }
    }
    await sleep(8);
  }
  await sleep(500);

  // Gửi bằng Enter.
  const keyOpts = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true };
  editor.dispatchEvent(new KeyboardEvent("keydown", keyOpts));
  editor.dispatchEvent(new KeyboardEvent("keypress", keyOpts));
  editor.dispatchEvent(new KeyboardEvent("keyup", keyOpts));
  await sleep(1500);

  const left = norm(editor.innerText || "");
  return { ok: true, kind: "bump", message: text, sent: left.length === 0, remaining: left.slice(0, 120) };
}
