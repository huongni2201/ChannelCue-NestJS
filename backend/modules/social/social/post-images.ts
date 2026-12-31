/** Ảnh AI cho bài chờ duyệt. Chạy nền, lần lượt từng ảnh, vì một ảnh có thể mất vài phút. */
import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { asError } from "../../../infrastructure/errors.js";
import { fieldIdOf, runInField } from "../../../infrastructure/fields.js";
import { dataBlock } from "../ai/webchat/prompt.js";
import { makeWebMedia } from "../ai/webchat/run.js";
import { maskPhones } from "./leads.js";
import { imagesInProgress, updatePost, type Post } from "./posts.js";
import { CONTENT_TYPES } from "../../../../shared/post-content.js";

const SCENES = ["toàn cảnh, không gian rộng", "con người đang trải nghiệm, nhìn từ xa hoặc sau lưng", "cận cảnh một chi tiết hoặc đồ vật", "khoảnh khắc thư giãn, ánh sáng ấm"];
// shortcut: hàng chờ nằm trong bộ nhớ, tắt app thì mất; bài vẫn còn chữ và có nút tạo lại.
let queue: Promise<void> = Promise.resolve();

/** Chỉ bài chữ thuần đang chờ duyệt mới nhận ảnh, để không đè lên thứ chủ đã tự chọn. */
export const canAddImages = (p: Post) =>
  p.status === "review" && p.kind === "post" && p.format === "status" && !p.media?.length
  && (!p.contentType || CONTENT_TYPES[p.contentType].media === "image") && !imagesInProgress.has(p.id);

function imagePrompt(content: string, index: number, count: number) {
  return [
    "Hãy tạo một ảnh vuông 1:1 minh hoạ cho bài đăng Facebook dưới đây. Chỉ tạo ảnh, không cần giải thích.",
    count > 1 && `Đây là ảnh ${index + 1}/${count} của cùng một bộ, mỗi ảnh một cảnh khác nhau. Cảnh của ảnh này: ${SCENES[index]}.`,
    "Vẽ cảnh minh hoạ chung theo tinh thần bài viết. Không giả làm ảnh chụp thật của địa danh, khách sạn, cửa hàng hay khách hàng có tên. Không chữ, không logo, không giá.",
    dataBlock("Bài đăng", maskPhones(content).slice(0, 1500)),
  ].filter(Boolean).join("\n\n");
}

async function makeImages(postId: string, count: number, make: typeof makeWebMedia, draft: string) {
  // Chủ có thể bỏ qua, xoá hoặc tự thêm ảnh trong lúc AI đang vẽ.
  const waiting = () => (getDb().posts as Post[]).find((p) => p.id === postId && p.status === "review" && !p.media?.length);
  const media: { name: string; type: string; dataUrl: string }[] = [];
  let error = "";
  while (media.length < count && !error) {
    const post = waiting();
    if (!post) return;
    if (getDb().settings.automationPaused) { error = "đang dừng khẩn cấp"; break; }
    try {
      const { buf, type } = await make("image", imagePrompt(draft || post.content || "", media.length, count), { task: "post-image" });
      media.push({ name: `anh-ai-${media.length + 1}.${type.split("/")[1]}`, type, dataUrl: `data:${type};base64,${buf.toString("base64")}` });
    } catch (caught) { error = asError(caught).message; }
  }
  const post = waiting();
  if (!post) return;
  if (media.length) updatePost(postId, { media, format: "photo" });
  post.imageError = error && `mới có ${media.length}/${count} ảnh: ${error.slice(0, 200)}`;
  saveDb();
  if (error) log("error", `Ảnh AI cho bài ${postId}: ${post.imageError}`);
}

/** Ném lỗi ngay nếu không nhận được; promise trả về xong khi ảnh xong và không bao giờ lỗi. */
/** `content`: nội dung đang sửa trên màn hình, chỉ dùng để vẽ, không lưu vào bài. */
export function queuePostImages(postId: string, count: unknown, make: typeof makeWebMedia = makeWebMedia, content?: unknown): Promise<void> {
  if (count !== 1 && count !== 4) throw new Error("chỉ tạo được 1 hoặc 4 ảnh");
  if (imagesInProgress.has(postId)) throw new Error("đang tạo ảnh cho bài này");
  const post = ((getDb().posts || []) as Post[]).find((p) => p.id === postId);
  if (!post || !canAddImages(post)) throw new Error("chỉ thêm ảnh AI được cho bài chữ đang chờ duyệt và chưa có ảnh");
  imagesInProgress.add(postId);
  queue = queue
    .then(() => runInField(fieldIdOf(post), () => makeImages(postId, count, make, typeof content === "string" ? content.trim() : "")))
    .catch((caught) => { log("error", `Ảnh AI cho bài ${postId}: ${asError(caught).message}`); })
    .finally(() => { imagesInProgress.delete(postId); });
  return queue;
}
