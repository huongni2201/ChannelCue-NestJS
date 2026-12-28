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
