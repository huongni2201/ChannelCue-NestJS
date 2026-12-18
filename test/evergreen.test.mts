import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { withTestDb } from "./helpers/db.mts";

const dataDir = path.join(os.tmpdir(), `cc-evergreen-test-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import("../dist/backend/infrastructure/store.js");
const {
  CATEGORIES,
  pickEvergreen,
  slotBusy,
  recyclePost,
  evergreenTick,
} = await import("../dist/backend/modules/social/social/evergreen.js");

const now = Date.parse("2026-12-19T11:00:00");
const day = 86400_000;
const p = (id: string, extra: Record<string, any> = {}) => ({
  id,
  status: "published",
  evergreen: true,
  category: "Mẹo hay",
  publishedAt: new Date(now - 60 * day).toISOString(),
  targets: [],
  results: {},
  ...extra,
});

test("CATEGORIES chứa đủ 4 chủ đề mặc định", () => {
  assert.deepEqual(CATEGORIES, ["Mẹo hay", "Review", "Hài hước", "Bán hàng"]);
});

test("pickEvergreen: chỉ bài evergreen đã đăng, đúng chủ đề, cách lần đăng lại cuối ≥ 30 ngày; ưu tiên lần đăng lại cũ nhất", () => {
  const posts = [
    p("a", { lastRecycledAt: new Date(now - 40 * day).toISOString() }),
    p("b", { lastRecycledAt: new Date(now - 90 * day).toISOString() }),
    p("c", { lastRecycledAt: new Date(now - 5 * day).toISOString() }),
    p("d", { evergreen: false }),
    p("e", { category: "Review" }),
  ];
  assert.equal(pickEvergreen(posts, { category: "Mẹo hay", targetKey: "a1:page:p1", now })?.id, "b");
});

test("pickEvergreen: bài mới đăng chưa đủ 30 ngày và kho rỗng → null", () => {
  assert.equal(
    pickEvergreen([p("x", { publishedAt: new Date(now - 3 * day).toISOString() })], { category: null, targetKey: "k", now }),
    null,
  );
  assert.equal(pickEvergreen([], { category: null, targetKey: "k", now }), null);
});

test("slotBusy: có bài scheduled cùng nơi trong ±3 giờ → true", () => {
  const t = { accountId: "a1", type: "page", targetId: "p1" };
  assert.equal(
    slotBusy([{ id: "s", status: "scheduled", scheduledAt: new Date(now + 2 * 3600_000).toISOString(), targets: [t] }], "a1:page:p1", now),
    true,
  );
  assert.equal(
    slotBusy([{ id: "s", status: "scheduled", scheduledAt: new Date(now + 4 * 3600_000).toISOString(), targets: [t] }], "a1:page:p1", now),
    false,
  );
});

test("recyclePost: bản mới scheduled, aiRewrite, results rỗng, recycledFrom, không sửa bài gốc", () => {
  const src = p("a", { content: "x", results: { k: { status: "ok" } } });
  const r = recyclePost(
    src,
    { id: "s1", target: { accountId: "a1", type: "page", targetId: "p1", targetName: "P" }, hours: [11], category: null, active: true },
    new Date(now),
    "n1",
  );
  assert.deepEqual(
    [r.id, r.status, r.aiRewrite, r.recycledFrom, Object.keys(r.results || {}).length, r.targets.length],
    ["n1", "scheduled", true, "a", 0, 1],
  );
  assert.equal(src.results.k.status, "ok");
});

test("evergreenTick: hai khung giờ trùng nhau trong cùng lượt tick chỉ tạo một bản đăng lại và dedupe theo slotKey", withTestDb(async () => {
  await store.initializeStore();
  const db = store.getDb();
  const target = { accountId: "a1", type: "page", targetId: "p1", targetName: "Page 1" };
  db.posts = [
    p("src1", { content: "Bài mẹo hay số 1" }),
    p("src2", { content: "Bài mẹo hay số 2", publishedAt: new Date(now - 50 * day).toISOString() }),
  ];
  db.evergreenSlots = [
    { id: "slot1", target, hours: [11], category: "Mẹo hay", active: true },
    { id: "slot2", target, hours: [11], category: null, active: true },
  ];
  db.evergreenRuns = {};

  const tickAt = new Date("2026-12-19T11:05:00");
  const first = await evergreenTick(tickAt);
  assert.equal(first, 1);

  const recycled = db.posts.filter((x: any) => x.recycledFrom);
  assert.equal(recycled.length, 1);
  assert.equal(recycled[0].aiRewrite, true);
  assert.equal(recycled[0].status, "scheduled");
  assert.equal(recycled[0].recycledFrom, "src1");
  assert.equal(Date.parse(recycled[0].scheduledAt), tickAt.getTime() + 5 * 60_000);
  assert.ok(db.posts.find((x: any) => x.id === "src1")?.lastRecycledAt);

  // Chạy lại cùng giờ dù không có bài xung đột vẫn không tạo thêm vì đã lưu evergreenRuns[slotKey]
  const second = await evergreenTick(new Date("2026-12-19T11:25:00"));
  assert.equal(second, 0);
  assert.equal(db.posts.filter((x: any) => x.recycledFrom).length, 1);
  await store.flushDb();
}));

test("evergreenTick: kho rỗng hoặc bài chưa đủ 30 ngày → không tạo bài", withTestDb(async () => {
  await store.initializeStore();
  const db = store.getDb();
  const target = { accountId: "a1", type: "page", targetId: "p2", targetName: "Page 2" };
  db.posts = [p("fresh", { content: "Mới đăng", publishedAt: new Date(now - 2 * day).toISOString() })];
  db.evergreenSlots = [{ id: "slot3", target, hours: [11], category: null, active: true }];
  db.evergreenRuns = {};

  const created = await evergreenTick(new Date("2026-12-19T11:05:00"));
  assert.equal(created, 0);
  assert.equal(db.posts.length, 1);
  await store.flushDb();
}));
