import { randomBytes } from "node:crypto";
import path from "node:path";
import { getDb, log } from "../../../infrastructure/store.js";
import { MEDIA_DIR } from "../../../infrastructure/media.js";
import { publicOrigin } from "../../chat-hub/public-api.mjs";
import { mediaProblem } from "../../../../shared/post-content.js";
import { assertImagesReady, updatePost, waitsForManual, type Post } from "./posts.js";

/** Mã QR sống đủ lâu để tải video và đăng, không lâu hơn. */
const LIFETIME_MS = 30 * 60_000;

// Chỉ giữ trong bộ nhớ: khởi động lại app là mọi mã cũ hết dùng.
const links = new Map<string, { postId: string; expiresAt: number }>();

const findPost = (postId: string): Post | undefined => (getDb().posts as Post[]).find((p) => p.id === postId);

export function revokePhoneLinks(postId: string): void {
  for (const [token, link] of links) if (link.postId === postId) links.delete(token);
}

/** Tạo mã mở đúng một bài trên điện thoại; mã cũ của bài đó hết dùng. `content`: caption đang sửa trên thẻ. */
export function createPhoneLink(postId: string, content?: string, now = Date.now()) {
  const post = findPost(postId);
  if (!post) throw new Error("không tìm thấy bài viết");
  if (!waitsForManual(post)) throw new Error("bài này không còn kênh nào chờ đăng tay");
  if (post.status === "review") assertImagesReady(post);
  const problem = mediaProblem(post.contentType, post.media);
  if (problem) throw new Error(problem);
  const origin = publicOrigin();
  if (!origin) throw new Error("chưa có địa chỉ HTTPS công khai: chờ Kênh Chat khởi động xong, hoặc đặt BACKEND_URL trong tệp .env");
  if (post.status === "review" && content?.trim() && content.trim() !== post.content) updatePost(postId, { content });
  revokePhoneLinks(postId);
  for (const [token, link] of links) if (link.expiresAt <= now) links.delete(token);
  const token = randomBytes(24).toString("base64url");
  const expiresAt = now + LIFETIME_MS;
  links.set(token, { postId, expiresAt });
  log("info", "Đã tạo mã mở bài trên điện thoại", { ref: postId });
  return { url: `${origin}/phone/${token}`, expiresAt: new Date(expiresAt).toISOString() };
}

/** Bài mà mã đang mở; mã sai, hết hạn, đã hủy, bài đã xóa hay bị bỏ qua thì không có gì. */
export function postOfPhoneLink(token: string, now = Date.now()): Post | undefined {
  const link = links.get(token);
  if (!link || link.expiresAt <= now) return undefined;
  const post = findPost(link.postId);
  return post && !post.rejected && post.manual?.length ? post : undefined;
}

/** Tệp thứ `index` của bài, chỉ trong thư mục media. */
export function phoneFile(post: Post, index: number): { file: string; type: string; name: string } | undefined {
  const item = post.media?.[index];
  if (!item?.url?.startsWith("/media/")) return undefined;
  const base = path.basename(item.url);
  return { file: path.join(MEDIA_DIR, base), type: String(item.type), name: `${item.type?.startsWith("video/") ? "video" : `anh-${index + 1}`}${path.extname(base)}` };
}
