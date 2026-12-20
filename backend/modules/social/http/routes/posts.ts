import { route, readJson } from "../router.js";
import path from "node:path";
import { getDb } from "../../../../infrastructure/store.js";
import { getAccount } from "../../accounts/accounts.js";
import { listPosts, createPost, updatePost, deletePost } from "../../social/posts.js";
import { adaptPost, PLATFORM_RULES, type AdaptPlatform } from "../../social/post-adapt.js";
import { listEvergreenSlots, createEvergreenSlot, deleteEvergreenSlot } from "../../social/evergreen.js";
import { queuePost, queueState, tick as publishTick } from "../../social/publisher.js";
import { createPost as browserPost } from "../../social/browser.js";

// Routes /api: posts. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
route("GET", /^\/api\/posts$/, async (req) => {
  const q = new URL(req.url, "http://x").searchParams;
  return listPosts({ from: q.get("from"), to: q.get("to") });
});

route("GET", /^\/api\/posts\/([\w-]+)$/, async (_req,[id]) => {
  const post = (getDb().posts || []).find((p: {id:string}) => p.id === id);
  return post ?? { status:404, body:{error:"Không tìm thấy bài đăng"} };
});

route("POST", /^\/api\/posts$/, async (req) => {
  const post = createPost(await readJson(req));
  setTimeout(publishTick, 500);
  return post;
});

route("POST", /^\/api\/posts\/([\w-]+)\/publish$/, async (req, [postId]) => {
  const { onlyFailed = false } = await readJson(req).catch(() => ({}));
  return queuePost(postId, { onlyFailed });
});

route("GET", /^\/api\/queue$/, async () => queueState());

// Dry run: open the composer and type, but don't click Post. Returns a screenshot path.
route("POST", /^\/api\/test-post$/, async (req) => {
  const { accountId, type, targetId, text } = await readJson(req);
  const account = getAccount(accountId);
  if (!account) return { status: 404, body: { error: "không tìm thấy account" } };
  const r = await browserPost(account, { type, targetId }, { text: text || "thử", dryRun: true });
  return { ...r, shot: r.shot ? String(r.shot).split("/data/")[1] : "" };
});

route("POST", /^\/api\/posts\/([\w-]+)\/approve$/, async (_req, [postId]) => {
  const post = (getDb().posts || []).find((p: { id: string }) => p.id === postId);
  if (!post) throw new Error("không tìm thấy bài viết");
  if (post.status !== "review") throw new Error("bài này không ở trạng thái chờ duyệt");
  const late = !post.scheduledAt || Date.parse(post.scheduledAt) < Date.now();
  return updatePost(postId, { status: "scheduled", scheduledAt: late ? new Date(Date.now() + 60_000).toISOString() : post.scheduledAt });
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

route("DELETE", /^\/api\/posts\/([\w-]+)$/, async (_req, [postId]) => deletePost(postId));

route("GET", /^\/api\/evergreen\/slots$/, async () => listEvergreenSlots());
route("POST", /^\/api\/evergreen\/slots$/, async (req) => createEvergreenSlot(await readJson(req)));
route("DELETE", /^\/api\/evergreen\/slots\/([\w-]+)$/, async (_req, [slotId]) => deleteEvergreenSlot(slotId));
