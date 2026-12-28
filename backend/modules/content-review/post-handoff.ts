// Nối ý tưởng → phiên hội đồng → bài chờ duyệt. Chỉ tạo bài `review`: không duyệt, không lên lịch, không đăng.
import {
  createPost, listPosts, listIdeas, nextFreeSlot, pagePlan, queuePostImages, targetExists, targetKey, updateIdea, updatePost, type Post,
} from "../social/public-api.js";
import * as store from "./store.js";
import type { ReviewDeps } from "./engine.js";
import type { PlanFields, ReviewSession } from "../../../shared/content-review.js";

const OPENING = "opening";

function pageTarget() {
  const target = pagePlan().target;
  if (!target) throw new store.ReviewError("Chưa chọn Page trong Lịch đăng Page. Chọn Page rồi thử lại.");
  if (!targetExists(target)) throw new store.ReviewError("Page hoặc tài khoản đăng bài không còn. Chọn lại Page trong Lịch đăng Page.");
  return target;
}

/** Mở phiên và giữ ý tưởng để lịch tự động không viết trùng. */
export async function openIdeaSession(input: { ideaId: string; plan: PlanFields; mode?: ReviewSession["mode"]; limit?: number }): Promise<ReviewSession> {
  const idea = listIdeas().find((i) => i.id === input.ideaId);
  if (!idea) throw new store.ReviewError("Không tìm thấy ý tưởng", 404);
  if (idea.status !== "picked") throw new store.ReviewError("Chỉ đưa ý đã chọn vào hội đồng");
  const target = pageTarget();
  // Giữ ngay, trước khi ghi phiên: lịch có thể đang viết bài từ chính ý này.
  updateIdea(idea.id, { reviewSessionId: idea.reviewSessionId || OPENING });
  try {
    const session = await store.createSession({
      source: { kind: "idea", ref: idea.id },
      snapshot: { title: idea.title, angle: idea.angle, sources: idea.sources.map((s) => s.text).filter(Boolean), target: targetKey(target) },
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
  if (post && post.content !== post.reviewContent && post.content !== content) {
    throw new store.ReviewError("Bài ở Chờ duyệt đã được sửa tay sau lần chốt trước nên không ghi đè. Giữ bản đó thì sửa tiếp ở màn Bài viết; muốn thay thì xóa bài đó rồi chốt.");
  }
  const target = pageTarget();
  if (!post && session.snapshot.target && targetKey(target) !== session.snapshot.target) {
    throw new store.ReviewError("Page trong Lịch đăng Page đã đổi so với lúc mở phiên. Chọn lại đúng Page rồi chốt.");
  }
  return target;
}

export async function createReviewedPost(session: ReviewSession, content: string, queueImages: typeof queuePostImages = queuePostImages): Promise<Post> {
  const target = check(session, content);
  const scheduledAt = await nextFreeSlot({ targets: [target] });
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
  const post = createPost({ content, targets: [target], status: "review", scheduledAt, source: "idea" });
  Object.assign(post, { ideaId: session.source.ref, reviewSessionId: session.id, reviewContent: post.content });
  if (listIdeas().some((i) => i.id === session.source.ref)) updateIdea(session.source.ref, { status: "used", postId: post.id });
  const { images } = pagePlan();
  if (images) void queueImages(post.id, images);
  return post;
}

export const postHandoff = (queueImages: typeof queuePostImages = queuePostImages): NonNullable<ReviewDeps["handoff"]> => ({
  check: (session, content) => { check(session, content); },
  create: (session, content) => createReviewedPost(session, content, queueImages),
  release: (session) => {
    if (listIdeas().some((i) => i.id === session.source.ref && i.reviewSessionId === session.id)) {
      updateIdea(session.source.ref, { reviewSessionId: "" });
    }
  },
});
