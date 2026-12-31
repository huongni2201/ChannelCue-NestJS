import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { startMainServer } from "./helpers/main-server.mts";
import { initializeStore, getDb, flushDb } from "../dist/backend/infrastructure/store.js";
import { mediaProblem, postFormat, readContent } from "../dist/shared/post-content.js";
import { createContentPost } from "../dist/backend/modules/social/social/content-posts.js";
import { contentRules } from "../dist/backend/modules/social/social/content-rules.js";
import { approvePost, createPost, markPosted, updatePost } from "../dist/backend/modules/social/social/posts.js";
import { canAddImages } from "../dist/backend/modules/social/social/post-images.js";
import { publishNow } from "../dist/backend/modules/social/social/publisher.js";
import { approvePending, listPending, rejectPending } from "../dist/backend/modules/social/social/customer-care.js";
import { addIdeas, updateIdea } from "../dist/backend/modules/social/social/ideas.js";
import { fillCalendar, savePagePlan } from "../dist/backend/modules/social/social/page-plan.js";
import * as store from "../dist/backend/modules/content-review/store.js";
import { buildReviewPrompt } from "../dist/backend/modules/content-review/prompts.js";
import { applyAction, type ReviewDeps } from "../dist/backend/modules/content-review/engine.js";
import { openIdeaSession, postHandoff } from "../dist/backend/modules/content-review/post-handoff.js";

const target = { accountId: "a1", type: "page" as const, targetId: "p1", targetName: "Page" };
const video = { name: "v.mp4", type: "video/mp4", dataUrl: "", url: "/media/v.mp4" };
const image = (n: number) => ({ name: `${n}.png`, type: "image/png", dataUrl: "", url: `/media/${n}.png` });
const fresh = (fn: () => Promise<void>, { page = true } = {}) => withTestDb(async () => {
  await initializeStore();
  const db = getDb();
  db.accounts = [{ id: "a1", platform: "facebook" }];
  db.posts = [];
  db.settings.pagePlan = { enabled: false, target: null, images: 1 };
  if (page) savePagePlan({ target, images: 1 });
  try { await fn(); } finally { await flushDb(); }
});
const seedIdea = () => {
  const [idea] = addIdeas([{ title: "Mẹo pha cà phê", angle: "nhanh", why: "", category: "huu-ich", sources: [{ kind: "question", ref: "q", text: "cách pha" }] }]).added;
  return updateIdea(idea.id, { status: "picked" });
};
const PLAN = { title: "Mẹo", angle: "", audience: "người bận", goal: "lưu", measure: "lượt lưu", message: "nhanh", materials: "clip", keep: "" };

test("đọc loại bài: mặc định, kênh sai và loại sai", () => {
  assert.deepEqual(readContent(undefined), { contentType: "photo", channels: ["facebook"] });
  assert.deepEqual(readContent("video", ["facebook", "tiktok"]).channels, ["tiktok", "facebook"]);
  assert.throws(() => readContent("photo", ["tiktok"]), /không đăng được/);
  assert.throws(() => readContent("video", []), /ít nhất một kênh/);
  assert.throws(() => readContent("toString"), /không hợp lệ/);
});

test("thiếu hoặc sai tệp theo loại bài; bài cũ không xét", () => {
  assert.equal(mediaProblem(undefined, []), "");
  assert.match(mediaProblem("video", []), /cần một video/);
  assert.match(mediaProblem("post-video", [image(1)]), /chỉ nhận video/);
  assert.match(mediaProblem("album", [image(1)]), /ít nhất 2 ảnh/);
  assert.equal(mediaProblem("album", [image(1), image(2)]), "");
  assert.deepEqual([postFormat("video", [video]), postFormat("post-video", [video]), postFormat("album", [])], ["reel", "video", "status"]);
});

test("video chỉ đăng tay: không cần Page, app không đăng, đánh dấu đủ kênh thì xong", fresh(async () => {
  const post = await createContentPost({ content: "Pha nhanh", contentType: "video", channels: ["tiktok", "instagram"], media: [video] });
  assert.deepEqual([post.status, post.targets, post.scheduledAt], ["review", [], null]);
  assert.equal(canAddImages(post), false);
  await assert.rejects(approvePost(post.id), /đăng tay/);
  await assert.rejects(publishNow(post.id), /đăng tay/);
  assert.equal(post.status, "review");
  markPosted(post.id, "tiktok", "Caption đã sửa");
  assert.deepEqual([post.content, post.status], ["Caption đã sửa", "review"]);
  assert.throws(() => markPosted(post.id, "tiktok"), /không còn chờ/);
  markPosted(post.id, "instagram");
  assert.equal(post.status, "published");
  assert.equal(listPending().length, 0);
}, { page: false }));

