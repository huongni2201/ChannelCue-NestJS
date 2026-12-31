import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { initializeStore, getDb, flushDb } from "../dist/backend/infrastructure/store.js";
import { addIdeas, listIdeas, updateIdea } from "../dist/backend/modules/social/social/ideas.js";
import { savePagePlan } from "../dist/backend/modules/social/social/page-plan.js";
import { updatePost } from "../dist/backend/modules/social/social/posts.js";
import { rejectPending } from "../dist/backend/modules/social/social/customer-care.js";
import type { PlanFields, ReviewAction } from "../dist/shared/content-review.js";
import * as store from "../dist/backend/modules/content-review/store.js";
import { applyAction, type ReviewDeps } from "../dist/backend/modules/content-review/engine.js";
import { createReviewedPost, openIdeaSession, postHandoff } from "../dist/backend/modules/content-review/post-handoff.js";
import { runInField } from "../dist/backend/infrastructure/fields.js";
import { createField } from "../dist/backend/modules/social/social/page-fields.js";

const target = { accountId: "a1", type: "page" as const, targetId: "p1", targetName: "Page" };
const PLAN: PlanFields = {
  title: "Gu cà phê", angle: "hỏi thói quen", audience: "người pha tại nhà", goal: "bình luận",
  measure: "đếm sau 24 giờ", message: "mỗi người một gu", materials: "ảnh gói", keep: "",
};

async function seed({ page = true } = {}) {
  await initializeStore();
  const db = getDb();
  db.accounts = [{ id: "a1", platform: "facebook" }];
  db.posts = [];
  db.settings.pagePlan = { enabled: false, target: null, images: 1 };
  if (page) savePagePlan({ target, images: 1 });
  const [idea] = addIdeas([{ title: "Gu cà phê", angle: "hỏi thói quen", why: "", category: "tuong-tac", sources: [{ kind: "question", ref: "q", text: "khách hỏi cách pha" }] }]).added;
  updateIdea(idea.id, { status: "picked" });
  const images: string[] = [];
  const deps: ReviewDeps = {
    ask: async () => { throw new Error("test này không gọi AI"); },
    handoff: postHandoff(async (postId) => { images.push(postId); }),
  };
  return { idea, images, deps };
}
const act = async (id: string, deps: ReviewDeps, action: ReviewAction) => applyAction(id, (await store.readSession(id))!.session.revision, action, deps);
/** Phiên đã chốt kế hoạch và có một bản nội dung chờ chốt. */
async function drafted(ideaId: string, deps: ReviewDeps, content = "Bạn uống gu nào?") {
  const s = await openIdeaSession({ ideaId, plan: PLAN });
  await act(s.id, deps, { type: "lock" });
  await act(s.id, deps, { type: "edit", content });
  return s;
}
const posts = () => getDb().posts as any[];
const idea = () => listIdeas()[0];

test("chưa chọn Page thì báo lỗi trước khi mở phiên", withTestDb(async () => {
  const { idea: made } = await seed({ page: false });
  await assert.rejects(openIdeaSession({ ideaId: made.id, plan: PLAN }), /Page/);
  assert.equal(await store.sessionIdFor(made.id), "");
  assert.equal(idea().reviewSessionId, undefined);
  await flushDb();
}));

test("mở phiên giữ ý tưởng; mở lần hai thì lỗi và vẫn giữ", withTestDb(async () => {
  const { idea: made } = await seed();
  const s = await openIdeaSession({ ideaId: made.id, plan: PLAN });
  assert.deepEqual([idea().status, idea().reviewSessionId], ["picked", s.id]);
  assert.deepEqual(s.snapshot.sources, ["khách hỏi cách pha"]);
  await assert.rejects(openIdeaSession({ ideaId: made.id, plan: PLAN }), /đã có phiên/);
  assert.ok(idea().reviewSessionId);
  await flushDb();
}));

test("chốt nội dung mới tạo một bài chờ duyệt, rồi mới gọi tạo ảnh", withTestDb(async () => {
  const { idea: made, deps, images } = await seed();
  const s = await drafted(made.id, deps);
  assert.equal(posts().length, 0);
  assert.equal(images.length, 0);
  await act(s.id, deps, { type: "lock" });
  assert.equal(posts().length, 1);
  const [post] = posts();
  assert.deepEqual([post.status, post.source, post.content, post.ideaId, post.reviewSessionId], ["review", "idea", "Bạn uống gu nào?", made.id, s.id]);
  assert.ok(Date.parse(post.scheduledAt) > Date.now());
  assert.deepEqual([idea().status, idea().postId], ["used", post.id]);
  assert.equal((await store.readSession(s.id))!.session.postId, post.id);
  assert.deepEqual(images, [post.id]);
  await assert.rejects(act(s.id, deps, { type: "lock" }), /đã chốt/);
  assert.equal(posts().length, 1);
  await flushDb();
}));

test("mở lại, sửa rồi chốt lần nữa thì cập nhật đúng bài cũ; bài đã duyệt thì không chốt được", withTestDb(async () => {
  const { idea: made, deps, images } = await seed();
  const s = await drafted(made.id, deps);
  await act(s.id, deps, { type: "lock" });
  await act(s.id, deps, { type: "reopen", step: "content" });
  await act(s.id, deps, { type: "edit", content: "Bản sửa sau" });
  await act(s.id, deps, { type: "lock" });
  assert.deepEqual(posts().map((p) => [p.content, p.status]), [["Bản sửa sau", "review"]]);
  assert.equal(images.length, 1);

  updatePost(posts()[0].id, { status: "scheduled" });
  await act(s.id, deps, { type: "reopen", step: "content" });
  await assert.rejects(act(s.id, deps, { type: "lock" }), /đã duyệt/);
  assert.equal((await store.readSession(s.id))!.session.steps.content.status, "open");
  await flushDb();
}));

