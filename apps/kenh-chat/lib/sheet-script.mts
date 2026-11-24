// Mã Apps Script khách dán vào Sheet riêng tư (Tiện ích mở rộng → Apps Script), chạy hàm caiDat một lần.
export function buildSheetScript(target, secret, kind) {
  return `const DICH = ${JSON.stringify(target)}, MA = ${JSON.stringify(secret)}, LOAI = ${JSON.stringify(kind)};
const TAB = ""; // để trống = tab đầu tiên; muốn tab khác thì ghi đúng tên tab

function guiRevid() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = TAB ? ss.getSheetByName(TAB) : ss.getSheets()[0];
  const csv = sh.getDataRange().getDisplayValues().map((r) => r.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(",")).join("\\n");
  const r = UrlFetchApp.fetch(DICH, { method: "post", contentType: "application/json", muteHttpExceptions: true,
    payload: JSON.stringify({ ma: MA, loai: LOAI, khoa: ss.getId() + "#" + sh.getSheetId(), csv }) });
  console.log(r.getResponseCode() + " " + r.getContentText());
}

function caiDat() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("guiRevid").forSpreadsheet(ss).onChange().create();
  ScriptApp.newTrigger("guiRevid").forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger("guiRevid").timeBased().everyMinutes(5).create();
  guiRevid();
}
`;
}
