import "./helpers/env.mts";   // phải đứng đầu: MEDIA_DIR được chốt khi nạp dist
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { initializeStore, getDb, flushDb } from "../dist/backend/infrastructure/store.js";
import { MEDIA_DIR } from "../dist/backend/infrastructure/media.js";
import { queuePostImages } from "../dist/backend/modules/social/social/post-images.js";
import { approvePost, updatePost } from "../dist/backend/modules/social/social/posts.js";
import { publishNow } from "../dist/backend/modules/social/social/publisher.js";
import { listPending, rejectPending } from "../dist/backend/modules/social/social/customer-care.js";
import { addIdeas, updateIdea } from "../dist/backend/modules/social/social/ideas.js";
import { fillCalendar, pagePlan, savePagePlan } from "../dist/backend/modules/social/social/page-plan.js";

const target = { accountId: "a1", type: "page" as const, targetId: "p1", targetName: "Page" };
const soon = new Date(Date.now() + 86_400_000).toISOString();
const fresh = (fn: () => Promise<void>) => withTestDb(async () => {
  await initializeStore();
  const db = getDb();
  db.accounts = [{ id: "a1", platform: "facebook" }];
  db.posts = [{ id: "p", kind: "post", format: "status", content: "Đi biển, gọi 0912345678", media: [], status: "review", source: "idea", targets: [target], scheduledAt: soon }];
  try { await fn(); } finally { await flushDb(); }
});
const post = () => getDb().posts[0];
/** AI giả: mỗi lượt trả một ảnh khác nhau. */
const painter = (failAt = Infinity) => {
  const prompts: string[] = [];
  const make = async (_kind: string, prompt: string) => {
    prompts.push(prompt);
    if (prompts.length >= failAt) throw new Error("hết lượt");
    return { buf: Buffer.from(`${Math.random()}`), type: "image/png", provider: "agy" as const };
  };
  return { prompts, make: make as never };
};

test("tạo 4 ảnh khác nhau, bài thành Chữ + ảnh và vẫn chờ duyệt", fresh(async () => {
  const { prompts, make } = painter();
  await queuePostImages("p", 4, make);
  assert.equal(post().format, "photo");
  assert.equal(post().status, "review");
  assert.equal(new Set(post().media.map((m: any) => m.url)).size, 4);
  for (const m of post().media) assert.ok(fs.existsSync(path.join(MEDIA_DIR, path.basename(m.url))));
  assert.equal(new Set(prompts).size, 4);
  assert.doesNotMatch(prompts[0], /0912345678/);
  const [card] = listPending() as any[];
  assert.equal(card.media.length, 4);
  assert.equal(card.canAddImages, false);
}));

test("ảnh lỗi giữa chừng: giữ ảnh đã xong, dừng gọi AI và báo thiếu", fresh(async () => {
  const { prompts, make } = painter(3);
  await queuePostImages("p", 4, make);
  assert.equal(post().media.length, 2);
  assert.equal(prompts.length, 3);
  assert.match(String(listPending()[0].note), /2\/4 ảnh.*hết lượt/);
}));

test("ảnh đầu đã lỗi: bài chữ còn nguyên và tạo lại được", fresh(async () => {
  await queuePostImages("p", 1, painter(1).make);
  assert.equal(post().format, "status");
  assert.equal((listPending() as any[])[0].canAddImages, true);
  await queuePostImages("p", 1, painter().make);
  assert.equal(post().media.length, 1);
  assert.doesNotMatch(String(listPending()[0].note), /thiếu|hết lượt/i);
}));

test("đang tạo ảnh thì chưa duyệt được, không nhận lượt thứ hai; bỏ qua bài thì bỏ ảnh", fresh(async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const { prompts, make } = painter();
  const job = queuePostImages("p", 4, (async (k: string, p: string) => { await gate; return (make as any)(k, p); }) as never);
  await assert.rejects(approvePost("p"), /đang tạo ảnh/);
  assert.throws(() => queuePostImages("p", 1, make), /đang tạo ảnh/);
  assert.equal((listPending() as any[])[0].makingImages, true);
  await rejectPending("po:p");
  release();
  await job;
  assert.equal(prompts.length, 1);
  assert.equal(post().media.length, 0);
}));

test("đang tạo ảnh thì không đường nào đưa bài vào lịch đăng", fresh(async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const { make } = painter();
  const job = queuePostImages("p", 1, (async (k: string, p: string) => { await gate; return (make as any)(k, p); }) as never);
  assert.throws(() => updatePost("p", { status: "scheduled", scheduledAt: soon }), /đang tạo ảnh/);
  await assert.rejects(publishNow("p"), /đang tạo ảnh/);
  assert.equal(post().status, "review");
  release();
  await job;
  assert.equal(post().media.length, 1);
}));

test("vẽ theo nội dung đang sửa trên màn hình, chưa cần lưu", fresh(async () => {
  const { prompts, make } = painter();
  await queuePostImages("p", 1, make, "Leo núi, gọi 0987654321");
  assert.match(prompts[0], /Leo núi/);
  assert.doesNotMatch(prompts[0], /Đi biển|0987654321/);
  assert.equal(post().content, "Đi biển, gọi 0912345678");
}));

test("dừng khẩn cấp thì không gọi AI; số ảnh lạ và bài đã duyệt bị từ chối", fresh(async () => {
  const { prompts, make } = painter();
  assert.throws(() => queuePostImages("p", 3, make), /1 hoặc 4/);
  getDb().settings.automationPaused = true;
  await queuePostImages("p", 1, make);
  assert.equal(prompts.length, 0);
  getDb().settings.automationPaused = false;
  await approvePost("p");
  assert.throws(() => queuePostImages("p", 1, make), /chờ duyệt/);
}));

test("lịch Page: mặc định 1 ảnh, kế hoạch cũ cũng vậy; chọn 0 thì không tạo", fresh(async () => {
  getDb().posts = [];
  getDb().settings.pagePlan = { enabled: true, target };
  for (let i = 0; i < 2; i++) {
    const [made] = addIdeas([{ title: `ý${i}`, angle: "", why: "", category: "huu-ich", sources: [{ kind: "question", ref: "q", text: "t" }] }]).added;
    updateIdea(made.id, { status: "picked" });
  }
  const ask = async () => ({ text: "bài", provider: "agy" as const });
  const asked: unknown[] = [];
  const queueImages = async (id: string, n: unknown) => { asked.push([id, n]); };
  assert.equal(pagePlan().images, 1);
  await fillCalendar(new Date("2026-12-01T08:00:00"), { ask, queueImages });
  assert.deepEqual(asked, getDb().posts.map((p: any) => [p.id, 1]));
  assert.throws(() => savePagePlan({ images: 9 }), /Số ảnh/i);
  assert.equal(savePagePlan({ images: 0 }).enabled, true);
  asked.length = 0;
  getDb().posts = [];
  const [more] = addIdeas([{ title: "khác hẳn", angle: "", why: "", category: "huu-ich", sources: [{ kind: "question", ref: "q", text: "t" }] }]).added;
  updateIdea(more.id, { status: "picked" });
  assert.equal((await fillCalendar(new Date("2026-12-01T08:00:00"), { ask, queueImages })).created, 1);
  assert.deepEqual(asked, []);
}));