test("thiếu video thì không duyệt, không đánh dấu; gắn tệp xong thì được", fresh(async () => {
  const post = await createContentPost({ content: "Pha nhanh", contentType: "video", channels: ["facebook", "tiktok"] });
  await assert.rejects(approvePending(`po:${post.id}`), /cần một video/);
  assert.throws(() => markPosted(post.id, "tiktok"), /cần một video/);
  const [item] = listPending();
  assert.match(String(item.mediaProblem), /cần một video/);
  updatePost(post.id, { media: [video], format: "reel" });
  await approvePending(`po:${post.id}`);
  assert.equal(post.status, "scheduled");
  // Facebook đã duyệt, TikTok chưa đăng: thẻ còn lại nhưng không duyệt lại được.
  const [left] = listPending();
  assert.deepEqual([left.approvable, left.editable], [false, false]);
  post.status = "draft"; // hủy đăng Facebook ở hàng đợi không làm mất phần đăng tay
  assert.equal(listPending().length, 1);
  post.status = "scheduled";
  markPosted(post.id, "tiktok");
  assert.deepEqual([post.status, listPending().length], ["scheduled", 0]);
}));

test("thẻ duyệt cho biết phần Facebook đang ở đâu: chờ duyệt, đã hẹn, tạm hoãn, lỗi; bài chỉ đăng tay thì không có", fresh(async () => {
  const post = await createContentPost({ content: "Pha nhanh", contentType: "video", channels: ["facebook", "tiktok"], media: [video] });
  const card = () => listPending().find((x) => x.id === `po:${post.id}`)! as any;
  assert.deepEqual(card().facebook, { status: "review", scheduledAt: post.scheduledAt, note: "", urls: [] });
  await approvePending(`po:${post.id}`);
  assert.equal(card().facebook.status, "scheduled");
  assert.equal(card().title, "Bài chờ bạn đăng");
  assert.equal(card().note, "");
  const later = new Date(Date.now() + 5 * 3_600_000).toISOString();
  updatePost(post.id, { status: "scheduled", scheduledAt: later });
  assert.equal(card().facebook.scheduledAt, later);
  Object.assign(post, { retryAfter: later, note: "Tạm hoãn" });
  assert.deepEqual([card().facebook.retryAfter, card().facebook.note], [later, "Tạm hoãn"]);
  Object.assign(post, { status: "failed", note: "", retryAfter: undefined, results: { "a1:page:p1": { status: "failed", at: later, error: "Hết phiên" } } });
  assert.deepEqual([card().facebook.status, card().facebook.note], ["failed", "Hết phiên"]);
  Object.assign(post, { status: "published", results: { "a1:page:p1": { status: "ok", at: later, url: "https://www.facebook.com/1" } } });
  assert.deepEqual(card().facebook.urls, ["https://www.facebook.com/1"]);
  const manual = await createContentPost({ content: "B", contentType: "video", channels: ["tiktok"], media: [video] });
  assert.equal((listPending().find((x) => x.id === `po:${manual.id}`) as any).facebook, undefined);
}));

test("hẹn lại giờ hoặc đăng ngay thì bỏ lý do hủy, hoãn của lượt trước; sửa nội dung thì giữ", fresh(async () => {
  const post = await createContentPost({ content: "Pha nhanh", contentType: "video", channels: ["facebook", "tiktok"], media: [video] });
  await approvePending(`po:${post.id}`);
  const later = new Date(Date.now() + 5 * 3_600_000).toISOString();
  const old = { note: "Tạm hoãn", retryAfter: new Date(Date.now() + 600_000).toISOString() };
  Object.assign(post, old);
  updatePost(post.id, { content: "Pha rất nhanh" });
  assert.deepEqual([post.note, post.retryAfter], [old.note, old.retryAfter]);
  updatePost(post.id, { status: "scheduled", scheduledAt: later });
  assert.deepEqual([post.note, post.retryAfter], [undefined, undefined]);
  Object.assign(post, { status: "draft", note: "Đã huỷ đăng, bài về nháp." });
  await publishNow(post.id);
  assert.equal(post.note, undefined);
}));

