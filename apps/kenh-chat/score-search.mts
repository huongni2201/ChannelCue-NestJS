// Chấm điểm tìm tài liệu — chạy lại mỗi khi sửa tài liệu hoặc nâng cấp bot:
//   node dist/score-search.mjs
// Đọc data/cau-mau.txt, mỗi dòng: câu khách hay hỏi | chữ phải có trong đoạn tìm được
//   ví dụ:  ship ra Hà Nội mất mấy ngày | 2-3 ngày
// Chưa có tệp thì tự tạo từ các câu nhân viên đã trả lời tay (bảng học). Không tốn credit:
// chỉ chấm bước tìm trên máy, không gọi AI.
import fs from "node:fs";
import path from "node:path";
import { KnowledgeBase, openKnowledgeBase } from "./domain/knowledge-base.mjs";
import { stripDiacritics } from "./lib/text.mjs";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const DATA = process.env.KENH_DATA || path.join(APP_DIR, "data");
const FILE = path.join(DATA, "cau-mau.txt");
const db = await openKnowledgeBase(DATA);
const kho = new KnowledgeBase(db);

if (!fs.existsSync(FILE)) {
  const hoc = await db.all("SELECT hoi, tra FROM hoc WHERE tra != '' ORDER BY luc DESC LIMIT 30");
  fs.writeFileSync(FILE, "# câu khách hỏi | chữ phải có trong tài liệu tìm được\n"
    + hoc.map((h) => `${h.hoi.replace(/\|/g, " ")} | ${h.tra.replace(/\|/g, " ").slice(0, 30)}`).join("\n") + "\n");
  console.log(`Đã tạo ${FILE} (${hoc.length} câu). Sửa cột phải cho đúng rồi chạy lại.`);
  if (!hoc.length) process.exit(0);
}

const chuan = (s) => stripDiacritics(String(s).toLowerCase()).replace(/\s+/g, " ");
let dat = 0, total = 0;
for (const dong of fs.readFileSync(FILE, "utf8").split("\n")) {
  if (!dong.trim() || dong.startsWith("#")) continue;
  const [question, can = ""] = dong.split("|").map((x) => x.trim());
  const doan = await kho.search(question);
  const ok = can ? doan.some((d) => chuan(d.chu).includes(chuan(can))) : doan.length > 0;
  total++; if (ok) dat++;
  console.log(`${ok ? "✓" : "✗"} ${question}${ok ? "" : `  → ${doan.length ? "tìm ra đoạn khác: " + doan[0].chu.slice(0, 60) : "không tìm ra đoạn nào"}`}`);
}
console.log(`\nĐúng ${dat}/${total}${total ? ` (${Math.round(dat / total * 100)}%)` : ""}. Câu ✗: thêm vào tài liệu đúng cách khách hay gọi, hoặc thêm câu "hỏi nhanh".`);

await db.close();
