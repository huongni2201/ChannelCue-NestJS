import "./helpers/env.mts";   // phải đứng đầu: thư mục dữ liệu được chốt khi nạp dist
import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { toText } from "../tools/tour-xlsx-to-txt.mjs";

const { openDatabase } = await import("../dist/backend/modules/chat-hub/database.mjs");
const { KnowledgeBase, PRICE_LIST_NAME } = await import("../dist/backend/modules/chat-hub/domain/knowledge-base.mjs");
const { tourPassage, tourPostProblem } = await import("../dist/backend/modules/chat-hub/domain/tour-prices.mjs");
const { rewriteMany } = await import("../dist/backend/modules/social/ai/webchat/rewrite.js");

const header = ["Mã", "Tên", "Nhóm", "Điểm đến", "Khởi hành từ", "Thời gian", "Giá", "Ngày khởi hành", "Ghi chú", "Chính sách xe"];
const row = (name: string, season: string, to: string, days: string, price: number, dates: string, note = "") =>
  ["X", name, season, to, "Hà Nội", days, price, dates, note, "Không đi xe giảm 350.000đ/khách"];
const TABLE = toText([
  { sheet: "Tour", data: [header,
    row("Trùng Khánh Mono", "Tết Dương lịch 2027", "Trùng Khánh", "4N3Đ", 9990000, "31/12/2026", "No shopping"),
    row("Bình Biên – Mông Tự (VIP)", "Tháng 01/2027", "Vân Nam", "3N3Đ", 3499000, "05/01/2027; 12/01/2027"),
    row("Bình Biên – Mông Tự (VIP)", "Tháng 01/2027", "Vân Nam", "3N3Đ", 3599000, "08/01/2027"),
    row("Đại Lý – Lệ Giang (Yến tiệc)", "Tháng 01/2027", "Vân Nam", "5N5Đ", 10499000, "06/01/2027; 13/01/2027"),
    row("Nam Ninh – Thái Bình Cổ Trấn", "Tết Âm lịch 2027", "Nam Ninh", "3N2Đ", 4590000, "06/02/2027; 08/02/2027"),
    row("Trùng Khánh Mono", "Tết Âm lịch 2027", "Trùng Khánh", "4N3Đ", 10990000, "07/02/2027; 08/02/2027", "No shopping"),
  ] },
  { sheet: "Thông tin chung", data: [["Mục", "Nội dung"], ["Hotline", "0900.111.222"]] },
]);
const NOW = new Date("2027-01-02T03:00:00Z");
const ask = (q: string) => tourPassage(q, TABLE, NOW) ?? "";
const check = (post: string) => tourPostProblem(post, TABLE, "", NOW);

test("câu hỏi rộng: lọc theo giá, dịp, ngày, tháng, nơi đến", () => {
  assert.match(ask("tour nào rẻ nhất"), /^[^\n]*\n- [^\n]*Bình Biên[^\n]*3\.499\.000đ/);
  assert.match(ask("tour dưới 5 triệu"), /3\.499\.000đ[\s\S]*4\.590\.000đ/);
  assert.doesNotMatch(ask("tour duoi 5 trieu"), /10\.\d{3}\.000đ/);
  assert.match(ask("tết âm có tour nào"), /Nam Ninh[\s\S]*Trùng Khánh/);
  assert.doesNotMatch(ask("tet am co tour nao"), /Bình Biên/);
  assert.match(ask("ngày 8/2 có tour nào"), /Nam Ninh[\s\S]*khởi hành 08\/02\/2027, giá 4\.590\.000đ/);
  const lunar = tourPassage("mùng 2 tết đi được không", TABLE, new Date("2026-12-30T03:00:00Z")) ?? "";
  assert.match(lunar, /Tết Âm lịch 2027/);
  assert.doesNotMatch(lunar, /Tết Dương/);
  assert.match(ask("đi lệ giang tháng 1 giá sao"), /Lệ Giang[^\n]*10\.499\.000đ/);
  assert.doesNotMatch(ask("đi lệ giang tháng 1 giá sao"), /Bình Biên/);
  assert.match(ask("tour từ 4 đến 5 triệu"), /4\.590\.000đ/);
  assert.doesNotMatch(ask("tour từ 4 đến 5 triệu"), /3\.499\.000đ/);
  assert.equal(ask("bên mình có những tour nào").match(/Bình Biên/g)?.length, 1);
});

