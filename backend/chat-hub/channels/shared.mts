export async function staffReplied(inbox, channel, contactId, text) {
  const key = await inbox.recordMessage(channel, contactId, { role: "nhan_vien", text });
  await inbox.takeOver(key);
}

// Bot đã soạn xong nhưng nền tảng từ chối: ghi vào hộp thư để chủ thấy khách CHƯA nhận được,
// thay vì để câu trả lời nằm đó như đã gửi.
export async function reportSendFailure(inbox, reportError, channel, contactId, reason) {
  await inbox.recordMessage(channel, contactId, { role: "loi", text: "Chưa gửi được tới khách: " + reason });
  reportError(channel, reason);
}


export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
