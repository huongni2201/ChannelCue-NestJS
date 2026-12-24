// Đổi bảng tour (Excel) thành bản chữ để nạp vào mục Tài liệu của ChannelCue.
// Dùng: node tools/tour-xlsx-to-txt.mjs [bảng.xlsx] [ra.txt]
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import readXlsxFile from "read-excel-file/node";

// ChannelCue cắt tài liệu thành đoạn; dòng ngắn hơn mức này thì luôn còn nguyên trong một đoạn.
const MAX_LINE = 270;
const BASE_COLUMNS = ["Mã", "Tên", "Nhóm", "Điểm đến", "Khởi hành từ", "Thời gian", "Giá", "Giá trẻ em", "Ngày khởi hành", "Ghi chú"];

function clean(value) {
  if (value instanceof Date) return value.toLocaleDateString("vi-VN", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" });
  // ". " giữa dòng sẽ bị coi là chỗ cắt đoạn nên đổi thành "; ".
  return String(value ?? "").trim().replace(/\s*\n\s*/g, "; ").replace(/\.\s+/g, "; ");
}

const money = (value) => (typeof value === "number" ? `${value.toLocaleString("vi-VN")}đ` : clean(value));

/** Xếp các ý vào dòng ≤ MAX_LINE; dòng nào cũng mở đầu bằng `head` để đứng một mình vẫn hiểu được. */
function pack(head, parts, separator = ", ") {
  const lines = [];
  let line = "";
  for (const part of parts.filter(Boolean)) {
    if (line && `${line}${separator}${part}`.length <= MAX_LINE) { line += separator + part; continue; }
    if (line) lines.push(line);
    line = head + ":";
    for (const word of part.split(" ")) {
      if (line.length + word.length + 1 > MAX_LINE && line !== head + ":") { lines.push(line); line = head + ":"; }
      line += " " + word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const rowsOf = (sheets, name) => sheets.find((s) => s.sheet === name)?.data ?? [];

export function toText(sheets) {
  const [header = [], ...rows] = rowsOf(sheets, "Tour");
  const columns = header.map((h) => clean(h));
  if (!columns.includes("Tên") || !columns.includes("Giá")) throw new Error('Cần sheet "Tour" có cột "Tên" và "Giá".');

  const tours = rows
    .map((row) => Object.fromEntries(columns.map((column, i) => [column, row[i]])))
    .filter((t) => clean(t["Tên"]) && !clean(t["Mã"]).startsWith("VIDU"));   // dòng ví dụ có giá bịa, không cho bot học

  const details = [];
  const seasons = new Map();   // mùa → tên tour → giá thấp nhất
  for (const t of tours) {
    const season = clean(t["Nhóm"]);
    const title = [clean(t["Tên"]), clean(t["Thời gian"])].filter(Boolean).join(" ");
    const note = clean(t["Ghi chú"]);
    const head = `${season ? `${season}: ` : ""}${title}${note ? ` (${note})` : ""}`;
    const from = clean(t["Khởi hành từ"]), dates = clean(t["Ngày khởi hành"]), child = money(t["Giá trẻ em"]);
    const price = money(t["Giá"]);
    details.push(...pack(head, [
      from && `đón ${from}`,
      [dates && `khởi hành ${dates}`, price ? `giá ${price}/khách` : "giá: liên hệ"].filter(Boolean).join(", "),
      child && `giá trẻ em ${child}`,
      clean(t["Điểm đến"]) !== clean(t["Tên"]) && clean(t["Điểm đến"]) && `điểm đến ${clean(t["Điểm đến"])}`,
      ...columns.filter((c) => c && !BASE_COLUMNS.includes(c) && clean(t[c])).map((c) => `${c.toLowerCase()} ${clean(t[c])}`),
    ]));

    const list = seasons.get(season) ?? seasons.set(season, new Map()).get(season);
    const known = list.get(title);
    if (known === undefined || (typeof t["Giá"] === "number" && !(known <= t["Giá"]))) list.set(title, t["Giá"]);
  }

  const summary = [...seasons].flatMap(([season, list]) =>
    pack(`Danh sách tour${season ? ` ${season}` : ""}`, [...list].map(([title, price]) => `tour ${title}${money(price) ? ` từ ${money(price)}` : ""}`), "; "));
  const info = rowsOf(sheets, "Thông tin chung").slice(1)
    .flatMap(([item, content]) => (clean(content) ? pack(clean(item), [clean(content)]) : []));

  return [...info, ...summary, ...details].join("\n") + "\n";
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [input = "tour-data/danh-sach-tour.xlsx", output = "tour-data/lich-tour-cho-bot.txt"] = process.argv.slice(2);
  try {
    const text = toText(await readXlsxFile(fs.readFileSync(input)));
    fs.writeFileSync(output, text, "utf8");
    console.log(`Đã ghi ${text.trim().split("\n").length} dòng vào ${output}. Nạp tệp này vào mục Tài liệu (cùng tên sẽ ghi đè bản cũ).`);
  } catch (error) {
    console.error(`Không đổi được: ${error.message}`);
    process.exitCode = 1;
  }
}
