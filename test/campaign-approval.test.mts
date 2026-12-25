import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { initializeStore, getDb, flushDb } from "../dist/backend/infrastructure/store.js";
import { campaignHow, commentSystemPrompt, skipPost, createCampaign, DEFAULT_AI_PROMPT } from "../dist/backend/modules/social/social/campaigns.js";
import { autoTick, setCareMode, enqueueAgentAction } from "../dist/backend/modules/social/social/customer-care.js";

test("comment dạo chờ duyệt theo mặc định; AI trả SKIP thì bỏ bài", withTestDb(async () => {
  await initializeStore();
  setCareMode("automatic");
  assert.equal(campaignHow({}), "queue");
  assert.equal(campaignHow({ autoApprove: true }), "live");
  setCareMode("review");
  assert.equal(campaignHow({ autoApprove: true }), "queue");
  setCareMode("manual");
  assert.equal(campaignHow({ dryRun: true }), "dry");
  assert.equal(campaignHow({}), "queue");

  getDb().accounts = [{ id: "a1", platform: "facebook" }];
  const input = { accountId: "a1", groups: [{ id: "g" }], aiMode: true, dryRun: true };
  assert.equal(createCampaign(input).dailyLimit, 5);
  assert.throws(() => createCampaign({ ...input, autoApprove: true }), /xác nhận/);
  assert.equal(createCampaign({ ...input, autoApprove: true, confirmLive: true }).autoApprove, true);

  const c: any = { id: "c", done: {}, history: [] };
  assert.equal(skipPost(c, "u1", "g", " SKIP. "), true);
  assert.ok(c.done.u1);
  assert.equal(c.history[0].status, "skipped");
  assert.equal(skipPost(c, "u2", "g", "Skipper là gì?"), false);
  assert.doesNotMatch(DEFAULT_AI_PROMPT, /Không trả về SKIP|revidapi/);
  await flushDb();
}));

test("autoTick không tự duyệt bình luận của chiến dịch thiếu autoApprove", withTestDb(async () => {
  await initializeStore();
  setCareMode("automatic");
  getDb().campaigns = [{ id: "c1" }];
  enqueueAgentAction("campaign_comment", { campaignId: "c1", text: "x" });
  const out = await autoTick();
  assert.deepEqual(out.done, []);
  assert.equal(getDb().approvals[0].status, "pending");
  await flushDb();
}));

test("prompt bình luận dạo kèm hồ sơ và giọng văn, giữ nguyên khi chưa khai", () => {
  assert.equal(commentSystemPrompt("LUẬT", "", []), "LUẬT");
  const sys = commentSystemPrompt("LUẬT", "Giọng thương hiệu: thân mật", ["câu cũ"]);
  assert.match(sys, /^LUẬT/);
  assert.match(sys, /Giọng thương hiệu: thân mật/);
  assert.match(sys, /- câu cũ/);
});
