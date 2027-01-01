import { asError } from "../../../infrastructure/errors.js";

export async function staffReplied(inbox: import("../domain/inbox.mjs").Inbox, channel: string, contactId: string, text: string, minutes?: number, at?: number) {
  const key = await inbox.recordMessage(channel, contactId, { role: "staff", text, at });
  await inbox.takeOver(key, minutes);
}

// Bot đã soạn xong nhưng nền tảng từ chối: ghi vào hộp thư để chủ thấy khách CHƯA nhận được,
// thay vì để câu trả lời nằm đó như đã gửi.
export async function reportSendFailure(inbox: import("../domain/inbox.mjs").Inbox, reportError: (channel: string, error: string) => void, channel: string, contactId: string, reason: string) {
  await inbox.recordMessage(channel, contactId, { role: "error", text: "Chưa gửi được tới khách: " + reason });
  reportError(channel, reason);
}


export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Chia chữ thành các phần không quá `max` ký tự, ưu tiên ngắt ở xuống dòng rồi tới dấu cách. */
export function splitText(text: string, max: number): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const head = rest.slice(0, max + 1);
    let cut = head.lastIndexOf("\n");
    if (cut < max / 2) cut = head.lastIndexOf(" ");
    // Chữ liền: cắt cứng, không tách đôi một biểu tượng cảm xúc.
    if (cut < max / 2) cut = /[\uD800-\uDBFF]/.test(rest[max - 1]) ? max - 1 : max;
    parts.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  return rest ? [...parts, rest] : parts;
}

/** Gửi chữ dài thành nhiều tin liên tiếp. Đã có phần tới khách mà phần sau lỗi thì là "chưa rõ": gửi lại sẽ lặp phần đầu. */
export async function sendText(text: string, max: number, sendOne: (part: string) => Promise<unknown>) {
  const parts = splitText(text, max);
  for (const [index, part] of parts.entries()) {
    try { await sendOne(part); }
    catch (caught) {
      if (!index) throw caught;
      throw Object.assign(new Error(`Đã gửi ${index}/${parts.length} phần, phần sau lỗi: ${asError(caught).message}`, { cause: caught }), { unsure: true });
    }
  }
}

// Đã có phần tới khách thì ảnh lỗi chỉ ghi lại: báo cả lượt thất bại sẽ làm người gọi gửi lại phần chữ.
export async function sendImages(inbox: import("../domain/inbox.mjs").Inbox, reportError: (channel: string, error: string) => void, channel: string, contactId: string, images: string[], textSent: boolean, sendOne: (url: string) => Promise<unknown>) {
  let delivered = textSent;
  for (const url of images) {
    try { await sendOne(url); delivered = true; }
    catch (err) {
      if (!delivered) throw err;
      await reportSendFailure(inbox, reportError, channel, contactId, "ảnh — " + (err instanceof Error ? err.message : String(err)));
    }
  }
}
