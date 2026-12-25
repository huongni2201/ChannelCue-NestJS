// Hàng AI ưu tiên việc người bấm, không nghỉ cho nơi bị hoãn, dọn ảnh chụp, giữ khách đã lưu, dọn mức dùng cũ.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { initializeStore, flushDb } from "../dist/backend/infrastructure/store.js";
import { query } from "../dist/backend/infrastructure/db.js";
import { recordAiUsage } from "../dist/backend/infrastructure/ai-usage.js";
import { askAgy } from "../dist/backend/modules/social/ai/agy.js";
import { pruneShots } from "../dist/backend/modules/social/social/browser-session.js";
import { mediaPaths } from "../dist/backend/modules/social/social/browser.js";
import { capLeads } from "../dist/backend/modules/social/social/leads.js";

test("agy: việc người bấm chạy ngay sau việc đang chạy, trước việc nền", async () => {
  const order: string[] = [];
  const run = async (_args: string[], input: string) => {
    order.push(/"content":"(\w+)/.exec(input)![1]);
    await new Promise((done) => setTimeout(done, 5));
    return JSON.stringify({ event: "result", result: { status: "SUCCESS", response: "ok" } });
  };
  await Promise.all([
    askAgy("first", { run }), askAgy("background", { run, background: true }), askAgy("clicked", { run }),
  ]);
  assert.deepEqual(order, ["first", "clicked", "background"]);
});

test("ảnh có sẵn trong kho không tạo thư mục tạm; ảnh chụp chỉ giữ số mới nhất", async () => {
  const before = readdirSync(os.tmpdir()).filter((n) => n.startsWith("revid-media-")).length;
  await mediaPaths([]);
  assert.ok(readdirSync(os.tmpdir()).filter((n) => n.startsWith("revid-media-")).length <= before);
  const dir = mkdtempSync(path.join(os.tmpdir(), "cc-shots-"));
  try {
    for (let i = 1; i <= 5; i++) writeFileSync(path.join(dir, `${1_700_000_000_000 + i}-x.png`), "");
    pruneShots(dir, 2);
    assert.deepEqual(readdirSync(dir).sort(), ["1700000000004-x.png", "1700000000005-x.png"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("vượt trần lead: khách đã lưu cũ nhất vẫn còn", () => {
  const leads = [{ id: 1, status: "new" }, { id: 2, status: "new" }, { id: 3, status: "saved" }];
  assert.deepEqual(capLeads(leads, 2).map((l) => l.id), [1, 3]);
});

test("mức dùng AI quá cũ được dọn", () => withTestDb(async () => {
  await initializeStore();
  await query("INSERT INTO ai_usage_events(at, source, provider, model, unit, quantity) VALUES ($1,'s','p','m','tokens',1)", [Date.now() - 500 * 86400_000]);
  await recordAiUsage("s", "p", "m", "tokens", 2);
  assert.deepEqual((await query<{ quantity: number }>("SELECT quantity FROM ai_usage_events", [])).rows.map((r) => Number(r.quantity)), [2]);
  await flushDb();
}));