test("ngày đã qua không được mời, câu không hỏi về tour thì không chen bảng giá", () => {
  assert.doesNotMatch(ask("tour trùng khánh"), /31\/12\/2026|9\.990\.000đ/);
  for (const q of ["áo nào rẻ nhất", "ship về tháng 1 được không", "shop mở cửa mấy giờ", "tour có cần visa không", "làm đại lý thì sao", "chiết khấu đại lý tour bao nhiêu"]) assert.equal(ask(q), "", q);
  assert.equal(ask("tour ngày 20/3"), "");
  assert.equal(tourPassage("tour nào rẻ nhất", "", NOW), null);
});

test("bài đúng bảng giá thì không báo", () => {
  for (const post of [
    "Tour Bình Biên – Mông Tự VIP chỉ từ 3.499.000đ, khởi hành 05, 12/01 và 08/01. Không đi xe giảm 350k. Gọi 0900.111.222",
    "Tết này đi Nam Ninh nhé! 4.590k/khách, đi 06/02/2027",
    "Tour dưới 5 triệu cho Tết Âm, bạn chọn nơi nào?",
    "Bạn thích đi biển hay đi núi? Hỗ trợ 24/7",
    "Tour Nam Ninh: hơn 1.000 khách đã đi, flycam 4K. Gọi +84 900.111.222 hoặc 0912.345.678, xem https://facebook.com/groups/12345678",
    "Váy mới về giá 299k, sale đến 20/1",
  ]) assert.equal(check(post), "", post);
});

test("bài sai giá, sai ngày, lấy nhầm giá tour khác hoặc mời ngày đã qua thì báo", () => {
  assert.match(check("Tour Nam Ninh giá 4.290.000đ"), /4\.290\.000đ/);
  assert.match(check("#binhbien 2 suất cuối 3tr299"), /3\.299\.000đ/);
  assert.match(check("Tour Trùng Khánh giá 3.499.000đ"), /3\.499\.000đ/);
  assert.match(check("Tour Nam Ninh khởi hành 10/02"), /10\/02/);
  assert.match(check("Tour Trùng Khánh khởi hành 31/12/2026"), /31\/12.*đã qua/);
  assert.match(check("Tour Bình Biên giá 3.499.000đ, khởi hành 08/01"), /08\/01.*3\.599\.000đ/);
  assert.match(check("Tour dưới 3 triệu đi ngay"), /3\.000\.000đ/);
  assert.equal(tourPostProblem("Tour Nam Ninh giá 1.000.000đ", "", "", NOW), "");
  assert.equal(tourPostProblem("Tour Nam Ninh, cọc 500k", TABLE, "Đặt cọc 500.000đ", NOW), "");
});

test("kho tài liệu: đưa tour đã lọc lên đầu, đoạn nào cũng bắt đầu từ đầu dòng", withTestDb(async () => {
  const db = await openDatabase();
  const kb = new KnowledgeBase(db);
  const table = TABLE.replaceAll("/2027", "/2099");   // kho lọc theo ngày thật của máy
  await kb.save(PRICE_LIST_NAME, table);
  const [first] = await kb.search("tour dưới 100 triệu");
  assert.equal(first.source, PRICE_LIST_NAME);
  assert.equal(first.strong, true);
  const lines = new Set(table.trim().split("\n"));
  const chunks = await db.all("SELECT content FROM document_chunks");
  assert.ok(chunks.length > 1);
  for (const { content } of chunks) assert.ok(lines.has(String(content).split("\n")[0]), content);
}));

test("bản viết lại cho nhóm thêm giá không có trong bài gốc thì bị loại", async () => {
  const [out] = await rewriteMany([{ key: "a", text: "Tour Nam Ninh giá 4.590.000đ, nhắn mình nhé" }], { ask: async () => "Nam Ninh đón bạn, chỉ 4.590.000đ, trẻ em 2.000.000đ, nhắn mình ngay" });
  assert.equal(out.ok, false);
  assert.match(out.error ?? "", /giá/);
});

const { bindTourPrices } = await import("../dist/backend/modules/chat-hub/public-api.mjs");
const { initializeStore, getDb, flushDb } = await import("../dist/backend/infrastructure/store.js");
const WRONG = "Tour Nam Ninh giá 1.111.000đ", RIGHT = "Tour Nam Ninh giá 4.590.000đ";
const withPrices = (run: () => Promise<void>) => withTestDb(async () => {
  const unbind = bindTourPrices(() => TABLE);
  await initializeStore();
  try { await run(); } finally { unbind(); await flushDb(); }
});

