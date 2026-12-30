// Luật viết theo loại bài và kênh, dùng chung cho hội đồng AI và Viết bài bằng AI.
import { NO_INVENT_RULE } from "../../../infrastructure/business-profile-text.js";
import { contentLabel, type PostContent } from "../../../../shared/post-content.js";
import { facebookPostRules } from "./facebook-post-rules.js";

const HASHTAGS = "3–5 hashtag ngách ở cuối";

/** Việc cần viết, một câu; đặt sau động từ "Viết". */
export function contentTask(content: PostContent): string {
  if (content.contentType === "photo") return "bài đăng Facebook hoàn chỉnh";
  if (content.contentType === "video") return "caption hoàn chỉnh cho một video ngắn";
  return content.contentType === "album" ? "bài đăng hoàn chỉnh đi kèm bộ nhiều ảnh" : "bài đăng Facebook hoàn chỉnh đi kèm một video";
}

export function contentRules(content: PostContent): string {
  if (content.contentType === "photo") return facebookPostRules();
  const where = `Loại bài: ${contentLabel(content)}.`;
  if (content.contentType === "video") return [
    where,
    "Luật viết caption:",
    `- Dưới 150 ký tự, câu đầu gợi tò mò nhưng đúng nội dung, thêm ${HASHTAGS}.`,
    "- Chỉ viết caption, không viết kịch bản, lời thoại hay phân cảnh.",
    "- Không tả cảnh trong video khi kế hoạch hoặc yêu cầu không nói tới.",
    `- ${NO_INVENT_RULE}`,
  ].join("\n");
  if (content.contentType === "post-video") return [
    where, facebookPostRules(),
    "Bài đi kèm một video: dài 60–120 chữ, mời người đọc xem video, không tả cảnh chưa được nói tới.",
  ].join("\n\n");
  return [
    where, facebookPostRules(),
    `Bài đi kèm nhiều ảnh: dài 60–150 chữ, không tả chi tiết trong ảnh khi chưa được nói tới.${content.channels.length > 1 || content.channels[0] !== "facebook" ? ` Dùng chung cho mọi kênh nên thêm ${HASHTAGS}.` : ""}`,
  ].join("\n\n");
}
