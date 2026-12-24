import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { initializeStore, getDb, flushDb } from "../dist/backend/infrastructure/store.js";
import { listIdeas, addIdeas, updateIdea } from "../dist/backend/modules/social/social/ideas.js";

const idea = (title: string, extra = {}) => ({
  title, angle: "góc", why: "vì", category: "huu-ich" as const,
  sources: [{ kind: "question" as const, ref: "q1", text: "hỏi" }], ...extra,
});

test("kho ý tưởng: trùng, hết hạn 60 ngày, loại ý lỗi", withTestDb(async () => {
  await initializeStore();
  const now = Date.now();
  assert.equal(addIdeas([idea("Mẹo giặt áo thun")], now).added.length, 1);
  assert.equal(addIdeas([idea("Mẹo giặt áo thun")], now).added.length, 0);
  assert.equal(addIdeas([idea("Mẹo giặt áo thun trắng")], now).duplicates, 1);
  assert.equal(addIdeas([idea("Mẹo giặt áo thun")], now + 61 * 86_400_000).added.length, 1);
  const bad = addIdeas([idea("Chọn size quần", { sources: [] }), idea("Phối đồ đi làm", { category: "x" })], now);
  assert.equal(bad.added.length, 0);

  const [first] = listIdeas();
  assert.equal(updateIdea(first.id, { status: "picked" }).status, "picked");
  assert.equal(listIdeas("picked").length, 1);
  assert.throws(() => updateIdea(first.id, { status: "x" as never }));
  assert.throws(() => updateIdea("khong-co", {}));
  await flushDb();
}));

test("kho ý tưởng: tối đa 300, bỏ dropped cũ trước, không bỏ picked", withTestDb(async () => {
  await initializeStore();
  const [kept] = addIdeas([idea("giữ lại")]).added;
  updateIdea(kept.id, { status: "picked" });
  const [gone] = addIdeas([idea("bỏ đi")]).added;
  updateIdea(gone.id, { status: "dropped" });
  addIdeas(Array.from({ length: 299 }, (_, i) => idea(`ý${i}`)));
  assert.equal(getDb().ideas!.length, 300);
  assert.ok(listIdeas("picked").some((i) => i.id === kept.id));
  assert.ok(!listIdeas().some((i) => i.id === gone.id));
  await flushDb();
}));
