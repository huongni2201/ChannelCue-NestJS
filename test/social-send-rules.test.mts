// Nhắn lại khách, soạn tin, xác nhận đã gửi, proxy và trùng tài khoản Facebook.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { initializeStore, getDb, flushDb } from "../dist/backend/infrastructure/store.js";
import * as javis from "../dist/backend/modules/social/ai/javis.js";
import { recordAction } from "../dist/backend/modules/social/accounts/guard.js";
import { createAccount, updateAccount } from "../dist/backend/modules/social/accounts/accounts.js";
import { assertSent } from "../dist/backend/modules/social/social/browser.js";
import { draftBatch } from "../dist/backend/modules/social/social/outreach.js";
import { normalizeProxy } from "../dist/backend/modules/social/platforms/proxy.js";

const fresh = (fn: () => Promise<void>) => withTestDb(async () => {
  await initializeStore();
  try { await fn(); } finally { await flushDb(); }
});

test("nhắn lại: một lượt một lúc; hết hạn mức thì giữ khách còn lại, không tốn thêm lượt AI", fresh(async () => {
  const d = getDb();
  d.accounts = [{ id: "f1", platform: "facebook", cookies: {}, extra: {} }] as never;
  d.inbox = Array.from({ length: 10 }, (_, i) => ({ id: `m${i}`, accountId: "f1", platform: "facebook", kind: "message", author: `k${i}`, threadId: `t${i}`, status: "new", text: "hi", at: new Date().toISOString() }));
  const keys = javis.audience().map((c: { key: string }) => c.key);
  let written = 0, sent = 0;
  const deps = { personalize: async () => { written++; return "chào"; }, send: async () => { sent++; recordAction("f1", "u", { kind: "dm" }); } };
  const run = javis.startRun({ keys, template: "chào", useAi: true, gapSec: 0.001 }, deps as never);
  assert.throws(() => javis.startRun({ keys, template: "chào" }, deps as never), /đang gửi/);
  for (let i = 0; i < 200 && run.status === "running"; i++) await new Promise((done) => setTimeout(done, 10));
  assert.deepEqual([run.status, sent, written, run.pending.length, run.failed], ["stopped", 6, 6, 4, 0]);
}));

test("hai lượt soạn song song: mỗi khách một tin", fresh(async () => {
  getDb().leads = [{ id: "l1", author: "A", phones: [] }, { id: "l2", author: "B", phones: [] }] as never;
  await Promise.all([draftBatch({ useAi: false }), draftBatch({ useAi: false })]);
  assert.equal(getDb().outreach.items.length, 2);
}));

test("ô soạn còn chữ sau Enter thì không tính là đã gửi", async () => {
  const page = { waitForTimeout: async () => {}, getByText: () => ({ first: () => ({ isVisible: async () => false }) }) };
  await assert.rejects(assertSent(page as never, { innerText: async () => "chào" }, 2), /chưa thấy tin được gửi/);
  await assertSent(page as never, { innerText: async () => "  " }, 2);
});

test("proxy: nhận các dạng người bán đưa, dạng sai báo lỗi", () => {
  assert.equal(normalizeProxy("1.2.3.4:8080"), "http://1.2.3.4:8080");
  assert.equal(normalizeProxy("1.2.3.4:8080:user:p@ss".replace("p@ss", "pass")), "http://user:pass@1.2.3.4:8080");
  assert.equal(normalizeProxy("socks5://u:p@host:1080"), "socks5://u:p@host:1080");
  assert.equal(normalizeProxy(""), "");
  for (const bad of ["1.2.3.4", "abc", "ftp://h:1", "1.2.3.4:99999", "host:80:user"]) assert.throws(() => normalizeProxy(bad), /proxy sai định dạng/, bad);
});

test("cùng c_user không tạo kênh thứ hai; cookie người khác không ghi đè; xoá được proxy", fresh(async () => {
  const first = createAccount({ platform: "facebook", cookies: "c_user=1; xs=a", proxy: "1.2.3.4:8080" });
  const again = createAccount({ platform: "facebook", cookies: "c_user=1; xs=b" });
  assert.equal(again.id, first.id);
  assert.equal(getDb().accounts.length, 1);
  assert.equal(getDb().accounts[0].proxy, "http://1.2.3.4:8080");
  assert.throws(() => updateAccount(first.id, { cookies: "c_user=2; xs=c" }), /tài khoản Facebook khác/);
  updateAccount(first.id, { proxy: "" });
  assert.equal(getDb().accounts[0].proxy, "");
}));