test("Page trong lịch đổi sau khi mở phiên thì không chốt, chưa tạo bài", withTestDb(async () => {
  const { idea: made, deps } = await seed();
  const s = await drafted(made.id, deps);
  savePagePlan({ target: { ...target, targetId: "p2" } });
  await assert.rejects(act(s.id, deps, { type: "lock" }), /Page/);
  assert.equal(posts().length, 0);
  assert.equal((await store.readSession(s.id))!.session.steps.content.status, "open");
  await flushDb();
}));

test("chốt ý du lịch khi đang chọn lĩnh vực khác vẫn ra bài du lịch", withTestDb(async () => {
  const { idea: made, deps } = await seed();
  const { id: fashion } = createField("Thời trang");
  const s = await drafted(made.id, deps);
  await runInField(fashion, () => act(s.id, deps, { type: "lock" }));
  assert.equal(posts()[0].fieldId, undefined);
  assert.equal(posts()[0].targets[0].targetId, "p1");
  assert.equal(idea().status, "used");
  await flushDb();
}));

test("hủy phiên thì ý tưởng được thả ra", withTestDb(async () => {
  const { idea: made, deps } = await seed();
  const s = await openIdeaSession({ ideaId: made.id, plan: PLAN });
  await act(s.id, deps, { type: "cancel" });
  assert.equal(idea().reviewSessionId, undefined);
  assert.equal(idea().status, "picked");
  await flushDb();
}));

/** Phiên đã chốt nội dung, bài nằm ở Chờ duyệt, rồi mở lại để sửa. */
async function reopened(ideaId: string, deps: ReviewDeps) {
  const s = await drafted(ideaId, deps);
  await act(s.id, deps, { type: "lock" });
  await act(s.id, deps, { type: "reopen", step: "content" });
  return s;
}
const contentStep = async (id: string) => (await store.readSession(id))!.session.steps.content.status;

test("bài bị từ chối ở Chờ duyệt thì chốt lại đưa đúng bài đó về chờ duyệt", withTestDb(async () => {
  const { idea: made, deps } = await seed();
  const s = await reopened(made.id, deps);
  await rejectPending(`po:${posts()[0].id}`);
  await act(s.id, deps, { type: "edit", content: "Bản sau khi bị từ chối" });
  await act(s.id, deps, { type: "lock" });
  assert.deepEqual(posts().map((p) => [p.content, p.status, !!p.rejected]), [["Bản sau khi bị từ chối", "review", false]]);
  assert.ok(Date.parse(posts()[0].scheduledAt) > Date.now());
  await flushDb();
}));

test("bài đã sửa tay ở Chờ duyệt thì chốt lại không ghi đè", withTestDb(async () => {
  const { idea: made, deps } = await seed();
  const s = await reopened(made.id, deps);
  updatePost(posts()[0].id, { content: "Sửa tay ở Chờ duyệt" });
  await assert.rejects(act(s.id, deps, { type: "lock" }), /sửa tay/);
  assert.equal(posts()[0].content, "Sửa tay ở Chờ duyệt");
  assert.equal(await contentStep(s.id), "open");
  await act(s.id, deps, { type: "edit", content: "Sửa tay ở Chờ duyệt" });
  await act(s.id, deps, { type: "lock" });
  assert.equal(posts().length, 1);
  await flushDb();
}));

test("bài được duyệt trong lúc đang xếp giờ thì không bị thay nội dung", withTestDb(async () => {
  const { idea: made, deps } = await seed();
  const s = await reopened(made.id, deps);
  const pending = createReviewedPost((await store.readSession(s.id))!.session, "Bản mới", async () => {});
  updatePost(posts()[0].id, { status: "scheduled" });
  await assert.rejects(pending, /đã duyệt/);
  assert.equal(posts()[0].content, "Bạn uống gu nào?");
  await flushDb();
}));

test("bài còn ký hiệu [SĐT] thì không chốt", withTestDb(async () => {
  const { idea: made, deps } = await seed();
  const s = await drafted(made.id, deps, "Gọi [SĐT 2] nhé");
  await assert.rejects(act(s.id, deps, { type: "lock" }), /SĐT/);
  assert.equal(posts().length, 0);
  assert.equal(await contentStep(s.id), "open");
  await flushDb();
}));

test("mở hai lần cùng lúc hoặc mất liên kết thì ý tưởng vẫn nối đúng phiên", withTestDb(async () => {
  const { idea: made } = await seed();
  const results = await Promise.allSettled([openIdeaSession({ ideaId: made.id, plan: PLAN }), openIdeaSession({ ideaId: made.id, plan: PLAN })]);
  assert.deepEqual(results.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  const sessionId = await store.sessionIdFor(made.id);
  assert.equal(idea().reviewSessionId, sessionId);
  updateIdea(made.id, { reviewSessionId: "" });
  await assert.rejects(openIdeaSession({ ideaId: made.id, plan: PLAN }), /đã có phiên/);
  assert.equal(idea().reviewSessionId, sessionId);
  await flushDb();
}));
