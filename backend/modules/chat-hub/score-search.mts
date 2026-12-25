// Chấm điểm tìm tài liệu — chạy lại mỗi khi sửa tài liệu hoặc nâng cấp bot:
//   node --env-file-if-exists=.env dist/backend/modules/chat-hub/score-search.mjs
// Đọc data/sample-questions.txt, mỗi dòng: câu khách hay hỏi | chữ phải có trong đoạn tìm được
//   ví dụ:  ship ra Hà Nội mất mấy ngày | 2-3 ngày
// Chưa có tệp thì tự tạo từ các câu nhân viên đã trả lời tay (bảng học). Không tốn credit:
// chỉ chấm bước tìm trên máy, không gọi AI.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { closeDb, initDb } from "../../infrastructure/db.js";
import { BACKEND_DIR } from "../../infrastructure/store.js";
import { KnowledgeBase, openKnowledgeBase } from "./domain/knowledge-base.mjs";
import { stripDiacritics } from "./lib/text.mjs";

const normalize = (s: string) => stripDiacritics(String(s).toLowerCase()).replace(/\s+/g, " ");

export async function scoreCases(search: (question: string) => Promise<{ text: string }[]>, lines: string[]) {
  const misses: { question: string; kind: "empty" | "wrong" }[] = [];
  let total = 0;
  for (const line of lines) {
    if (!line.trim() || line.startsWith("#")) continue;
    const [question, expected = ""] = line.split("|").map((x) => x.trim());
    const passages = await search(question);
    total++;
    if (!passages.length) misses.push({ question, kind: "empty" });
    else if (expected && !passages.some((d) => normalize(d.text).includes(normalize(expected)))) misses.push({ question, kind: "wrong" });
  }
  return { passed: total - misses.length, total, misses };
}

async function main() {
  const APP_DIR = path.join(BACKEND_DIR, "modules", "chat-hub");
  const DATA = process.env.CHAT_HUB_DATA || path.join(APP_DIR, "data");
  const FILE = path.join(DATA, "sample-questions.txt");
  await initDb();
  try {
    const db = await openKnowledgeBase(DATA);
    const knowledgeBase = new KnowledgeBase(db);
    if (!fs.existsSync(FILE)) {
      const learned = await db.all("SELECT question, answer FROM learned_answers WHERE answer != '' ORDER BY created_at DESC LIMIT 30");
      fs.writeFileSync(FILE, "# câu khách hỏi | chữ phải có trong tài liệu tìm được\n"
        + learned.map((h) => `${h.question.replace(/\|/g, " ")} | ${h.answer.replace(/\|/g, " ").slice(0, 30)}`).join("\n") + "\n");
      console.log(`Đã tạo ${FILE} (${learned.length} câu). Sửa cột phải cho đúng rồi chạy lại.`);
      if (!learned.length) return;
    }
    const { passed, total, misses } = await scoreCases((q) => knowledgeBase.search(q), fs.readFileSync(FILE, "utf8").split("\n"));
    for (const m of misses) console.log(`✗ ${m.question}  → ${m.kind === "empty" ? "không tìm ra đoạn nào" : "tìm ra đoạn khác"}`);
    console.log(`\nĐúng ${passed}/${total}${total ? ` (${Math.round(passed / total * 100)}%)` : ""}. Câu ✗: thêm vào tài liệu đúng cách khách hay gọi, hoặc thêm câu "hỏi nhanh".`);
  } finally {
    await closeDb();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
