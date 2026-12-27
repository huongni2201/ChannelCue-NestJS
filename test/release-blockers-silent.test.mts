// Hồi quy CC-005, CC-008, CC-009 (docs/reviews/full-product-audit.md).
import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { initializeStore, getDb, flushDb } from "../dist/backend/infrastructure/store.js";
import { autoTick, setCareMode } from "../dist/backend/modules/social/social/customer-care.js";
import { scheduleOwnerReport } from "../dist/backend/modules/chat-hub/domain/owner-report.mjs";
import { bindZaloPersonal } from "../dist/backend/modules/chat-hub/public-api.mjs";

test("tin chăm khách không gửi được không chiếm chỗ của khách đang chờ trả lời", withTestDb(async () => {
  await initializeStore();
  bindZaloPersonal(() => false);
  setCareMode("automatic");
  const at = (n: number) => `2026-12-0${n}T00:00:00Z`;
  getDb().outreach = { settings: { autoSend: true }, items: [2, 3, 4].map((n) => ({ id: `o${n}`, status: "draft", text: "chào", draftedAt: at(n) })) };
  getDb().inbox = [{ id: "i1", key: "k1", platform: "facebook", kind: "message", status: "new", author: "B", text: "hi", suggestion: "Dạ em chào anh", createdAt: new Date().toISOString() }];
  const sent: string[] = [];
  const deps = { sendReply: async (id: string) => { sent.push(id); getDb().inbox[0].status = "replied"; return { status: "replied" }; } };
  await autoTick(deps);
  await autoTick(deps);
  assert.deepEqual(sent, ["i1"]);
  assert.ok(Date.parse(getDb().outreach.items[0].autoRetryAt) > Date.now());
  assert.deepEqual((await autoTick(deps)).done, []);
  await flushDb();
}));

test("tới giờ thì báo cáo sáng và tối được gửi mỗi buổi một lần", async (t) => {
  const now = new Date();
  now.setSeconds(0, 0);   // hai nhịp 20 giây phải nằm trong cùng phút hẹn
  const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now });
  Object.assign(process.env, { MORNING_REPORT_TIME: hhmm, EVENING_REPORT_TIME: hhmm, DEADLINE_REMINDER_TIME: "tat" });
  try {
    const sent: string[] = [];
    scheduleOwnerReport({
      erp: { readAll: async () => [] } as never,
      getConfig: () => ({ ownerChannel: { channel: "telegram", contactId: "1" } }),
      sendVia: async (_c, _i, text) => { sent.push(text); },
      reportError: (_c, error) => assert.fail(error),
      remindedStore: { all: async () => [], add: async () => {} } as never,
    });
    for (let i = 0; i < 2; i++) { t.mock.timers.tick(20_000); await new Promise((r) => setImmediate(r)); }
    assert.equal(sent.length, 2);
    assert.match(sent[0], /Báo cáo sáng/);
    assert.match(sent[1], /Tổng kết ngày/);
  } finally {
    for (const name of ["MORNING_REPORT_TIME", "EVENING_REPORT_TIME", "DEADLINE_REMINDER_TIME"]) delete process.env[name];
  }
});
