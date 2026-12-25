export async function staffReplied(inbox: import("../domain/inbox.mjs").Inbox, channel: string, contactId: string, text: string, minutes?: number) {
  const key = await inbox.recordMessage(channel, contactId, { role: "nhan_vien", text });
  await inbox.takeOver(key, minutes);
}

// Bot đã soạn xong nhưng nền tảng từ chối: ghi vào hộp thư để chủ thấy khách CHƯA nhận được,
// thay vì để câu trả lời nằm đó như đã gửi.
export async function reportSendFailure(inbox: import("../domain/inbox.mjs").Inbox, reportError: (channel: string, error: string) => void, channel: string, contactId: string, reason: string) {
  await inbox.recordMessage(channel, contactId, { role: "loi", text: "Chưa gửi được tới khách: " + reason });
  reportError(channel, reason);
}


export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
