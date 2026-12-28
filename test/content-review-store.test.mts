import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { missingPlanFields, type PlanFields } from "../dist/shared/content-review.js";
import * as store from "../dist/backend/modules/content-review/store.js";

export const PLAN: PlanFields = {
  title: "Gu cà phê buổi sáng", angle: "hỏi thói quen", audience: "người pha tại nhà", goal: "bình luận về cách uống",
  measure: "đếm bình luận sau 24 giờ", message: "mỗi người một gu", materials: "ảnh gói Sương", keep: "",
};
const create = (ref = "idea_1", limit = 12) => store.createSession({ source: { kind: "idea", ref }, snapshot: { title: PLAN.title, angle: PLAN.angle }, plan: PLAN, limit });
const turn = { step: "plan" as const, round: 1, kind: "review" as const, author: "claude" as const, role: "critic" as const, versionId: null, prompt: "hỏi", counted: true };

test("ô bắt buộc của kế hoạch", () => {
  assert.deepEqual(missingPlanFields(PLAN), []);
  assert.deepEqual(missingPlanFields({ ...PLAN, goal: " ", materials: "", angle: "", keep: "" }), ["goal", "materials"]);
});

test("một ý chỉ có một phiên; hủy rồi mới mở lại được", withTestDb(async () => {
  const first = await create();
  assert.equal(first.revision, 1);
  assert.equal(first.steps.plan.status, "open");
  const seen = await store.readSession(first.id);
  assert.deepEqual(seen!.versions.map((v) => [v.step, v.n, v.author]), [["plan", 1, "owner"]]);
  assert.equal(first.steps.plan.versionId, seen!.versions[0].id);
  await assert.rejects(create(), /đã có phiên/);
  await store.updateSession(first.id, first.revision, (s) => { s.status = "cancelled"; }, { bump: true });
  assert.notEqual((await create()).id, first.id);
}));

test("ghi bằng revision cũ thì xung đột và không đổi dữ liệu", withTestDb(async () => {
  const s = await create();
  await store.addVersion(s.id, 1, { step: "plan", author: "owner", content: JSON.stringify({ ...PLAN, goal: "khác" }) });
  const before = JSON.stringify(await store.readSession(s.id));
  await assert.rejects(store.addVersion(s.id, 1, { step: "plan", author: "owner", content: "{}" }), (e: Error & { status?: number }) => e.status === 409);
  await assert.rejects(store.lockStep(s.id, 1, "plan"), /đã đổi/);
  await assert.rejects(store.startTurn(s.id, 1, turn), /đã đổi/);
  assert.equal(JSON.stringify(await store.readSession(s.id)), before);
}));

test("chốt lần lượt; mở lại kế hoạch thì nội dung cần chốt lại, phiên bản giữ nguyên", withTestDb(async () => {
  const s = await create();
  await assert.rejects(store.lockStep(s.id, 1, "content"), /chốt kế hoạch/);
  let now = await store.lockStep(s.id, 1, "plan");
  assert.deepEqual([now.step, now.steps.plan.status], ["content", "locked"]);
  await assert.rejects(store.lockStep(s.id, now.revision, "content"), /chưa có bản/);
  await store.addVersion(s.id, now.revision, { step: "content", author: "chatgpt", content: "bản nháp" });
  now = (await store.readSession(s.id))!.session;
  now = await store.lockStep(s.id, now.revision, "content");
  assert.equal(now.status, "done");
  now = await store.reopenStep(s.id, now.revision, "plan");
  assert.deepEqual([now.status, now.step, now.steps.plan.status, now.steps.content.status], ["open", "plan", "open", "stale"]);
  assert.equal((await store.readSession(s.id))!.versions.length, 2);
}));

test("chốt kế hoạch thiếu ô bắt buộc thì không được", withTestDb(async () => {
  const s = await create();
  await store.addVersion(s.id, 1, { step: "plan", author: "owner", content: JSON.stringify({ ...PLAN, audience: "" }) });
  await assert.rejects(store.lockStep(s.id, 2, "plan"), /Người xem/);
}));

test("còn một lượt thì hai yêu cầu cùng lúc chỉ ghi được một; lượt không gửi không tính", withTestDb(async () => {
  const s = await create("idea_1", 1);
  await store.startTurn(s.id, 1, { ...turn, counted: false });
  const results = await Promise.allSettled([store.startTurn(s.id, 1, turn), store.startTurn(s.id, 1, turn)]);
  assert.deepEqual(results.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  assert.equal((await store.readSession(s.id))!.turns.filter((t) => t.counted).length, 1);
}));

test("kết quả về muộn được lưu làm lịch sử; khởi động lại thì lượt đang chạy thành interrupted", withTestDb(async () => {
  const s = await create();
  const late = await store.startTurn(s.id, 1, turn);
  const hung = await store.startTurn(s.id, 1, { ...turn, author: "agy", role: "audience" });
  await store.addVersion(s.id, 1, { step: "plan", author: "owner", content: JSON.stringify(PLAN) });
  const done = await store.finishTurn(late.id, { status: "done", reply: "muộn", findings: [] });
  assert.equal(done.current, false);
  assert.equal(done.turn.status, "stale");
  await store.interruptRunning();
  const turns = (await store.readSession(s.id))!.turns;
  assert.equal(turns.find((t) => t.id === hung.id)!.status, "interrupted");
  assert.equal(turns.find((t) => t.id === late.id)!.reply, "muộn");
}));