test("bỏ qua: chưa đăng đâu thì từ chối cả bài, đã đăng một kênh thì giữ kênh đó", fresh(async () => {
  const untouched = await createContentPost({ content: "A", contentType: "video", channels: ["tiktok"], media: [video] });
  await rejectPending(`po:${untouched.id}`);
  assert.deepEqual([untouched.status, untouched.rejected, listPending().length], ["draft", true, 0]);
  const half = await createContentPost({ content: "B", contentType: "video", channels: ["tiktok", "instagram"], media: [video] });
  markPosted(half.id, "tiktok");
  await rejectPending(`po:${half.id}`);
  assert.deepEqual([half.status, half.manual!.map((m) => m.channel)], ["published", ["tiktok"]]);
}));

test("bài cũ không có loại vẫn duyệt được khi chỉ có chữ; kênh đăng tay lạ bị từ chối", fresh(async () => {
  const post = createPost({ content: "chữ", targets: [target], status: "review" });
  await approvePost(post.id);
  assert.equal(post.status, "scheduled");
  assert.throws(() => createPost({ content: "x", manual: [{ channel: "facebook" }], status: "review" }), /đăng tay không hợp lệ/);
  assert.throws(() => createPost({ content: "x", status: "review" }), /chưa chọn kênh/);
}));

test("lịch 7 ngày bỏ qua ý video; ý đang ở hội đồng không đổi loại được", fresh(async () => {
  savePagePlan({ enabled: true });
  const idea = seedIdea();
  updateIdea(idea.id, { contentType: "video", channels: ["tiktok"] });
  const out = await fillCalendar(new Date(), { ask: async () => { throw new Error("không được gọi AI"); } });
  assert.equal(out.created, 0);
  updateIdea(idea.id, { reviewSessionId: "s1" });
  assert.throws(() => updateIdea(idea.id, { contentType: "photo" }), /không đổi loại/);
}));

test("hội đồng viết caption cho video TikTok rồi tạo bài đăng tay, không vẽ ảnh, không cần Page", fresh(async () => {
  const idea = seedIdea();
  updateIdea(idea.id, { contentType: "video", channels: ["tiktok"] });
  const images: string[] = [];
  const deps: ReviewDeps = { ask: async () => { throw new Error("không gọi AI"); }, handoff: postHandoff(async (id) => { images.push(id); }) };
  const s = await openIdeaSession({ ideaId: idea.id, plan: PLAN });
  const act = async (action: Parameters<typeof applyAction>[2]) => applyAction(s.id, (await store.readSession(s.id))!.session.revision, action, deps);
  await act({ type: "lock" });
  const { prompt } = buildReviewPrompt((await store.readSession(s.id))!, "maker", { kind: "write" });
  assert.match(prompt, /caption hoàn chỉnh cho một video ngắn/);
  assert.doesNotMatch(prompt, /120–250 chữ/);
  await act({ type: "edit", content: "Pha trong 1 phút #caphe" });
  await act({ type: "lock" });
  const [post] = getDb().posts;
  assert.deepEqual([post.contentType, post.targets, post.manual, post.status, post.ideaId], ["video", [], [{ channel: "tiktok" }], "review", idea.id]);
  assert.deepEqual(images, []);
}, { page: false }));

test("luật viết: Bài + ảnh giữ nguyên, bộ ảnh nhiều kênh có hashtag", fresh(async () => {
  assert.match(contentRules(readContent("photo")), /120–250 chữ/);
  assert.match(contentRules(readContent("album")), /hashtag/);
  assert.doesNotMatch(contentRules(readContent("album", ["facebook"])), /hashtag/);
}));

test("gửi tệp thô: lưu đúng byte, từ chối loại lạ và tệp trống", withTestDb(async () => {
  await initializeStore();
  const server = await startMainServer();
  const send = (type: string, body: Buffer) => fetch(`${server.base}/api/media/file`, { method: "POST", headers: { "content-type": type }, body: new Uint8Array(body) });
  try {
    const bytes = Buffer.alloc(200_000, 7);
    const res = await send("video/mp4", bytes);
    const saved = await res.json() as { url: string; type: string };
    assert.deepEqual([res.status, saved.type], [200, "video/mp4"]);
    assert.match(saved.url, /^\/media\/post-up_[0-9a-f]+\.mp4$/);
    assert.ok(Buffer.from(await (await fetch(server.base + saved.url)).arrayBuffer()).equals(bytes));
    assert.equal((await send("text/html", bytes)).status, 400);
    assert.equal((await send("video/mp4", Buffer.alloc(0))).status, 400);
  } finally { await server.close(); await flushDb(); }
}));
