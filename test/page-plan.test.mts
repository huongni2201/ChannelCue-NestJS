import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { initializeStore, getDb, flushDb } from "../dist/backend/infrastructure/store.js";
import { addIdeas, updateIdea, listIdeas } from "../dist/backend/modules/social/social/ideas.js";
import { fillCalendar, pickNextIdea, savePagePlan, pagePlan, coveredUntil } from "../dist/backend/modules/social/social/page-plan.js";
import { approvePending } from "../dist/backend/modules/social/social/customer-care.js";

const now = new Date("2026-12-01T08:00:00");
const ask = async () => ({ text: "Nội dung bài viết thử", provider: "chatgpt" as const });
const target = { accountId: "a1", type: "page" as const, targetId: "p1", targetName: "Page" };

async function seed(ideas = 8) {
  await initializeStore();
  const db = getDb();
  db.accounts = [{ id: "a1", platform: "facebook" }];
  db.posts = [];
  for (let i = 0; i < ideas; i++) {
    const [made] = addIdeas([{ title: `ý${i}`, angle: "", why: "", category: "huu-ich", sources: [{ kind: "question", ref: "q", text: "t" }] }]).added;
    updateIdea(made.id, { status: "picked" });
  }
  savePagePlan({ enabled: true, target, images: 0 });
}

test("tạo đủ bài review cho 7 ngày, mỗi ngày một bài, chạy lại không thêm", withTestDb(async () => {
  await seed();
  assert.deepEqual(await fillCalendar(now, { ask }), { created: 7, missingIdeas: 0 });
  const posts = getDb().posts;
  assert.equal(new Set(posts.map((p: any) => new Date(p.scheduledAt).getDate())).size, 7);
  assert.ok(posts.every((p: any) => p.status === "review" && p.source === "idea" && p.ideaId));
  assert.equal(listIdeas("used").length, 7);
  assert.equal(new Date(coveredUntil(now)!).getDate(), 8);
  assert.equal((await fillCalendar(now, { ask })).created, 0);
  await flushDb();
}));

test("ngày đã có bài thủ công thì bỏ qua; không đủ ý thì báo số thiếu", withTestDb(async () => {
  await seed(1);
  getDb().posts.push({ id: "m", status: "scheduled", targets: [target], scheduledAt: new Date("2026-12-02T10:00:00").toISOString() });
  assert.deepEqual(await fillCalendar(now, { ask }), { created: 1, missingIdeas: 5 });
  await flushDb();
}));

test("AI lỗi giữa chừng: ý chưa viết vẫn là picked", withTestDb(async () => {
  await seed(3);
  let n = 0;
  await assert.rejects(fillCalendar(now, { ask: async () => { if (n++) throw new Error("hỏng"); return ask(); } }));
  assert.equal(listIdeas("used").length, 1);
  assert.equal(listIdeas("picked").length, 2);
  await flushDb();
}));

test("đích đã bị xóa thì tắt kế hoạch và ghi lỗi", withTestDb(async () => {
  await seed();
  getDb().accounts = [];
  assert.equal((await fillCalendar(now, { ask })).created, 0);
  assert.equal(pagePlan().enabled, false);
  assert.match(pagePlan().lastError!, /không còn/);
  await flushDb();
}));

test("pickNextIdea chọn loại đang thiếu nhất, chỉ lấy ý picked", () => {
  const i = (id: string, category: any, status: any = "picked") => ({ id, category, status, createdAt: id });
  const ideas: any[] = [i("1", "huu-ich"), i("2", "cau-chuyen"), i("3", "ban-hang", "new")];
  assert.equal(pickNextIdea(ideas, ["huu-ich", "huu-ich"])!.id, "2");
  assert.equal(pickNextIdea(ideas, [])!.id, "1");
  assert.equal(pickNextIdea([], []), null);
});

test("duyệt muộn hai bài thì hai giờ đăng cách nhau ít nhất 3 giờ", withTestDb(async () => {
  await seed();
  const past = new Date(Date.now() - 86_400_000).toISOString();
  for (const id of ["x", "y"]) getDb().posts.push({ id, kind: "post", content: "c", status: "review", source: "idea", targets: [target], scheduledAt: past });
  await approvePending("po:x");
  await approvePending("po:y");
  const [a, b] = getDb().posts.map((p: any) => Date.parse(p.scheduledAt));
  assert.ok(a > Date.now() && Math.abs(a - b) > 3 * 3_600_000);
  await flushDb();
}));

test("ý đang ở hội đồng thì lịch bỏ qua và dùng ý kế tiếp", withTestDb(async () => {
  await seed(2);
  const [first, second] = listIdeas("picked");
  updateIdea(first.id, { reviewSessionId: "review_1" });
  assert.deepEqual(await fillCalendar(now, { ask }), { created: 1, missingIdeas: 6 });
  assert.deepEqual(getDb().posts.map((p: any) => p.ideaId), [second.id]);
  await flushDb();
}));

test("đưa ý vào hội đồng trong lúc AI đang viết thì không sinh bài từ ý đó", withTestDb(async () => {
  await seed(1);
  const [only] = listIdeas("picked");
  const claimed = async () => { updateIdea(only.id, { reviewSessionId: "review_1" }); return ask(); };
  assert.equal((await fillCalendar(now, { ask: claimed })).created, 0);
  assert.equal(getDb().posts.length, 0);
  assert.equal(listIdeas("picked").length, 1);
  await flushDb();
}));

test("bỏ ý trong lúc AI đang viết: không tạo bài, không tạo ảnh, ý vẫn bị bỏ", withTestDb(async () => {
  await seed(1);
  savePagePlan({ enabled: true, target, images: 1 });
  const queued: string[] = [];
  const result = await fillCalendar(now, {
    ask: async () => { updateIdea(listIdeas("picked")[0].id, { status: "dropped" }); return ask(); },
    queueImages: async (id: string) => { queued.push(id); },
  } as any);
  assert.equal(result.created, 0);
  assert.equal(getDb().posts.length, 0);
  assert.equal(listIdeas("dropped").length, 1);
  assert.deepEqual(queued, []);
  await flushDb();
}));
