export async function staffReplied(inbox, kenh, ma, chu) {
  const khoa = await inbox.recordMessage(kenh, ma, { vai: "nhan_vien", chu });
  await inbox.takeOver(khoa);
}

// Bot đã soạn xong nhưng nền tảng từ chối: ghi vào hộp thư để chủ thấy khách CHƯA nhận được,
// thay vì để câu trả lời nằm đó như đã gửi.
export async function reportSendFailure(inbox, reportError, kenh, ma, lyDo) {
  await inbox.recordMessage(kenh, ma, { vai: "loi", chu: "Chưa gửi được tới khách: " + lyDo });
  reportError(kenh, lyDo);
}


export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
