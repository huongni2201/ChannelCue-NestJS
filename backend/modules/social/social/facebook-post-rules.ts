// Một bộ luật viết bài Facebook cho mọi nơi nhờ AI viết: viết content, lập lịch Page, làm lại bài đối thủ, hội đồng AI.
import { NO_INVENT_RULE } from "../../../infrastructure/business-profile-text.js";
import { inCurrentField } from "../../../infrastructure/fields.js";
import { getDb } from "../../../infrastructure/store.js";
import { dataBlock } from "../ai/webchat/prompt.js";

const MAX_EXAMPLES = 3;
const MAX_EXAMPLE_CHARS = 1200;

export const FACEBOOK_POST_RULES = [
  "Luật viết bài:",
  "- Dài 120–250 chữ, trừ khi yêu cầu nói khác.",
  "- Câu đầu vào thẳng một tình huống, câu hỏi hoặc chi tiết cụ thể của chủ đề. Không mở bằng lời chào chung chung.",
  "- Một bài một ý chính. Đoạn 1–3 câu, xuống dòng dễ đọc.",
  "- Nói bằng chi tiết cụ thể có trong thông tin được đưa, không dùng lời khen sáo rỗng.",
  "- Kết bằng đúng một lời mời dễ làm: trả lời câu hỏi, bình luận hoặc nhắn tin.",
  `- ${NO_INVENT_RULE}`,
].join("\n");

/** Bài chủ đánh dấu "đăng lại" là bài chủ ưng ý: dùng làm mẫu giọng văn. Chưa có thì trả chuỗi rỗng. */
export function favoritePosts(): string {
  const posts = ((getDb().posts || []) as { evergreen?: boolean; status?: string; kind?: string; recycledFrom?: string; content?: string; fieldId?: string }[])
    .filter((p) => inCurrentField(p) && p.evergreen && p.status === "published" && p.kind !== "comment" && !p.recycledFrom && p.content?.trim())
    .slice(0, MAX_EXAMPLES)
    .map((p, i) => `Bài ${i + 1}:\n${p.content!.trim().slice(0, MAX_EXAMPLE_CHARS)}`);
  if (!posts.length) return "";
  return `${dataBlock("Bài chủ kênh ưng ý", posts.join("\n---\n"))}\nChỉ học giọng văn và nhịp câu từ các bài này. Không chép câu, không lấy lại giá hay ưu đãi trong đó.`;
}

export const facebookPostRules = () => [FACEBOOK_POST_RULES, favoritePosts()].filter(Boolean).join("\n\n");
