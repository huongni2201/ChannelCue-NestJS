// Mã Apps Script chủ app dán vào một dự án RIÊNG ở script.google.com (không gắn trong Sheet: người có quyền
// sửa Sheet sẽ đọc được mã, tức là đọc được khoá). Chạy install một lần; sau đó run 5 phút một lần.
// Thân mã là String.raw: không dùng dấu backtick hay ${} bên trong.
const BODY = String.raw`
const CHUNK = 20 * 1024 * 1024, BUDGET_MS = 4.5 * 60 * 1000, BATCH = 50;
const TAB = "Bài đăng", PLACES = "Nơi đăng";
const HEADERS = ["ID", "Giờ đăng (dd/mm/yyyy hh:mm)", "Nội dung", "Ảnh/Video (mỗi link Drive một dòng)", "Nơi đăng (mỗi nơi một dòng)", "Trạng thái", "Kết quả", "Mã duyệt"];
const ID = 0, AT = 1, CONTENT = 2, FILES = 3, TARGETS = 4, STATUS = 5, RESULT = 6, APPROVAL = 7;
const EDITED = "Đã sửa sau khi duyệt, cần duyệt lại";
const FINISHED = /^Đã đăng(?! \d+\/)/; // "Đã đăng 1/2 nơi, tạm hoãn…" chưa phải xong
const IMAGE = "ảnh-chèn-trong-ô";
const UNCONFIRMED = "Chưa ghi được xác nhận duyệt, chọn nhap rồi chọn lại duyet";
const FILE_CHANGED = "Tệp Drive đã đổi hoặc chưa khoá được phiên bản lúc duyệt, cần duyệt lại";

function install() {
  const props = PropertiesService.getScriptProperties();
  let ss = null;
  const oldId = props.getProperty("SHEET_ID");
  try { if (oldId && !DriveApp.getFileById(oldId).isTrashed()) ss = SpreadsheetApp.openById(oldId); } catch (e) {}
  if (!ss) { ss = SpreadsheetApp.create("Lịch đăng bài ChannelCue"); props.setProperty("SHEET_ID", ss.getId()); }
  let folder = null;
  try { folder = DriveApp.getFolderById(props.getProperty("FOLDER_ID")); if (folder.isTrashed()) folder = null; } catch (e) { folder = null; }
  if (!folder) { folder = DriveApp.createFolder("Ảnh, video bài đăng"); props.setProperty("FOLDER_ID", folder.getId()); }

  ss.setSpreadsheetTimeZone("Asia/Ho_Chi_Minh");
  ss.setSpreadsheetLocale("vi_VN");
  const sheet = ss.getSheetByName(TAB) || ss.getSheets()[0].setName(TAB);
  const places = ss.getSheetByName(PLACES) || ss.insertSheet(PLACES);
  const rows = sheet.getMaxRows() - 1;
  sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight("bold");
  sheet.setFrozenRows(1);
  sheet.getRange(2, AT + 1, rows, 1).setNumberFormat("dd/MM/yyyy HH:mm");
  sheet.getRange(2, CONTENT + 1, rows, 3).setWrap(true);
  sheet.getRange(2, STATUS + 1, rows, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(["nhap", "duyet", "huy"], true).setAllowInvalid(false).build());
  sheet.getRange(2, TARGETS + 1, rows, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInRange(places.getRange("A2:A"), true).setAllowInvalid(true).build());
  sheet.hideColumns(APPROVAL + 1);
  places.getRange(1, 1).setValue("Nơi đăng hợp lệ (chép đúng từng chữ)");

  sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE).forEach(function (p) { p.remove(); });
  sheet.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function (p) { p.remove(); });
  places.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function (p) { p.remove(); });
  // Khoá cả trang: dòng thêm về sau cũng bị khoá. Cần thêm dòng cho người soạn thì chạy lại install.
  const guard = sheet.protect();
  guard.setUnprotectedRanges([sheet.getRange("B2:E")]);
  lockToOwner(guard);
  lockToOwner(places.protect());

  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("run").timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger("stamp").forSpreadsheet(ss).onEdit().create();
  console.log("Sheet: " + ss.getUrl());
  console.log("Thư mục ảnh, video: " + folder.getUrl());
  run();
}

function lockToOwner(protection) {
  protection.addEditor(Session.getEffectiveUser());
  protection.removeEditors(protection.getEditors());
  if (protection.canDomainEdit()) protection.setDomainEdit(false);
}

// Chủ vừa chọn "duyet" thì chốt nội dung ngay, không đợi lượt 5 phút.
function stamp(e) {
  const range = e.range, sheet = range.getSheet();
  if (sheet.getName() !== TAB) return;
  if (range.getColumn() > STATUS + 1 || range.getColumn() + range.getNumColumns() <= STATUS + 1) return;
  for (let line = Math.max(2, range.getRow()); line < range.getRow() + range.getNumRows(); line++) {
    const v = read(sheet, line, 1)[0];
    sheet.getRange(line, APPROVAL + 1).setValue(statusOf(v) === "approved" ? approvalOf(v) : "");
  }
}

function run() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(0)) return;
  try { cycle(); } finally { lock.releaseLock(); }
}

function statusOf(v) { const label = v[STATUS].trim().toLowerCase() || "nhap"; return label === "nhap" ? "draft" : label === "duyet" ? "approved" : label === "huy" ? "cancelled" : "invalid"; }

function digest(text) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)); }
function revOf(v) { return "v" + digest([v[AT], v[CONTENT], v[FILES], v[TARGETS]].join("\u0000")); }
function links(text) { return text.split(/\s+/).filter(Boolean); }
function versionOf(files) { return digest(files.map(function (f) { return f.rev; }).join("\u0000")); }

// Mã duyệt = mã chữ của dòng + mã phiên bản tệp Drive lúc chủ chọn duyet (link giữ nguyên mà tệp bị thay vẫn bắt được).
// Không đọc được tệp thì chỉ có mã chữ: lượt chạy báo lỗi tệp, đọc được rồi vẫn phải duyệt lại.
function approvalOf(v) {
  try {
    const files = links(v[FILES]).map(driveFile);
    return files.length ? revOf(v) + " " + versionOf(files) : revOf(v);
  } catch (e) { return revOf(v); }
}
function textApproved(v) { return v[APPROVAL].split(" ")[0] === revOf(v); }

// Ảnh chèn thẳng vào ô hiện ra là ô trống: đánh dấu để không đăng bài thiếu ảnh.
function read(sheet, first, count) {
  const range = sheet.getRange(first, 1, count, HEADERS.length);
  const shown = range.getDisplayValues(), values = range.getValues(), formulas = range.getFormulas();
  shown.forEach(function (v, i) { if (!v[FILES] && (formulas[i][FILES] || values[i][FILES] !== "")) v[FILES] = IMAGE; });
  return shown;
}

function table(sheet) {
  const last = sheet.getLastRow();
  return last < 2 ? [] : read(sheet, 2, last - 1);
}

// Gán ID, tách dòng chép trùng, bỏ duyệt dòng bị sửa. Không gọi mạng.
function prepare(sheet) {
  const rows = [], all = table(sheet), keeper = {};
  // ID bị chép sang nhiều dòng: dòng còn khớp mã duyệt là dòng gốc, không có thì dòng đầu.
  all.forEach(function (v, i) {
    if (!v[ID]) return;
    if (keeper[v[ID]] === undefined || (!textApproved(all[keeper[v[ID]]]) && textApproved(v))) keeper[v[ID]] = i;
  });
  all.forEach(function (v, i) {
    function set(col, value) { v[col] = value; sheet.getRange(i + 2, col + 1).setValue(value); }
    if (!v[ID]) {
      if (!v[CONTENT].trim() && !v[FILES].trim()) return;
      set(ID, Utilities.getUuid());
    } else if (keeper[v[ID]] !== i) {
      set(ID, Utilities.getUuid()); set(STATUS, "nhap"); set(RESULT, ""); set(APPROVAL, "");
    }
    if (statusOf(v) === "approved") {
      // Chỉ stamp (lúc chủ chọn duyet) được tạo mã duyệt; ở đây mà tự tạo là duyệt thay chủ.
      if (!v[APPROVAL]) { if (!FINISHED.test(v[RESULT])) set(RESULT, UNCONFIRMED); return; }
      if (!textApproved(v)) { set(STATUS, "nhap"); set(APPROVAL, ""); set(RESULT, EDITED); }
    } else if (v[APPROVAL]) set(APPROVAL, "");
    // App nhận cả mã tệp: duyệt lại sau khi tệp đổi phải là phiên bản mới.
    rows.push({ id: v[ID], status: statusOf(v), rev: statusOf(v) === "approved" ? v[APPROVAL] : revOf(v), at: v[AT], content: v[CONTENT], files: v[FILES], targets: v[TARGETS], result: v[RESULT] });
  });
  return rows;
}

function needsSync(row) {
  if (FINISHED.test(row.result)) return false;
  if (row.status === "approved") return true;
  if (row.status === "cancelled") return row.result !== "Đã huỷ";
  return row.result !== "" && row.result !== "Chưa duyệt";
}

function call(path, options) {
  options.method = "post";
  options.muteHttpExceptions = true;
  options.headers = { "x-post-sheet-secret": SECRET };
  return UrlFetchApp.fetch(ORIGIN + path, options);
}

// null = app không trả lời.
function sync(rows) {
  const out = { targets: [], rows: [] };
  for (let i = 0; i === 0 || i < rows.length; i += BATCH) {
    try {
      const res = call("/webhook/post-sheet", { contentType: "application/json", payload: JSON.stringify({ rows: rows.slice(i, i + BATCH) }) });
      if (res.getResponseCode() !== 200) return null;
      const body = JSON.parse(res.getContentText());
      out.targets = body.targets;
      out.rows = out.rows.concat(body.rows);
    } catch (e) { console.log("Không gọi được app: " + e.message); return null; }
  }
  return out;
}

function driveFile(link) {
  if (link === IMAGE) throw new Error("ô Ảnh/Video có ảnh chèn thẳng, thay bằng link Drive");
  if (link.indexOf("/folders/") >= 0) throw new Error("link thư mục không dùng được, chép link của từng tệp");
  const found = link.match(/\/d\/([\w-]{20,})/) || link.match(/[?&]id=([\w-]{20,})/);
  if (!found) throw new Error("link Drive không hợp lệ: " + link);
  let meta;
  try { meta = Drive.Files.get(found[1], { fields: "id,name,mimeType,size,md5Checksum,modifiedTime", supportsAllDrives: true }); }
  catch (e) { throw new Error("Không đọc được tệp, kiểm tra quyền: " + link); }
  return { id: found[1], link: link, name: meta.name, type: meta.mimeType, size: Number(meta.size), rev: meta.md5Checksum || meta.modifiedTime };
}

function lines(text) { return text.split("\n").map(function (s) { return s.trim(); }).filter(Boolean); }

function upload(file, offset, deadline) {
  while (offset < file.size && Date.now() < deadline) {
    const end = Math.min(offset + CHUNK, file.size) - 1;
    const part = UrlFetchApp.fetch("https://www.googleapis.com/drive/v3/files/" + file.id + "?alt=media&supportsAllDrives=true", {
      headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken(), Range: "bytes=" + offset + "-" + end }, muteHttpExceptions: true });
    const code = part.getResponseCode();
    if (code !== 206 && !(code === 200 && offset === 0 && end === file.size - 1)) throw new Error("Drive không cho tải " + file.name + " (" + code + ")");
    // Đọc lại sau khi tải: tệp bị thay giữa chừng thì không gửi khúc này.
    if (driveFile(file.link).rev !== file.rev) throw new Error(file.name + " đã đổi trên Drive trong lúc tải, cần duyệt lại");
    const query = ["id", "rev", "size", "type", "name"].map(function (k) { return k + "=" + encodeURIComponent(file[k]); }).join("&");
    const sent = call("/webhook/post-sheet/media?" + query + "&offset=" + offset, { contentType: "application/octet-stream", payload: part.getContent() });
    if (sent.getResponseCode() !== 200) {
      let reason = "mã " + sent.getResponseCode();
      try { reason = JSON.parse(sent.getContentText()).error || reason; } catch (e) {}
      throw new Error("App chưa nhận được " + file.name + ": " + reason);
    }
    const next = JSON.parse(sent.getContentText()).offset;
    if (next === offset) return;
    offset = next;
  }
}

// Ghi theo ID, đọc lại ngay trước khi ghi: người khác có thể đã chèn hay sắp xếp dòng.
function write(sheet, results) {
  table(sheet).forEach(function (v, i) {
    const text = results[v[ID]];
    if (!text || text === v[RESULT]) return;
    if ((v[RESULT] === EDITED || v[RESULT] === FILE_CHANGED) && text === "Chưa duyệt") return;
    sheet.getRange(i + 2, RESULT + 1).setValue(text);
  });
}

function revoke(sheet, id) {
  table(sheet).forEach(function (v, i) {
    if (v[ID] !== id) return;
    sheet.getRange(i + 2, STATUS + 1).setValue("nhap");
    sheet.getRange(i + 2, APPROVAL + 1).setValue("");
    sheet.getRange(i + 2, RESULT + 1).setValue(FILE_CHANGED);
  });
}

function writePlaces(ss, targets) {
  const places = ss.getSheetByName(PLACES);
  if (!places) return;
  const last = places.getLastRow();
  const old = last < 2 ? [] : places.getRange(2, 1, last - 1, 1).getDisplayValues().map(function (r) { return r[0]; });
  if (old.join("\n") === targets.join("\n")) return;
  if (last >= 2) places.getRange(2, 1, last - 1, 1).clearContent();
  if (targets.length) places.getRange(2, 1, targets.length, 1).setValues(targets.map(function (t) { return [t]; }));
}

function cycle() {
  const started = Date.now();
  const id = PropertiesService.getScriptProperties().getProperty("SHEET_ID");
  if (!id) throw new Error("Chạy hàm install trước");
  const ss = SpreadsheetApp.openById(id);
  const sheet = ss.getSheetByName(TAB);
  if (!sheet || sheet.getRange(1, 1, 1, HEADERS.length).getDisplayValues()[0].join("|") !== HEADERS.join("|")) {
    throw new Error("Cột trong Sheet đã bị đổi, đặt lại đúng thứ tự: " + HEADERS.join(", "));
  }

  // LIVE: ID các dòng duyet còn chờ đăng. Dòng nào biến mất khỏi Sheet thì báo app huỷ.
  // shortcut: một ô thuộc tính chứa 9KB, khoảng 230 ID cùng chờ; quá thì chia nhiều ô.
  const props = PropertiesService.getScriptProperties();
  const all = prepare(sheet), present = {};
  table(sheet).forEach(function (v) { present[v[ID]] = true; });
  const live = JSON.parse(props.getProperty("LIVE") || "[]");
  const gone = live.filter(function (k) { return !present[k]; });
  const rows = all.filter(needsSync).concat(gone.map(function (k) { return { id: k, status: "cancelled", rev: "deleted", result: "" }; }));
  const sending = rows.filter(function (r) { return r.status === "approved" && live.indexOf(r.id) < 0; }).map(function (r) { return r.id; });
  props.setProperty("LIVE", JSON.stringify(live.concat(sending))); // ghi trước khi gửi: mất phản hồi vẫn huỷ được
  const cancelled = {};
  // cancelled: ID app đã xác nhận dừng (trả lời không keep cho một yêu cầu huỷ hoặc về nháp).
  function ask(list) {
    const stopping = {};
    list.forEach(function (r) { if (r.status !== "approved") stopping[r.id] = true; });
    const out = sync(list);
    if (out) out.rows.forEach(function (reply) { if (stopping[reply.id] && !reply.keep) cancelled[reply.id] = true; });
    return out;
  }
  // Đọc lại Sheet: tải tệp lâu, dòng có thể đã bị xoá hay sửa sau khi đọc.
  function current(list) {
    const now = {};
    table(sheet).forEach(function (v) { if (v[ID]) now[v[ID]] = v; });
    return list.filter(function (r) { return r.status !== "approved" || (now[r.id] && statusOf(now[r.id]) === "approved" && textApproved(now[r.id]) && now[r.id][APPROVAL] === r.rev); });
  }
  // Dòng đã mất khỏi Sheet, hoặc đổi sang huy/nhap, vẫn giữ trong LIVE tới khi app xác nhận dừng.
  function remember() {
    const shown = table(sheet), there = {};
    shown.forEach(function (v) { if (v[ID]) there[v[ID]] = v; });
    const next = shown.filter(function (v) {
      return v[ID] && statusOf(v) === "approved" && !FINISHED.test(v[RESULT]) && !/^(Lỗi|Đăng một phần)/.test(v[RESULT]);
    }).map(function (v) { return v[ID]; });
    live.concat(sending).forEach(function (k) {
      const v = there[k];
      const stopping = !v || (statusOf(v) !== "approved" && needsSync({ status: statusOf(v), result: v[RESULT] }));
      if (stopping && !cancelled[k] && next.indexOf(k) < 0) next.push(k);
    });
    props.setProperty("LIVE", JSON.stringify(next));
  }
  const results = {}, byId = {};
  rows.forEach(function (r) { byId[r.id] = r; });
  function unreachable() {
    rows.forEach(function (r) { if (r.status === "approved") results[r.id] = "App chưa trả lời, sẽ thử lại"; });
    write(sheet, results);
  }

  const first = ask(rows.map(function (r) { return { id: r.id, status: r.status, rev: r.rev }; }));
  if (!first) return unreachable();
  writePlaces(ss, first.targets);

  const errors = {}, metas = {}, full = [];
  first.rows.forEach(function (reply) {
    if (!reply.full) { results[reply.id] = reply.result; return; }
    const r = byId[reply.id];
    try {
      const files = links(r.files).map(driveFile);
      if (files.length && r.rev.split(" ")[1] !== versionOf(files)) return revoke(sheet, r.id);
      files.forEach(function (f) { metas[f.id] = f; });
      full.push({ id: r.id, status: r.status, rev: r.rev, at: r.at, content: r.content, targets: lines(r.targets), files: files });
    } catch (e) { errors[r.id] = "Lỗi: " + e.message; }
  });

  if (full.length) {
    const second = ask(current(full));
    if (!second) return unreachable();
    const waiting = [];
    second.rows.forEach(function (reply) {
      results[reply.id] = reply.result;
      if (reply.need) waiting.push(reply);
    });
    if (waiting.length) {
      Object.keys(errors).forEach(function (k) { results[k] = errors[k]; });
      write(sheet, results); // hiện "Đang tải" trước khi gửi
      waiting.forEach(function (reply) {
        try { reply.need.forEach(function (n) { upload(metas[n.fileId], n.offset, started + BUDGET_MS); }); }
        catch (e) { errors[reply.id] = "Lỗi: " + e.message; }
      });
      const ids = {};
      waiting.forEach(function (reply) { ids[reply.id] = true; });
      const third = ask(current(full.filter(function (r) { return ids[r.id]; })));
      if (third) third.rows.forEach(function (reply) { results[reply.id] = reply.result; });
    }
  }
  Object.keys(errors).forEach(function (k) { results[k] = errors[k]; });
  write(sheet, results);
  remember();
}
`;

export function buildPostSheetScript(origin: string, secret: string) {
  return `const ORIGIN = ${JSON.stringify(origin)}, SECRET = ${JSON.stringify(secret)};\n${BODY}`;
}
