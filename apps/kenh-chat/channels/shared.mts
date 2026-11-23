export async function staffReplied(inbox, channel, contactId, text) {
  const key = await inbox.recordMessage(channel, contactId, { vai: "nhan_vien", chu: text });
  await inbox.takeOver(key);
}

// Bot đã soạn xong nhưng nền tảng từ chối: ghi vào hộp thư để chủ thấy khách CHƯA nhận được,
// thay vì để câu trả lời nằm đó như đã gửi.
export async function reportSendFailure(inbox, reportError, channel, contactId, lyDo) {
  await inbox.recordMessage(channel, contactId, { vai: "loi", chu: "Chưa gửi được tới khách: " + lyDo });
  reportError(channel, lyDo);
}


export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
