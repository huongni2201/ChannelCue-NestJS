// Bài theo loại: kênh nào app tự đăng (Page trong Lịch đăng Page), kênh nào chủ đăng tay.
import { postFormat, readContent, type PostContent } from "../../../../shared/post-content.js";
import { nextFreeSlot, pagePlan, targetExists } from "./page-plan.js";
import { createPost, type Post } from "./posts.js";

export function pageTarget() {
  const target = pagePlan().target;
  if (!target) throw new Error("Chưa chọn Page trong Lịch đăng Page. Chọn Page rồi thử lại.");
  if (!targetExists(target)) throw new Error("Page hoặc tài khoản đăng bài không còn. Chọn lại Page trong Lịch đăng Page.");
  return target;
}

export function contentFields({ contentType, channels }: PostContent, media: NonNullable<Post["media"]> = []) {
  return {
    contentType, media, format: postFormat(contentType, media),
    targets: channels.includes("facebook") ? [pageTarget()] : [],
    manual: channels.filter((c) => c !== "facebook").map((channel) => ({ channel })),
  };
}

/** Bài chờ duyệt từ Viết bài bằng AI. Thiếu tệp vẫn nhận: chủ gắn ở Chờ duyệt. */
export async function createContentPost(input: { content?: unknown; contentType?: unknown; channels?: unknown; media?: unknown }): Promise<Post> {
  const content = String(input.content ?? "").trim();
  if (!content) throw new Error("bài viết đang trống");
  const fields = contentFields(readContent(input.contentType, input.channels), Array.isArray(input.media) ? input.media : []);
  const scheduledAt = fields.targets.length ? await nextFreeSlot(fields) : null;
  return createPost({ ...fields, content, status: "review", scheduledAt });
}
