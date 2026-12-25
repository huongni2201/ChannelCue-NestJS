// Mã Apps Script khách dán vào Sheet riêng tư (Tiện ích mở rộng → Apps Script), chạy hàm install một lần.
// Khóa JSON gửi lên (code, kind, key, csv) là giao thức với máy chủ, giữ nguyên.
export function buildSheetScript(target: string, secret: string, kind: string) {
  return `const TARGET = ${JSON.stringify(target)}, SECRET = ${JSON.stringify(secret)}, KIND = ${JSON.stringify(kind)};
const TAB = ""; // để trống = tab đầu tiên; muốn tab khác thì ghi đúng tên tab

function pushToRevid() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = TAB ? ss.getSheetByName(TAB) : ss.getSheets()[0];
  const csv = sh.getDataRange().getDisplayValues().map((r) => r.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(",")).join("\\n");
  const r = UrlFetchApp.fetch(TARGET, { method: "post", contentType: "application/json", muteHttpExceptions: true,
    headers: { "x-sheet-secret": SECRET },
    payload: JSON.stringify({ code: SECRET, kind: KIND, key: ss.getId() + "#" + sh.getSheetId(), csv }) });
  console.log(r.getResponseCode() + " " + r.getContentText());
}

function install() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === "pushToRevid").forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("pushToRevid").forSpreadsheet(ss).onChange().create();
  ScriptApp.newTrigger("pushToRevid").forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger("pushToRevid").timeBased().everyMinutes(5).create();
  pushToRevid();
}
`;
}
