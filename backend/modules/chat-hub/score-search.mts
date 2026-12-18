// Chấm điểm tìm tài liệu — chạy lại mỗi khi sửa tài liệu hoặc nâng cấp bot:
//   node dist/score-search.mjs
// Đọc data/cau-mau.txt, mỗi dòng: câu khách hay hỏi | chữ phải có trong đoạn tìm được
//   ví dụ:  ship ra Hà Nội mất mấy ngày | 2-3 ngày
// Chưa có tệp thì tự tạo từ các câu nhân viên đã trả lời tay (bảng học). Không tốn credit:
// chỉ chấm bước tìm trên máy, không gọi AI.
import fs from "node:fs";
import path from "node:path";
import { BACKEND_DIR } from "../../infrastructure/store.js";
import { KnowledgeBase, openKnowledgeBase } from "./domain/knowledge-base.mjs";
import { stripDiacritics } from "./lib/text.mjs";

const APP_DIR = path.join(BACKEND_DIR, "modules", "chat-hub");
const DATA = process.env.KENH_DATA || path.join(APP_DIR, "data");
const FILE = path.join(DATA, "cau-mau.txt");
const db = await openKnowledgeBase(DATA);
const knowledgeBase = new KnowledgeBase(db);

if (!fs.existsSync(FILE)) {
  const learned = await db.all("SELECT question, answer FROM learned_answers WHERE answer != '' ORDER BY created_at DESC LIMIT 30");
  fs.writeFileSync(FILE, "# câu khách hỏi | chữ phải có trong tài liệu tìm được\n"
    + learned.map((h) => `${h.question.replace(/\|/g, " ")} | ${h.answer.replace(/\|/g, " ").slice(0, 30)}`).join("\n") + "\n");
  console.log(`Đã tạo ${FILE} (${learned.length} câu). Sửa cột phải cho đúng rồi chạy lại.`);
  if (!learned.length) process.exit(0);
}

const normalize = (s: string) => stripDiacritics(String(s).toLowerCase()).replace(/\s+/g, " ");
let passed = 0, total = 0;
for (const line of fs.readFileSync(FILE, "utf8").split("\n")) {
  if (!line.trim() || line.startsWith("#")) continue;
  const [question, expected = ""] = line.split("|").map((x) => x.trim());
  const passages = await knowledgeBase.search(question);
  const ok = expected ? passages.some((d) => normalize(d.text).includes(normalize(expected))) : passages.length > 0;
  total++; if (ok) passed++;
  console.log(`${ok ? "✓" : "✗"} ${question}${ok ? "" : `  → ${passages.length ? "tìm ra đoạn khác: " + passages[0].text.slice(0, 60) : "không tìm ra đoạn nào"}`}`);
}
console.log(`\nĐúng ${passed}/${total}${total ? ` (${Math.round(passed / total * 100)}%)` : ""}. Câu ✗: thêm vào tài liệu đúng cách khách hay gọi, hoặc thêm câu "hỏi nhanh".`);

await db.close();
