import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { initializeStore, getDb, flushDb } from "../dist/backend/infrastructure/store.js";
import { bindKnowledgeGaps } from "../dist/backend/modules/chat-hub/public-api.mjs";
import { collectSignals, generateIdeas, ideasTick } from "../dist/backend/modules/social/social/idea-generator.js";

const now = Date.now();
const at = (days: number) => new Date(now - days * 86_400_000).toISOString();

async function seed() {
  await initializeStore();
  const db = getDb();
  const old = [10, 12, 8, 11, 9].map((r, i) => ({ url: `https://f/h${i}`, text: "cũ", reactions: r, seenAt: at(30) }));
  db.competitors = [{ id: "c1", posts: [{ url: "https://f/hot", text: "Bài nổi bật", reactions: 90, seenAt: at(1) }, ...old] }];
  db.inbox = [
    { id: "i1", author: "Nguyễn Lan", text: "Nguyễn Lan 0912 345 678 áo này còn size không?", createdAt: at(2) },
    { id: "i2", author: "B", text: "cũ quá?", createdAt: at(20) },
    { id: "i3", author: "C", text: "cảm ơn", createdAt: at(1) },
  ];
}

const reply = (ideas: unknown) => async () => ({ text: "```json\n" + JSON.stringify(ideas) + "\n```", provider: "chatgpt" as const });
const idea = (title: string, extra = {}) => ({ title, angle: "a", why: "w", category: "huu-ich", sources: [1], ...extra });

test("gom bài đối thủ nổi bật và câu khách hỏi 14 ngày", withTestDb(async () => {
  await seed();
  const unbind = bindKnowledgeGaps(async () => [{ id: "7", question: "ship đảo không" }]);
  const signals = await collectSignals(now);
  unbind();
  assert.deepEqual(signals.map((s) => s.ref), ["https://f/hot", "i1", "gap:7"]);
  await flushDb();
}));

test("che SĐT và bỏ tên khách trước khi gửi AI", withTestDb(async () => {
  await seed();
  let prompt = "";
  await generateIdeas({ ask: async (p: string) => { prompt = p; return { text: "[]", provider: "chatgpt" as const }; } });
  assert.match(prompt, /còn size không/);
  assert.doesNotMatch(prompt, /0912|345 678|Nguyễn Lan/);
  await flushDb();
}));

test("ý trỏ tới nguồn không có trong tín hiệu bị loại", withTestDb(async () => {
  await seed();
  const out = await generateIdeas({ ask: reply([
    idea("Chọn size"),
    idea("Bịa nguồn", { sources: [99] }),
    idea("Trend không link", { sources: [], trend: { text: "x", link: "http://a" } }),
    idea("Xu hướng mùa đông", { sources: [], trend: { text: "áo ấm", link: "https://a.vn/x" } }),
  ]) });
  assert.deepEqual(out, { added: 2, rejected: 2 });
  assert.match(getDb().ideas![1].sources[0].text, /^AI tìm, chưa kiểm chứng/);
  await flushDb();
}));

test("AI trả sai JSON thì không ghi gì và báo lỗi", withTestDb(async () => {
  await seed();
  await assert.rejects(generateIdeas({ ask: async () => ({ text: "xin lỗi", provider: "chatgpt" as const }) }));
  assert.equal((getDb().ideas || []).length, 0);
  await flushDb();
}));

test("ticker: tắt mặc định, không chạy lại trước 7 ngày, lỗi thử lại sau 6 giờ", withTestDb(async () => {
  await seed();
  let calls = 0;
  let fail = true;
  const ask = async () => { calls++; if (fail) throw new Error("hỏng"); return { text: "[]", provider: "chatgpt" as const }; };
  const h = 3_600_000;
  await ideasTick(now, { ask });
  assert.equal(calls, 0);
  getDb().settings.ideas = { enabled: true, lastRunAt: null };
  await ideasTick(now, { ask });
  await ideasTick(now + 5 * h, { ask });
  assert.equal(calls, 1);
  fail = false;
  await ideasTick(now + 7 * h, { ask });
  await ideasTick(now + 6 * 24 * h, { ask });
  assert.equal(calls, 2);
  await flushDb();
}));
