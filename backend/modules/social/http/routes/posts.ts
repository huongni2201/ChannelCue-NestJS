import { route, readJson } from "../router.js";
import { shotPath } from "../../../../infrastructure/media.js";
import { getDb } from "../../../../infrastructure/store.js";
import { getAccount } from "../../accounts/accounts.js";
import { listPosts, createPost, updatePost, deletePost, approvePost, imagesInProgress, markPosted } from "../../social/posts.js";
import { createContentPost } from "../../social/content-posts.js";
import { createPhoneLink, revokePhoneLinks } from "../../social/phone-links.js";
import { canAddImages, queuePostImages } from "../../social/post-images.js";
import { cancelByRef } from "../../queue/task-queue.js";
import { adaptPost, PLATFORM_RULES, type AdaptPlatform } from "../../social/post-adapt.js";
import { listEvergreenSlots, createEvergreenSlot, deleteEvergreenSlot } from "../../social/evergreen.js";
import { publishNow, queueItems, queueState, tick as publishTick } from "../../social/publisher.js";
import { createPost as browserPost } from "../../social/browser.js";

// Routes /api: posts. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
route("GET", /^\/api\/posts$/, async (req) => {
  const q = new URL(req.url, "http://x").searchParams;
  return listPosts({ from: q.get("from"), to: q.get("to") });
});

route("GET", /^\/api\/posts\/([\w-]+)$/, async (_req,[id]) => {
  const post = (getDb().posts || []).find((p: {id:string}) => p.id === id);
  return post ? { ...post, makingImages: imagesInProgress.has(id), canAddImages: canAddImages(post) } : { status:404, body:{error:"Không tìm thấy bài đăng"} };
});

route("POST", /^\/api\/posts$/, async (req) => {
  const post = createPost(await readJson(req));
  setTimeout(publishTick, 500);
  return post;
});

route("POST", /^\/api\/posts\/([\w-]+)\/publish$/, async (req, [postId]) => {
  const { onlyFailed = false } = await readJson(req).catch(() => ({}));
  return publishNow(postId, { onlyFailed });
});

route("GET", /^\/api\/queue$/, async () => ({ ...await queueState(), items: await queueItems() }));

// Dry run: open the composer and type, but don't click Post. Returns a screenshot path.
route("POST", /^\/api\/test-post$/, async (req) => {
  const { accountId, type, targetId, text } = await readJson(req);
  const account = getAccount(accountId);
  if (!account) return { status: 404, body: { error: "không tìm thấy account" } };
  const r = await browserPost(account, { type, targetId }, { text: text || "thử", dryRun: true });
  return { ...r, shot: shotPath(r.shot) };
});

route("POST", /^\/api\/posts\/([\w-]+)\/approve$/, async (req, [postId]) => approvePost(postId, await readJson(req)));

route("POST", /^\/api\/posts\/content$/, async (req) => createContentPost(await readJson(req)));

/** Chủ báo đã tự đăng lên TikTok hoặc Instagram; app không gọi các kênh đó. */
route("POST", /^\/api\/posts\/([\w-]+)\/posted$/, async (req, [postId]) => {
  const { channel, content } = await readJson(req);
  return markPosted(postId, channel, typeof content === "string" ? content : undefined);
});

route("POST", /^\/api\/posts\/([\w-]+)\/phone-link$/, async (req, [postId]) => {
  const { content } = await readJson(req);
  return createPhoneLink(postId, typeof content === "string" ? content : undefined);
});
route("DELETE", /^\/api\/posts\/([\w-]+)\/phone-link$/, async (_r, [postId]) => { revokePhoneLinks(postId); return { ok: true }; });

// Trả lời ngay; giao diện hỏi lại `makingImages` cho tới khi ảnh xong.
route("POST", /^\/api\/posts\/([\w-]+)\/images$/, async (req, [postId]) => {
  const { count, content } = await readJson(req);
  void queuePostImages(postId, count, undefined, content);
  return { ok: true };
});

route("POST", /^\/api\/posts\/adapt$/, async (req) => {
  const body = await readJson(req);
  const idea = typeof body.idea === "string" ? body.idea : "";
  const rawPlatforms = Array.isArray(body.platforms) ? body.platforms : [];
  const platforms = rawPlatforms.filter((p: unknown): p is AdaptPlatform => typeof p === "string" && p in PLATFORM_RULES);
  return adaptPost(idea, platforms);
});

route("PATCH", /^\/api\/posts\/([\w-]+)$/, async (req, [postId]) => {
  const post = updatePost(postId, await readJson(req));
  setTimeout(publishTick, 500);
  return post;
});

route("DELETE", /^\/api\/posts\/([\w-]+)$/, async (_req, [postId]) => {
  const result = deletePost(postId);
  await cancelByRef(postId);
  return result;
});

route("GET", /^\/api\/evergreen\/slots$/, async () => listEvergreenSlots());
route("POST", /^\/api\/evergreen\/slots$/, async (req) => createEvergreenSlot(await readJson(req)));
route("DELETE", /^\/api\/evergreen\/slots\/([\w-]+)$/, async (_req, [slotId]) => deleteEvergreenSlot(slotId));
