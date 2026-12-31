// Nối ý tưởng → phiên hội đồng → bài chờ duyệt. Chỉ tạo bài `review`: không duyệt, không lên lịch, không đăng.
import {
  contentFields, createPost, listPosts, findIdea, nextFreeSlot, pagePlan, pageTarget as findPage, queuePostImages, targetKey, updateIdea, updatePost, type Post,
} from "../social/public-api.js";
import * as store from "./store.js";
import { fieldIdOf, runInField } from "../../infrastructure/fields.js";
import type { ReviewDeps } from "./engine.js";
import type { PlanFields, ReviewSession } from "../../../shared/content-review.js";
import { contentOf, type PostContent } from "../../../shared/post-content.js";

const OPENING = "opening";

/** Lượt chốt chạy nền hoặc bấm lúc đang chọn lĩnh vực khác: lịch Page và bài mới phải theo lĩnh vực của ý. */
const inIdeaField = <T>(ideaId: string, work: () => T): T => runInField(fieldIdOf(findIdea(ideaId) ?? {}), work);
/** Bộ ảnh AI cho bài nhiều ảnh. */
const ALBUM_IMAGES = 4;

/** Page nhận bài; bài chỉ đăng tay thì không cần Page. */
function pageTarget({ channels }: PostContent) {
  if (!channels.includes("facebook")) return null;
  try { return findPage(); } catch (error) { throw new store.ReviewError((error as Error).message); }
}

/** Mở phiên và giữ ý tưởng để lịch tự động không viết trùng. */
export async function openIdeaSession(input: { ideaId: string; plan: PlanFields; mode?: ReviewSession["mode"]; limit?: number }): Promise<ReviewSession> {
  const idea = findIdea(input.ideaId);
  if (!idea) throw new store.ReviewError("Không tìm thấy ý tưởng", 404);
  if (idea.status !== "picked") throw new store.ReviewError("Chỉ đưa ý đã chọn vào hội đồng");
  const content = contentOf(idea);
  const target = inIdeaField(idea.id, () => pageTarget(content));
  // Giữ ngay, trước khi ghi phiên: lịch có thể đang viết bài từ chính ý này.
  updateIdea(idea.id, { reviewSessionId: idea.reviewSessionId || OPENING });
  try {
    const session = await store.createSession({
      source: { kind: "idea", ref: idea.id },
      snapshot: { title: idea.title, angle: idea.angle, sources: idea.sources.map((s) => s.text).filter(Boolean), ...content, ...(target ? { target: targetKey(target) } : {}) },
      plan: input.plan, mode: input.mode, limit: input.limit,
    });
    updateIdea(idea.id, { reviewSessionId: session.id });
    return session;
  } catch (error) {
    // Mở hai lần cùng lúc hoặc mất liên kết: nối lại đúng phiên đang giữ ý, không có phiên thì thả ý.
    updateIdea(idea.id, { reviewSessionId: await store.sessionIdFor(idea.id) });
    throw error;
  }
}

const postOf = (session: ReviewSession) => (listPosts() as Post[]).find((p) => p.reviewSessionId === session.id);

/**
 * Điều kiện chốt nội dung: đúng Page lúc mở phiên; bài của phiên (nếu có) đang chờ duyệt hoặc bị từ chối,
 * và chưa bị sửa tay ở màn duyệt (hoặc bản sửa tay đúng bằng bản sắp chốt).
 */
function check(session: ReviewSession, content: string) {
  // Ký hiệu che số (dán tay hoặc AI tự thêm) không được lọt vào bài.
  if (/\[SĐT( \d+)?\]/.test(content)) throw new store.ReviewError("Bài còn ký hiệu [SĐT] thay cho số điện thoại. Điền số thật rồi chốt.");
  const post = postOf(session);
  if (post && post.status !== "review" && !(post.status === "draft" && post.rejected)) {
    throw new store.ReviewError("Bài của phiên này đã duyệt hoặc đã đăng. Sửa ở màn Bài viết.");
  }
  if (post?.manual?.some((m) => m.doneAt)) throw new store.ReviewError("Bài của phiên này đã đăng tay ở một kênh, không ghi đè được.");
  if (post && post.content !== post.reviewContent && post.content !== content) {
    throw new store.ReviewError("Bài ở Chờ duyệt đã được sửa tay sau lần chốt trước nên không ghi đè. Giữ bản đó thì sửa tiếp ở màn Bài viết; muốn thay thì xóa bài đó rồi chốt.");
  }
  const target = pageTarget(contentOf(session.snapshot));
  if (!post && target && session.snapshot.target && targetKey(target) !== session.snapshot.target) {
    throw new store.ReviewError("Page trong Lịch đăng Page đã đổi so với lúc mở phiên. Chọn lại đúng Page rồi chốt.");
  }
  return target;
}

export async function createReviewedPost(session: ReviewSession, content: string, queueImages: typeof queuePostImages = queuePostImages): Promise<Post> {
  return inIdeaField(session.source.ref, () => reviewedPost(session, content, queueImages));
}

async function reviewedPost(session: ReviewSession, content: string, queueImages: typeof queuePostImages): Promise<Post> {
  const target = check(session, content);
  const scheduledAt = target && await nextFreeSlot({ targets: [target] });
  // Trong lúc xếp giờ, bài của phiên có thể vừa được tạo, duyệt hay sửa.
  check(session, content);
  const existing = postOf(session);
  if (existing) {
    const rejected = existing.status !== "review";
    const post: Post = !rejected && existing.content === content
      ? existing
      : updatePost(existing.id, { content, ...(rejected ? { status: "review", scheduledAt } : {}) });
    return Object.assign(post, { rejected: false, reviewContent: post.content });
  }
  const kind = contentOf(session.snapshot);
  const { images } = pagePlan();
  // Chủ chọn không dùng ảnh AI trong Lịch 7 ngày: bài Facebook thường vẫn duyệt được khi chỉ có chữ.
  const textOnly = kind.contentType === "photo" && !images;
  const post = createPost({ ...contentFields(kind), ...(textOnly ? { contentType: undefined } : {}), content, status: "review", scheduledAt, source: "idea" });
  Object.assign(post, { ideaId: session.source.ref, reviewSessionId: session.id, reviewContent: post.content });
  if (findIdea(session.source.ref)) updateIdea(session.source.ref, { status: "used", postId: post.id });
  if (kind.contentType === "album") void queueImages(post.id, ALBUM_IMAGES);
  else if (kind.contentType === "photo" && images) void queueImages(post.id, images);
  return post;
}

export const postHandoff = (queueImages: typeof queuePostImages = queuePostImages): NonNullable<ReviewDeps["handoff"]> => ({
  check: (session, content) => { inIdeaField(session.source.ref, () => check(session, content)); },
  create: (session, content) => createReviewedPost(session, content, queueImages),
  release: (session) => {
    if (findIdea(session.source.ref)?.reviewSessionId === session.id) {
      updateIdea(session.source.ref, { reviewSessionId: "" });
    }
  },
});
