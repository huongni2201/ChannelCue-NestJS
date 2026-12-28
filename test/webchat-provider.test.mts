import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { flushDb, getDb, initializeStore } from "../dist/backend/infrastructure/store.js";
import { askWebChat } from "../dist/backend/modules/social/ai/webchat/run.js";

/** Đặt AGY_PATH trong lúc chạy rồi trả lại như cũ. */
async function withAgyPath(value: string, fn: () => Promise<void>) {
  const before = process.env.AGY_PATH;
  process.env.AGY_PATH = value;
  try { await fn(); } finally {
    if (before === undefined) delete process.env.AGY_PATH;
    else process.env.AGY_PATH = before;
  }
}

async function seed(provider: "chatgpt" | "agy") {
  await initializeStore();
  const db = getDb();
  db.accounts = [];
  db.settings.aiUse = { write: { provider } };
  return JSON.stringify(db.settings.aiUse);
}

test("provider theo lượt được ưu tiên hơn cấu hình chung, không ghi vào cấu hình", withTestDb(async () => {
  const before = await seed("chatgpt");
  await withAgyPath("Z:/khong-co/agy.exe", async () => {
    await assert.rejects(askWebChat("x", { purpose: "write", provider: "agy" }), /chưa cài Antigravity CLI/);
  });
  assert.equal(JSON.stringify(getDb().settings.aiUse), before);
  await flushDb();
}));

test("chọn chatgpt khi cấu hình chung là agy thì đi đường trình duyệt", withTestDb(async () => {
  const before = await seed("agy");
  // Chặn agy thật: nếu lựa chọn theo lượt bị bỏ qua thì test lỗi, không tốn lượt AI.
  await withAgyPath("Z:/khong-co/agy.exe", async () => {
    await assert.rejects(askWebChat("x", { purpose: "write", provider: "chatgpt" }), /chưa có tài khoản AI/);
  });
  assert.equal(JSON.stringify(getDb().settings.aiUse), before);
  await flushDb();
}));

test("dừng phiên: signal đã hủy thì agy không chạy", withTestDb(async () => {
  await seed("chatgpt");
  const stop = new AbortController();
  stop.abort();
  // Tệp có thật để qua được kiểm tra cài đặt; signal đã hủy nên không tiến trình nào được mở.
  await withAgyPath(process.execPath, async () => {
    await assert.rejects(askWebChat("x", { purpose: "write", provider: "agy", signal: stop.signal }), /agy đã dừng/);
  });
  await flushDb();
}));
