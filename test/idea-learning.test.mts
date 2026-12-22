import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { initializeStore, getDb, flushDb } from "../dist/backend/infrastructure/store.js";
import { categoryResults, learningNote } from "../dist/backend/modules/social/social/idea-learning.js";

test("cộng kết quả theo loại; dưới 5 bài không kết luận", withTestDb(async () => {
  await initializeStore();
  const db = getDb();
  const at = new Date().toISOString();
  const url = (n: number) => `https://www.facebook.com/p/posts/${n}`;
  db.ideas = [{ id: "i1", category: "huu-ich" }, { id: "i2", category: "ban-hang" }];
  db.posts = [
    { id: "a", ideaId: "i1", publishedAt: at, results: { x: { status: "ok", url: url(1) }, y: { status: "ok", url: url(2) } } },
    { id: "b", ideaId: "i2", publishedAt: at, results: { x: { status: "ok", url: url(3) } } },
    { id: "c", publishedAt: at, results: { x: { status: "ok", url: url(4) } } },
  ];
  db.inbox = [1, 2, 4].map((n) => ({ kind: "comment", postUrl: url(n), createdAt: at }));
  db.leads = [{ source: "comment-rule", postUrl: url(3), phones: ["0912345678"], at }];
  assert.deepEqual(categoryResults(0), [
    { category: "huu-ich", posts: 1, comments: 2, phones: 0 },
    { category: "ban-hang", posts: 1, comments: 0, phones: 1 },
  ]);
  await flushDb();
}));

test("learningNote cần ít nhất 5 bài", () => {
  const row = { category: "huu-ich" as const, posts: 4, comments: 8, phones: 1 };
  assert.equal(learningNote([row]), "");
  assert.match(learningNote([{ ...row, posts: 5 }]), /5 bài/);
});
