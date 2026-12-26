// Hồi quy CC-003, CC-004, CC-006, CC-007, CC-037 (docs/reviews/full-product-audit.md).
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { withTestDb } from "./helpers/db.mts";
import { initializeStore, getDb, flushDb } from "../dist/backend/infrastructure/store.js";
import { approvePending, rejectPending, enqueueAgentAction } from "../dist/backend/modules/social/social/customer-care.js";
import { deleteCampaign, runCampaign } from "../dist/backend/modules/social/social/campaigns.js";
import { db as outreachDb, getSettings, BUILTIN_TEMPLATES } from "../dist/backend/modules/social/social/outreach-settings.js";
import { openSession } from "../dist/backend/modules/social/social/browser-session.js";
import { profileDir } from "../dist/backend/modules/social/accounts/profiles.js";

const fresh = (fn: () => Promise<void>) => withTestDb(async () => {
  await initializeStore();
  try { await fn(); } finally { await flushDb(); }
});

test("duyệt lại thẻ của tin đã gửi: bị từ chối, trạng thái và nội dung giữ nguyên", fresh(async () => {
  getDb().outreach = { items: [{ id: "o1", status: "sent", text: "chào" }] };
  await assert.rejects(approvePending("ck:o1", { text: "sửa" }), /đã được xử lý/);
  assert.equal(getDb().outreach.items[0].status, "sent");
  assert.equal(getDb().outreach.items[0].text, "chào");
}));

test("bỏ qua trên thẻ cũ không đổi bài đã hẹn, đã đăng, tin đã trả lời", fresh(async () => {
  getDb().posts = ["scheduled", "publishing", "published"].map((status) => ({ id: status, status, content: "x", targets: [] }));
  getDb().inbox = [{ id: "i1", status: "replied", suggestion: "s" }];
  getDb().approvals = [{ id: "a1", status: "done", args: {} }];
  for (const key of ["po:scheduled", "po:publishing", "po:published", "ib:i1", "ag:a1"]) await assert.rejects(rejectPending(key), /đã được xử lý/);
  assert.deepEqual(getDb().posts.map((p: { status: string }) => p.status), ["scheduled", "publishing", "published"]);
  assert.equal(getDb().inbox[0].status, "replied");
  assert.equal(getDb().approvals[0].status, "done");
}));

test("xoá chiến dịch giữa lượt: không bình luận thêm, mục chờ duyệt của nó bị huỷ", fresh(async () => {
  getDb().accounts = [{ id: "a", platform: "facebook", cookies: {} }];
  const c = { id: "c", name: "c", accountId: "a", active: false, autoApprove: true, keywords: [], groups: [{ id: "g", name: "g" }, { id: "h", name: "h" }], actAs: [], comments: ["chào"], images: [], imageRate: 0, dailyLimit: 10 };
  getDb().campaigns = [c];
  getDb().settings.careMode = "automatic";
  enqueueAgentAction("campaign_comment", { campaignId: "c", text: "chờ" });
  let posted = 0, reads = 0;
  await runCampaign(c, {
    readGroupFeed: async () => { reads++; return [{ url: `u${reads}a`, text: "a" }, { url: `u${reads}b`, text: "b" }]; },
    engagePost: async () => { posted++; deleteCampaign("c"); },
    jitter: async () => {},
  } as never);
  assert.equal(posted, 1);
  assert.equal(reads, 1);
  assert.equal(getDb().approvals[0].status, "rejected");
}));

test("cấu hình đã lỡ lưu nguyên mẫu mặc định được dọn; mẫu tự viết giữ lại", fresh(async () => {
  getDb().outreach = { settings: { templateOverride: BUILTIN_TEMPLATES[0], customTemplates: BUILTIN_TEMPLATES.slice(1) }, items: [] };
  outreachDb();
  assert.equal(getSettings().templateOverride, "");
  assert.deepEqual(getSettings().customTemplates, []);
  getDb().outreach.settings.templateOverride = "mẫu của shop";
  assert.deepEqual(getSettings().templates, ["mẫu của shop"]);
}));

for (const [name, live] of [["người khác", [{ name: "c_user", value: "222", domain: ".facebook.com" }]], ["đã đăng xuất", [{ name: "datr", value: "d", domain: ".facebook.com" }]]] as const) {
  test(`hồ sơ trình duyệt ${name}: danh tính kênh trong DB không đổi`, async (t) => fresh(async () => {
    const account = { id: "a1", platform: "facebook", cookies: { c_user: "111", xs: "x" }, extra: { profileId: `p-${name.length}` } };
    getDb().accounts = [account];
    mkdirSync(profileDir(account.extra.profileId), { recursive: true });
    t.mock.method(chromium, "launchPersistentContext", async () => ({
      addInitScript: async () => {}, cookies: async () => live, addCookies: async () => {}, clearCookies: async () => {},
      pages: () => [{ setDefaultTimeout: () => {}, url: () => "" }], close: async () => {},
    }) as never);
    const opening = openSession(account as never);
    if (name === "người khác") await assert.rejects(opening, /tài khoản Facebook khác/);
    else await (await opening).close();
    assert.equal(getDb().accounts[0].cookies.c_user, "111");
  })());
}
