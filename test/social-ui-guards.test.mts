// Tin đang gửi không xoá được, chiến dịch không tự đổi danh tính, chế độ duyệt luôn thắng, gửi đúng câu đang hiện.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { initializeStore, getDb, flushDb } from "../dist/backend/infrastructure/store.js";
import * as outreach from "../dist/backend/modules/social/social/outreach.js";
import { createCampaign } from "../dist/backend/modules/social/social/campaigns.js";
import { agentSettings } from "../dist/backend/modules/social/ai/agent-state.js";
import { sendLeadReply } from "../dist/backend/modules/social/social/marketing-leads.js";

const fresh = (fn: () => Promise<void>) => withTestDb(async () => {
  await initializeStore();
  try { await fn(); } finally { await flushDb(); }
});

test("tin đang gửi: bỏ qua và xoá đều bị từ chối, bản ghi giữ nguyên", fresh(async () => {
  getDb().outreach = { items: [{ id: "o1", status: "sending" }] } as never;
  assert.throws(() => outreach.skip(["o1"]), /đang được gửi/);
  assert.throws(() => outreach.remove("o1"), /đang được gửi/);
  assert.equal(getDb().outreach.items[0].status, "sending");
}));

test("chiến dịch không có danh tính nào thì báo lỗi, không đổi sang trang cá nhân", fresh(async () => {
  getDb().accounts = [{ id: "a", platform: "facebook", cookies: {} }] as never;
  assert.throws(() => createCampaign({ name: "c", accountId: "a", groups: [{ id: "1", name: "g" }], comments: ["x"], actAs: [] }), /danh tính/);
}));

test("chế độ duyệt: ô của trợ lý không tắt được yêu cầu duyệt", fresh(async () => {
  getDb().settings.careMode = "review";
  getDb().settings.agent = { requireApproval: false } as never;
  assert.equal(agentSettings().requireApproval, true);
  getDb().settings.careMode = "automatic";
  assert.equal(agentSettings().requireApproval, false);
}));

test("trả lời khách tiềm năng dùng đúng câu gửi kèm", fresh(async () => {
  getDb().accounts = [{ id: "a", platform: "facebook", cookies: {}, blockedUntil: new Date(Date.now() + 3_600_000).toISOString() }] as never;
  getDb().leads = [{ id: "l", accountId: "a", status: "new", reply: "bản cũ", commentUrl: "https://facebook.com/x?comment_id=1" }] as never;
  assert.throws(() => sendLeadReply("l", { reply: "bản đang hiện" }), /tạm nghỉ/);
  assert.equal((getDb().leads[0] as { reply: string }).reply, "bản đang hiện");
}));
