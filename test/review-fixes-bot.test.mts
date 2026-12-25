// Hồi quy cho đợt review: bot chat (hỏi nhanh, thiếu nguồn, tiếp quản, bộ đệm) và đồng bộ Sheet.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";

const { http } = await import("../dist/backend/modules/chat-hub/lib/http.mjs");
const { ReplyEngine } = await import("../dist/backend/modules/chat-hub/domain/reply-engine.mjs");
const { findQuickAnswer } = await import("../dist/backend/modules/chat-hub/domain/reply-rules.mjs");
const { openDatabase } = await import("../dist/backend/modules/chat-hub/database.mjs");
const { Erp } = await import("../dist/backend/modules/chat-hub/domain/erp.mjs");

function makeEngine({ docs = [] as object[], passages = [] as object[] } = {}) {
  let takenOver = false;
  const messages: string[] = [];
  const inbox = {
    recordMessage: async (channel: string, contactId: string, o: { role: string; text: string }) => { messages.push(o.role); return `${channel}:${contactId}`; },
    isTakenOver: async () => takenOver, getConversation: async () => ({}), recentMessages: async () => [],
    readMemory: async () => ({}), saveMemory: async (_p: string, m: unknown) => m, saveLesson: async () => {}, addNote: async () => {},
  };
  const config = { enabled: true, apiBaseUrl: "http://api.test", apiKey: "key" };
  const engine = new ReplyEngine({ getConfig: () => config, patchConfig: () => {}, inbox, logEvent: () => {},
    knowledgeBase: { list: async () => docs, search: async () => passages }, tickets: { create: async () => ({ ticketNo: 1 }), get: async () => null, close: async () => {} } });
  engine.quietMs = 0;
  return { engine, messages, takeOver: () => { takenOver = true; } };
}

async function withAi(answers: string[], run: (calls: () => number) => Promise<void>, onCall = () => {}) {
  const real = http.post;
  let n = 0;
  http.post = (async () => { onCall(); return { status: 200, data: { choices: [{ message: { content: answers[Math.min(n++, answers.length - 1)] } }], usage: {} } }; }) as never;
  try { await run(() => n); } finally { http.post = real; }
}

test("từ khoá hỏi nhanh khớp nguyên từ: 'hi' không khớp 'ship'", () => {
  const quick = [{ when: "hi|giờ mở", reply: "chào" }];
  assert.equal(findQuickAnswer(quick, "phí ship bao nhiêu"), null);
  assert.equal(findQuickAnswer(quick, "Hi shop"), "chào");
  assert.equal(findQuickAnswer(quick, "Giờ mở cửa?"), "chào");
});

test("kho trống mà hỏi giá, chính sách: báo khách chờ, không gọi AI", async () => {
  await withAi(["bịa 10k"], async (calls) => {
    const { engine } = makeEngine();
    assert.match(String(await engine.reply("web", "u", "Phí ship bao nhiêu vậy shop?")), /xin tên và số điện thoại/);   // không ai được báo thì không hứa "báo ngay"
    assert.equal(calls(), 0);
  });
});

test("nhân viên tiếp quản khi AI đang nghĩ: bỏ câu của bot", async () => {
  const { engine, messages, takeOver } = makeEngine();
  await withAi(["dạ"], async () => {
    assert.equal(await engine.reply("web", "u", "Bên em có bán áo không ạ?"), null);
    assert.deepEqual(messages, ["customer"]);
  }, takeOver);
});

test("sửa tài liệu cùng độ dài thì không dùng câu trả lời đệm", async () => {
  const docs = [{ name: "gia.txt", chars: 20, saved_at: 1 }];
  await withAi(["35.000đ", "55.000đ"], async () => {
    const { engine } = makeEngine({ docs, passages: [{ source: "gia.txt", text: "phí" }] });
    assert.equal(await engine.reply("web", "a", "Phí vận chuyển về Huế là bao nhiêu?"), "35.000đ");
    docs[0].saved_at = 2;
    assert.equal(await engine.reply("web", "b", "Phí vận chuyển về Huế là bao nhiêu?"), "55.000đ");
  });
});

test("Sheet liên hệ: hai người cùng tên khác số không bị gộp", withTestDb(async () => {
  const db = await openDatabase();
  try {
    const erp = new Erp(db, { log: () => {} });
    await erp.importCsv("Tên,SĐT\nLan,0912345678\n", "contacts");
    await erp.importCsv("Tên,SĐT\nLan,0987654321\n", "contacts");
    const list = await erp.readAll("revidapi-crm", "contacts");
    assert.deepEqual(list.map((x: any) => x.phoneNumber).sort(), ["0912345678", "0987654321"]);
  } finally { await db.close(); }
}));
