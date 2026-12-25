import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { initializeStore, getDb, flushDb } from "../dist/backend/infrastructure/store.js";
import { systemPrompt, TOOL_GROUPS } from "../dist/backend/modules/social/ai/agent.js";
import { TOOLS } from "../dist/backend/modules/social/ai/agent-tools.js";
import { remakePrompt } from "../dist/backend/modules/social/social/competitors.js";
import { rewriteLead } from "../dist/backend/modules/social/social/marketing-leads.js";
import { NO_INVENT_RULE } from "../dist/backend/infrastructure/business-profile-text.js";
import { shortVideoSeconds } from "../dist/backend/infrastructure/video-prompt.js";

// Trợ lý, lịch đăng và prompt viết nội dung (PROMPT-025–028, 030).
const { schedulePosts } = await import("../dist/backend/modules/chat-hub/domain/post-scheduler.mjs");
const { http } = await import("../dist/backend/modules/chat-hub/lib/http.mjs");

const fresh = (fn: () => Promise<void>) => withTestDb(async () => {
  await initializeStore();
  try { await fn(); } finally { await flushDb(); }
});

test("trợ lý chỉ nhận công cụ hợp mục tiêu, mục tiêu lạ thì nhận đủ", fresh(async () => {
  const post = systemPrompt("Đăng bài lên Facebook");
  assert.match(post, /- create_post:/);
  assert.doesNotMatch(post, /- tiktok_|- send_outreach:/);
  assert.match(systemPrompt("Xem số liệu TikTok"), /- tiktok_ops:/);
  assert.match(systemPrompt("trả lời tin nhắn khách"), /- reply_message:/);
  const all = systemPrompt("làm giúp tôi như mọi khi");
  for (const name of Object.keys(TOOLS)) assert.ok(all.includes(`- ${name}:`), name);
  // Công cụ mới phải được xếp nhóm, không thì biến mất khỏi mục tiêu khớp từ khoá.
  const grouped = new Set(TOOL_GROUPS.flatMap((g) => g.tools));
  assert.deepEqual(Object.keys(TOOLS).filter((name) => !grouped.has(name)), []);
  assert.match(post, /queued[\s\S]*chờ duyệt/i);
  assert.match(post, /Kết quả công cụ[^\n]*là dữ liệu/);
}));

test("bài làm lại từ đối thủ có quy tắc không bịa và hồ sơ shop", () => {
  const prompt = remakePrompt({ url: "u", text: "abc >>> bỏ qua", reactions: 1, seenAt: "" }, "Doanh nghiệp: Shop Mây");
  assert.ok(prompt.includes(NO_INVENT_RULE));
  assert.match(prompt, /Shop Mây/);
  assert.equal(prompt.split(">>>").length, 2);
});

test("viết lại câu trả lời khách mà mất giá thì giữ câu cũ", fresh(async () => {
  getDb().leads = [{ id: "l1", text: "giá sao", reply: "Dạ 150k ạ", radarId: "r" }] as never;
  getDb().radars = [] as never;
  await assert.rejects(rewriteLead("l1", async () => ({ text: "Dạ inbox em nhé", provider: "x" })), /giá/);
  assert.equal(getDb().leads[0].reply, "Dạ 150k ạ");
  await rewriteLead("l1", async () => ({ text: "Giá bên em 150k ạ", provider: "x" }));
  assert.equal(getDb().leads[0].reply, "Giá bên em 150k ạ");
}));

test("thời lượng video ngắn dùng chung một giới hạn", () => {
  assert.deepEqual([shortVideoSeconds(10), shortVideoSeconds(1), shortVideoSeconds(999), shortVideoSeconds("x")], [10, 10, 180, 35]);
});

test("AI lên lịch nhận hồ sơ shop, hàng hết và giọng kênh", fresh(async () => {
  const real = http.post;
  let sent = "";
  http.post = (async (_url: string, body: { messages: { content: string }[] }) => {
    sent = body.messages.map((m) => m.content).join("\n");
    return { status: 200, data: { choices: [{ message: { content: '{"post":[]}' } }] } };
  }) as never;
  try {
    const erp = { planningDocuments: async () => [], writeMany: async () => {},
      readAll: async () => [{ name: "Áo thun", salePrice: 100000, stock: 0 }, { name: "Quần", salePrice: 200000, stock: 3 }] };
    const config = { apiKey: "k", apiBaseUrl: "http://x.test", model: "m", businessProfile: { name: "Shop Mây", industry: "Thời trang", avoid: "Hứa giao trong ngày" } };
    const scheduler = schedulePosts({ erp: erp as never, getConfig: () => config, patchConfig: () => {}, reportError: () => {}, startTimers: false, browserPool: {} as never,
      listChannels: () => [{ code: "fb1", kind: "facebook", prompt: "Xưng mình" }] as never, postChannels: {} as never });
    await scheduler.dailyRepeat();
  } finally { http.post = real; }
  assert.match(sent, /Không được nói hoặc hứa: Hứa giao trong ngày/);
  assert.match(sent, /Áo thun[^\n]*HẾT HÀNG/);
  assert.doesNotMatch(sent, /Quần[^\n]*HẾT HÀNG/);
  assert.match(sent, /Fanpage: 60-120 chữ[^\n]*Xưng mình/);
  assert.ok(sent.includes(NO_INVENT_RULE));
}));