test("Chờ duyệt: bài lệch giá có cảnh báo, bài đúng thì không", withPrices(async () => {
  const { listPending } = await import("../dist/backend/modules/social/social/customer-care.js");
  getDb().posts = [WRONG, RIGHT].map((content, i) => ({ id: `p${i}`, content, status: "review", targets: [{ accountId: "a", type: "page", targetId: "1" }], media: [] })) as never;
  const notes = Object.fromEntries(listPending().map((it) => [it.text, it.note]));
  assert.match(String(notes[WRONG]), /1\.111\.000đ/);
  assert.equal(notes[RIGHT], "");
}));

test("trợ lý AI không tự đăng bài lệch bảng giá", withPrices(async () => {
  const { __runTool } = await import("../dist/backend/modules/social/ai/agent-tools.js");
  const { applyAgentSettings } = await import("../dist/backend/modules/social/ai/agent-state.js");
  getDb().settings.careMode = "automatic";
  applyAgentSettings({ requireApproval: false });
  getDb().accounts = [{ id: "a1", platform: "facebook", label: "A", cookies: {} }] as never;
  const send = (content: string) => __runTool("create_post", { content, targets: [{ accountId: "a1", type: "profile", targetId: "a1" }], scheduledAt: new Date(Date.now() + 3_600_000).toISOString() }, { id: "r", credits: 0 });
  await send(WRONG);
  await send(RIGHT);
  const status = Object.fromEntries(getDb().posts.map((p: { content: string; status: string }) => [p.content, p.status]));
  assert.deepEqual([status[WRONG], status[RIGHT]], ["review", "scheduled"]);
}));

test("AI tự lên lịch: bài lệch giá không tự duyệt, việc giao cho chủ nói rõ bài nào sai", withPrices(async () => {
  const { http } = await import("../dist/backend/modules/chat-hub/lib/http.mjs");
  const { schedulePosts } = await import("../dist/backend/modules/chat-hub/domain/post-scheduler.mjs");
  const real = http.post;
  http.post = (async () => ({ status: 200, data: { choices: [{ message: { content: JSON.stringify({ posts: [WRONG, RIGHT].map((fb1) => ({ idea: fb1, variants: { fb1 } })) }) } }] } })) as never;
  try {
    for (const autoApprove of [true, false]) {
      const rows: { store: string; v: { content: string; description: string } }[] = [];
      const erp = { planningDocuments: async () => [], readAll: async () => [], writeMany: async (r: typeof rows) => { rows.push(...r); } };
      const scheduler = schedulePosts({ erp, getConfig: () => ({ apiKey: "k", apiBaseUrl: "http://x.test", model: "m", autoSchedule: { enabled: true, autoApprove, days: 1, perDay: 2, hours: "19:00" } }), patchConfig: () => {}, reportError: () => {}, startTimers: false, listChannels: () => [{ code: "fb1", kind: "facebook" }], postChannels: {} } as never);
      await scheduler.dailyRepeat();
      assert.deepEqual(rows.filter((r) => r.store === "documents").map((r) => JSON.parse(r.v.content).status), ["draft", autoApprove ? "approved" : "draft"]);
      const task = rows.find((r) => r.store === "tasks")!.v.description;
      assert.match(task, /1\.111\.000đ/);
      assert.doesNotMatch(task, /4\.590\.000đ/);
    }
  } finally { http.post = real; }
}));

test("Viết bài bằng AI: bài lệch giá kèm cảnh báo, không ghi cảnh báo vào dữ liệu", withPrices(async () => {
  const { brain } = await import("../dist/backend/modules/social/ai/javis.js");
  const { listResearch } = await import("../dist/backend/modules/social/ai/lab.js");
  const db = getDb();
  db.brain = { writes: [WRONG, RIGHT].map((text) => ({ topic: "t", text })) } as never;
  db.lab = { research: [{ id: "r1", post: WRONG }, { id: "r2", post: RIGHT }, { id: "r3", status: "running" }], videos: [] } as never;
  const [wrong, right] = brain().writes;
  assert.match(wrong.warning, /1\.111\.000đ/);
  assert.equal(right.warning, "");
  const byId = Object.fromEntries(listResearch().map((r: { id: string; warning: string }) => [r.id, r.warning]));
  assert.match(byId.r1, /1\.111\.000đ/);
  assert.deepEqual([byId.r2, byId.r3], ["", ""]);
  assert.doesNotMatch(JSON.stringify([db.brain, db.lab]), /warning/);
}));
