import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { initializeStore, getDb, flushDb } from "../dist/backend/infrastructure/store.js";
import { RateLimitError } from "../dist/backend/modules/social/ai/webchat/types.js";
import type { AiTask, PlanFields, ReviewSession, Seat } from "../dist/shared/content-review.js";
import * as store from "../dist/backend/modules/content-review/store.js";
import { applyAction, isRunning, runRound, type ReviewDeps } from "../dist/backend/modules/content-review/engine.js";

const PLAN: PlanFields = {
  title: "Gu cà phê buổi sáng", angle: "hỏi thói quen", audience: "mọi người", goal: "vừa có đơn vừa tăng lượt xem",
  measure: "đếm bình luận sau 24 giờ", message: "mỗi người một gu", materials: "ảnh gói Sương", keep: "",
};
const BLOCK = JSON.stringify({ findings: [{ level: "block", quote: "mọi người", reason: "quá rộng", suggestion: "người pha tại nhà" }] });
const FIX = JSON.stringify({ findings: [{ level: "fix", quote: "vừa có đơn vừa tăng lượt xem", reason: "hai mục tiêu", suggestion: "giữ một" }] });
const NONE = JSON.stringify({ findings: [] });
const V2 = JSON.stringify({ responses: [], plan: { ...PLAN, audience: "người pha tại nhà" } });

type Reply = string | Error | ((prompt: string) => Promise<string>);
interface Seen { seat: Seat; prompt: string; task: AiTask }

/** AI giả: `replies` trả lời theo tên AI, mỗi lần gọi lấy phần tử kế tiếp (hết thì lặp phần tử cuối). */
function fake(replies: Partial<Record<Seat["ai"], Reply[]>>, extra: Partial<ReviewDeps> = {}) {
  const calls: Seen[] = [];
  const next: Record<string, number> = {};
  const deps: ReviewDeps = {
    ...extra,
    ask: async (seat, prompt, _signal, task) => {
      calls.push({ seat, prompt, task });
      const list = replies[seat.ai] ?? [NONE];
      const reply = list[Math.min(next[seat.ai] ?? 0, list.length - 1)];
      next[seat.ai] = (next[seat.ai] ?? 0) + 1;
      if (reply instanceof Error) throw reply;
      return { text: typeof reply === "function" ? await reply(prompt) : reply };
    },
  };
  return { deps, calls };
}

async function open(patch: Partial<{ plan: PlanFields; mode: "ask" | "auto"; limit: number }> = {}) {
  await initializeStore();
  getDb().settings.aiUse = {};
  return store.createSession({ source: { kind: "idea", ref: "idea_1" }, snapshot: { title: PLAN.title, angle: PLAN.angle, sources: ["khách hỏi cách pha"] }, plan: patch.plan ?? PLAN, mode: patch.mode, limit: patch.limit });
}
const view = async (s: ReviewSession) => (await store.readSession(s.id))!;
const aiTurns = async (s: ReviewSession) => (await view(s)).turns.filter((t) => t.author !== "owner");
const planVersions = async (s: ReviewSession) => (await view(s)).versions.filter((v) => v.step === "plan").length;
/** Trả lời bị giữ lại cho tới khi gọi `release`. */
function held(text: string) {
  let release!: () => void;
  let started!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const begun = new Promise<void>((r) => { started = r; });
  return { reply: async () => { started(); await gate; return text; }, release, begun };
}
const act = async (s: ReviewSession, deps: ReviewDeps, action: Parameters<typeof applyAction>[2]) => applyAction(s.id, (await view(s)).session.revision, action, deps);

test("không có lỗi thì đúng 2 lượt và không có V2", withTestDb(async () => {
  const s = await open({ mode: "auto" });
  const f = fake({});
  await runRound(s.id, f.deps);
  assert.deepEqual(f.calls.map((c) => c.seat.role).sort(), ["audience", "critic"]);
  assert.equal(await planVersions(s), 1);
  await flushDb();
}));

test("có block ở chế độ tự sửa thì đúng 5 lượt: sửa xong cả hai bên góp ý cùng kiểm lại", withTestDb(async () => {
  const s = await open({ mode: "auto" });
  const f = fake({ claude: [BLOCK, NONE], chatgpt: [V2] });
  await runRound(s.id, f.deps);
  assert.deepEqual(f.calls.map((c) => `${c.seat.ai}:${c.seat.role}`), ["agy:audience", "claude:critic", "chatgpt:maker", "agy:audience", "claude:critic"]);
  assert.deepEqual(f.calls.map((c) => c.task), ["review", "review", "revise", "check", "check"]);
  const { versions, session, turns } = await view(s);
  assert.deepEqual(versions.map((v) => v.author), ["owner", "chatgpt"]);
  assert.equal(session.steps.plan.versionId, versions[1].id);
  assert.deepEqual(turns.map((t) => [t.kind, t.status]), [["review", "done"], ["review", "done"], ["revise", "done"], ["check", "done"], ["check", "done"]]);
  await flushDb();
}));

test("chế độ hỏi trước dừng sau 2 lượt, bấm sửa thì thêm đúng 3 lượt", withTestDb(async () => {
  const s = await open();
  const f = fake({ claude: [BLOCK, NONE], chatgpt: [V2] });
  await runRound(s.id, f.deps);
  assert.equal(f.calls.length, 2);
  assert.equal(await planVersions(s), 1);
  await act(s, f.deps, { type: "revise" });
  assert.equal(f.calls.length, 5);
  assert.equal(await planVersions(s), 2);
  await flushDb();
}));

test("Kiểm duyệt nội dung luôn chặn thì tự sửa đúng 2 lần rồi dừng, để chủ kênh phân xử", withTestDb(async () => {
  const s = await open({ mode: "auto", limit: 60 });
  const stubborn = JSON.stringify({ findings: [{ level: "block", quote: "mỗi người một gu", reason: "vẫn chưa thuyết phục", suggestion: "đổi" }] });
  const f = fake({ claude: [stubborn], chatgpt: [V2] });
  await runRound(s.id, f.deps);
  assert.equal(f.calls.filter((c) => c.seat.role === "maker").length, 2);
  assert.equal(f.calls.length, 8);
  assert.match((await view(s)).session.notice, /chưa đồng thuận/i);
  await flushDb();
}));

test("lượt kiểm lại chỉ nêu thêm ý nên sửa thì thành ghi chú, không kéo dài tranh luận", withTestDb(async () => {
  const s = await open({ mode: "auto" });
  const nitpick = JSON.stringify({ findings: [{ level: "fix", quote: "mỗi người một gu", reason: "có thể hay hơn", suggestion: "đổi" }] });
  const f = fake({ claude: [BLOCK, nitpick], chatgpt: [V2] });
  await runRound(s.id, f.deps);
  assert.equal(await planVersions(s), 2);
  assert.equal(f.calls.length, 5);
  assert.deepEqual((await aiTurns(s)).at(-1)!.findings.map((x) => x.level), ["note"]);
  await flushDb();
}));

test("chạy lại vòng trên bản Chuyên viên nội dung đã sửa thì chỉ kiểm ý cũ, không soi lại từ đầu; bản chủ kênh tự sửa thì soi mới", withTestDb(async () => {
  const s = await open();
  const f = fake({ claude: [BLOCK, NONE], chatgpt: [V2] });
  await runRound(s.id, f.deps);
  await act(s, f.deps, { type: "revise" });
  await runRound(s.id, f.deps);
  assert.deepEqual((await aiTurns(s)).slice(-2).map((t) => t.kind), ["check", "check"]);
  assert.ok(f.calls.at(-1)!.prompt.includes("quá rộng"));
  await act(s, f.deps, { type: "edit", plan: PLAN });
  await runRound(s.id, f.deps);
  assert.deepEqual((await aiTurns(s)).slice(-2).map((t) => t.kind), ["review", "review"]);
  await flushDb();
}));

test("còn 1 lượt thì không bắt đầu sửa", withTestDb(async () => {
  const s = await open({ mode: "auto", limit: 3 });
  const f = fake({ claude: [BLOCK], chatgpt: [V2] });
  await runRound(s.id, f.deps);
  assert.equal(f.calls.length, 2);
  assert.match((await view(s)).session.notice, /không đủ lượt/i);
  await assert.rejects(act(s, f.deps, { type: "revise" }), /không đủ lượt/i);
  await flushDb();
}));

test("câu trích không có trong bản thì không gây tự sửa", withTestDb(async () => {
  const s = await open({ mode: "auto" });
  const f = fake({ claude: [JSON.stringify({ findings: [{ level: "block", quote: "ngon nhất Đà Lạt", reason: "r", suggestion: "s" }] })] });
  await runRound(s.id, f.deps);
  assert.equal(f.calls.length, 2);
  assert.equal((await aiTurns(s)).find((t) => t.author === "claude")!.findings[0].quoteOk, false);
  await flushDb();
}));

test("trả lời không phải JSON thì lượt lỗi, chữ gốc vẫn xem được", withTestDb(async () => {
  const s = await open({ mode: "auto" });
  await runRound(s.id, fake({ claude: ["Bài ổn đấy bạn"] }).deps);
  const turn = (await aiTurns(s)).find((t) => t.author === "claude")!;
  assert.deepEqual([turn.status, turn.reply, turn.counted], ["error", "Bài ổn đấy bạn", true]);
  assert.match(turn.error, /JSON/);
  await flushDb();
}));

test("JSON bọc trong ``` vẫn đọc được", withTestDb(async () => {
  const s = await open();
  await runRound(s.id, fake({ claude: ["```json\n" + BLOCK + "\n```"] }).deps);
  assert.equal((await aiTurns(s)).find((t) => t.author === "claude")!.findings.length, 1);
  await flushDb();
}));

test("dừng giữa chừng rồi trả kết quả muộn thì bản đang xét không đổi", withTestDb(async () => {
  const s = await open({ mode: "auto" });
  const h = held(BLOCK);
  const f = fake({ claude: [h.reply], chatgpt: [V2] });
  const round = runRound(s.id, f.deps);
  await h.begun;
  await act(s, f.deps, { type: "stop" });
  h.release();
  await round;
  assert.equal(f.calls.length, 2);
  assert.equal(await planVersions(s), 1);
  assert.equal((await aiTurns(s)).find((t) => t.author === "claude")!.status, "stale");
  await flushDb();
}));

test("đang chạy thì không mở vòng thứ hai", withTestDb(async () => {
  const s = await open();
  const h = held(NONE);
  const f = fake({ claude: [h.reply] });
  const round = runRound(s.id, f.deps);
  await h.begun;
  await assert.rejects(runRound(s.id, f.deps), /đang chạy/);
  h.release();
  await round;
  assert.equal(f.calls.length, 2);
  await flushDb();
}));

test("hai bên góp ý không thấy ý kiến của nhau", withTestDb(async () => {
  const s = await open();
  const f = fake({ claude: [BLOCK], agy: [FIX] });
  await runRound(s.id, f.deps);
  const [audience, critic] = ["audience", "critic"].map((role) => f.calls.find((c) => c.seat.role === role)!.prompt);
  assert.ok(!audience.includes("quá rộng"));
  assert.ok(!critic.includes("hai mục tiêu"));
  await flushDb();
}));

test("đổi vai thì bước chạy lại, lượt kiểm lại vẫn không gọi Chuyên viên nội dung", withTestDb(async () => {
  const s = await open({ mode: "auto" });
  const f = fake({ claude: [V2], agy: [BLOCK, NONE], chatgpt: [NONE] });
  await act(s, f.deps, { type: "seats", role: "maker", ai: "claude" });
  assert.deepEqual((await view(s)).session.steps.plan.seats, { maker: "claude", audience: "agy", critic: "chatgpt" });
  await runRound(s.id, f.deps);
  assert.deepEqual(f.calls.map((c) => `${c.seat.ai}:${c.seat.role}`), ["agy:audience", "chatgpt:critic", "claude:maker", "agy:audience", "chatgpt:critic"]);
  await flushDb();
}));

test("chỉ đạo của chủ kênh có trong prompt của cả ba AI, kể cả ở bước sau", withTestDb(async () => {
  const s = await open({ mode: "auto" });
  const f = fake({ claude: [BLOCK, NONE], chatgpt: [V2, "Bản nháp bài viết", NONE] });
  await act(s, f.deps, { type: "direct", text: "Không nhắc giá" });
  await runRound(s.id, f.deps);
  assert.equal(new Set(f.calls.map((c) => c.seat.ai)).size, 3);
  assert.ok(f.calls.every((c) => c.prompt.includes("Không nhắc giá")));
  await act(s, f.deps, { type: "lock" });
  const before = f.calls.length;
  await runRound(s.id, f.deps);
  assert.ok(f.calls.slice(before).length >= 3);
  assert.ok(f.calls.slice(before).every((c) => c.prompt.includes("Không nhắc giá")));
  const { versions } = await view(s);
  assert.equal(versions.find((v) => v.step === "content")!.content, "Bản nháp bài viết");
  await flushDb();
}));

test("ý đã bị bác không gây sửa, kể cả khi AI nêu lại", withTestDb(async () => {
  const s = await open();
  const f = fake({ claude: [BLOCK], chatgpt: [V2] });
  await runRound(s.id, f.deps);
  const finding = (await aiTurns(s)).flatMap((t) => t.findings)[0];
  await act(s, f.deps, { type: "rule", findingId: finding.id, verdict: "reject" });
  await act(s, f.deps, { type: "mode", mode: "auto" });
  await runRound(s.id, f.deps);
  assert.equal(await planVersions(s), 1);
  // Chỉ ghế có ý bị bác được dặn không nêu lại: bên kia không biết ý đó và vẫn được góp ý câu ấy.
  assert.deepEqual(f.calls.slice(-2).map((c) => [c.seat.role, c.prompt.includes("không nêu lại")]), [["audience", false], ["critic", true]]);
  await flushDb();
}));

test("bác ý của một bên thì ý của bên kia về cùng câu vẫn được gửi đi sửa", withTestDb(async () => {
  const s = await open();
  const other = JSON.stringify({ findings: [{ level: "fix", quote: "mọi người", reason: "nghe nhạt", suggestion: "gọi tên" }] });
  const f = fake({ claude: [BLOCK, NONE], agy: [other, NONE], chatgpt: [V2] });
  await runRound(s.id, f.deps);
  const rejected = (await aiTurns(s)).find((t) => t.role === "critic")!.findings[0];
  await act(s, f.deps, { type: "rule", findingId: rejected.id, verdict: "reject" });
  await act(s, f.deps, { type: "revise" });
  const { prompt } = f.calls.find((c) => c.seat.role === "maker")!;
  const todo = prompt.slice(prompt.indexOf("Các ý cần xử lý"));
  assert.ok(todo.includes("nghe nhạt") && !todo.includes("quá rộng"));
  // Chuyên viên nội dung phải biết ý nào bị bác, không chỉ câu nào, kẻo tưởng câu đó không được sửa.
  assert.ok(prompt.slice(0, prompt.indexOf("Các ý cần xử lý")).includes("quá rộng"));
  await flushDb();
}));

test("V2 làm đổi đoạn đã khóa thì không được nhận", withTestDb(async () => {
  const s = await open({ mode: "auto" });
  const f = fake({ claude: [BLOCK], chatgpt: [JSON.stringify({ responses: [], plan: { ...PLAN, message: "thông điệp khác" } })] });
  await act(s, f.deps, { type: "protect", text: "mỗi người một gu" });
  await runRound(s.id, f.deps);
  assert.equal(await planVersions(s), 1);
  const revise = (await aiTurns(s)).find((t) => t.kind === "revise")!;
  assert.equal(revise.status, "error");
  assert.match(revise.error, /đoạn đã khóa/);
  await flushDb();
}));

test("nêu ý kiến giữa vòng giữ kết quả đang chạy; ra chỉ đạo thì kết quả chỉ để tham khảo", withTestDb(async () => {
  const s = await open({ mode: "auto" });
  const first = held(BLOCK);
  const f = fake({ claude: [first.reply, NONE], chatgpt: [V2] });
  const round = runRound(s.id, f.deps);
  await first.begun;
  await act(s, f.deps, { type: "say", text: "Mình thích giọng kể" });
  first.release();
  await round;
  assert.equal(await planVersions(s), 2);
  assert.ok(f.calls.find((c) => c.seat.role === "maker")!.prompt.includes("Mình thích giọng kể"));

  const second = held(BLOCK);
  const g = fake({ claude: [second.reply], chatgpt: [V2] });
  const again = runRound(s.id, g.deps);
  await second.begun;
  await act(s, g.deps, { type: "direct", text: "Ngắn hơn" });
  second.release();
  await again;
  assert.equal(await planVersions(s), 2);
  assert.equal((await aiTurns(s)).at(-1)!.status, "stale");
  await flushDb();
}));

test("chế độ tự sửa dừng trước lượt kế tiếp khi chủ kênh vừa hỏi", withTestDb(async () => {
  const s = await open({ mode: "auto" });
  const h = held(BLOCK);
  const f = fake({ claude: [h.reply], chatgpt: [V2] });
  const round = runRound(s.id, f.deps);
  await h.begun;
  await act(s, f.deps, { type: "say", text: "Sao lại chọn nhóm đó?" });
  h.release();
  await round;
  assert.equal(await planVersions(s), 1);
  await flushDb();
}));

test("hỏi một AI tốn đúng 1 lượt", withTestDb(async () => {
  const s = await open();
  const f = fake({ agy: ["Vì câu mở rõ hơn."] });
  await act(s, f.deps, { type: "ask", ai: "agy", text: "Sao câu mở yếu?" });
  assert.equal(f.calls.length, 1);
  assert.match(f.calls[0].prompt, /Sao câu mở yếu/);
  const { turns } = await view(s);
  assert.deepEqual(turns.map((t) => [t.author, t.kind, t.counted]), [["owner", "ask", false], ["agy", "ask", true]]);
  await flushDb();
}));

test("nhắn cả nhóm: Chuyên viên nội dung trả lời ngay, tốn đúng 1 lượt và nhớ các tin trước", withTestDb(async () => {
  const s = await open();
  const f = fake({ chatgpt: ["Dạ bản V1 đang xét, chưa chốt.", "Dạ vâng."] });
  await act(s, f.deps, { type: "say", text: "Bản cuối là bản nào?" });
  await act(s, f.deps, { type: "say", text: "Vậy giữ bản đó" });
  assert.deepEqual(f.calls.map((c) => [c.seat.role, c.task]), [["maker", "ask"], ["maker", "ask"]]);
  assert.match(f.calls[0].prompt, /Bước Kế hoạch chưa chốt/);
  // Chat phải ngắn: chép lại cả bài vừa khó đọc vừa tốn token, khung chat chỉ hiện chữ thuần.
  assert.match(f.calls[0].prompt, /tối đa 3 câu/i);
  assert.match(f.calls[0].prompt, /không chép lại bài/i);
  assert.match(f.calls[0].prompt, /không dùng markdown/i);
  assert.match(f.calls[1].prompt, /Dạ bản V1 đang xét, chưa chốt\./);
  assert.deepEqual((await view(s)).turns.map((t) => [t.author, t.kind, t.counted]),
    [["owner", "say", false], ["chatgpt", "ask", true], ["owner", "say", false], ["chatgpt", "ask", true]]);
  await flushDb();
}));

test("nhắn cả nhóm khi hết lượt: tin vẫn được lưu, không gọi AI, có báo lý do", withTestDb(async () => {
  const s = await open({ limit: 1 });
  const f = fake({ chatgpt: ["Dạ."] });
  await act(s, f.deps, { type: "say", text: "Một" });
  await act(s, f.deps, { type: "say", text: "Hai" });
  assert.equal(f.calls.length, 1);
  const { turns, session } = await view(s);
  assert.equal(turns.at(-1)!.reply, "Hai");
  assert.match(session.notice, /hết lượt/);
  await flushDb();
}));

test("ChatGPT hết hạn mức: không gọi lại, ý kiến bên kia còn nguyên, ghi thiếu một bên", withTestDb(async () => {
  const s = await open({ mode: "auto" });
  const f = fake({ claude: [BLOCK], chatgpt: [new RateLimitError("Codex hết hạn mức")] });
  await runRound(s.id, f.deps);
  assert.equal(f.calls.filter((c) => c.seat.ai === "chatgpt").length, 1);
  const { session, turns } = await view(s);
  assert.equal(turns.find((t) => t.author === "claude")!.findings.length, 1);
  assert.match(session.notice, /thiếu một bên/i);
  assert.deepEqual(session.exhausted, ["chatgpt"]);
  await flushDb();
}));

test("chỉ còn một kết nối thì đánh giá một nguồn, không tự sửa; bên vắng có ô dán tay", withTestDb(async () => {
  const s = await open({ mode: "auto" });
  const f = fake({ claude: [BLOCK] }, { ready: async (ai) => ai === "claude" ? "" : "chưa bật" });
  await runRound(s.id, f.deps);
  assert.equal(f.calls.length, 1);
  const { session, turns } = await view(s);
  assert.match(session.notice, /một nguồn/i);
  const slot = turns.find((t) => t.author === "agy")!;
  assert.deepEqual([slot.status, slot.counted, slot.error], ["error", false, "chưa bật"]);
  assert.ok(slot.prompt.includes("mỗi người một gu"));
  await act(s, f.deps, { type: "paste", turnId: slot.id, text: FIX });
  const pasted = (await view(s)).turns.find((t) => t.id === slot.id)!;
  assert.deepEqual([pasted.status, pasted.counted, pasted.findings.length], ["done", false, 1]);
  await flushDb();
}));

test("chốt kế hoạch thì mới viết; tự sửa tay và chọn lại bản cũ", withTestDb(async () => {
  const s = await open();
  const f = fake({ chatgpt: ["Bài viết V1"] });
  await act(s, f.deps, { type: "lock" });
  await runRound(s.id, f.deps);
  await act(s, f.deps, { type: "edit", content: "Bài chủ kênh tự sửa" });
  let now = await view(s);
  const drafts = now.versions.filter((v) => v.step === "content");
  assert.deepEqual(drafts.map((v) => v.author), ["chatgpt", "owner"]);
  await act(s, f.deps, { type: "choose", versionId: drafts[0].id });
  now = await view(s);
  assert.equal(now.session.steps.content.versionId, drafts[0].id);
  await flushDb();
}));

test("số điện thoại được che với AI và trả lại trong V2", withTestDb(async () => {
  const s = await open({ mode: "auto", plan: { ...PLAN, materials: "số đặt hàng 0912345678" } });
  const f = fake({ claude: [BLOCK, NONE], chatgpt: [JSON.stringify({ responses: [], plan: { ...PLAN, materials: "số đặt hàng [SĐT]" } })] });
  await runRound(s.id, f.deps);
  assert.ok(f.calls.every((c) => !c.prompt.includes("0912345678")));
  const { versions } = await view(s);
  assert.match(versions.at(-1)!.content, /0912345678/);
  await flushDb();
}));

test("còn 1 lượt khi mở vòng: bên gọi được vẫn chạy xong, không lượt nào kẹt", withTestDb(async () => {
  const s = await open({ limit: 1 });
  const f = fake({});
  await runRound(s.id, f.deps);
  assert.equal(f.calls.length, 1);
  assert.deepEqual((await aiTurns(s)).map((t) => t.status), ["done"]);
  assert.match((await view(s)).session.notice, /hết 1 lượt/);
  await flushDb();
}));

test("Chuyên viên nội dung hết hạn mức thì dán bản sửa bằng tay được", withTestDb(async () => {
  const s = await open({ mode: "auto" });
  const f = fake({ claude: [BLOCK], chatgpt: [new RateLimitError("Codex hết hạn mức")] });
  await runRound(s.id, f.deps);
  const slot = (await aiTurns(s)).find((t) => t.kind === "revise")!;
  await assert.rejects(act(s, f.deps, { type: "paste", turnId: slot.id, text: "không phải JSON" }), /JSON/);
  await act(s, f.deps, { type: "paste", turnId: slot.id, text: V2 });
  const { versions, session } = await view(s);
  assert.deepEqual(versions.map((v) => v.author), ["owner", "chatgpt"]);
  assert.equal(session.steps.plan.versionId, versions[1].id);
  await flushDb();
}));

test("chạy nền: ngay khi trả lời thì phiên đã báo đang chạy", withTestDb(async () => {
  const s = await open();
  const gate = held(NONE);
  let done!: Promise<void>;
  const f = fake({ agy: [gate.reply] }, { detach: (work) => { done = work; } });
  await act(s, f.deps, { type: "run" });
  assert.equal(isRunning(s.id), true);
  gate.release();
  await done;
  assert.equal(isRunning(s.id), false);
  await flushDb();
}));

test("dừng trong lúc kiểm kết nối thì không ghi và không gọi lượt nào", withTestDb(async () => {
  const s = await open();
  const gate = held("");
  const f = fake({}, { ready: gate.reply });
  const running = runRound(s.id, f.deps);
  await gate.begun;
  await act(s, f.deps, { type: "stop" });
  gate.release();
  await running;
  assert.equal(f.calls.length, 0);
  assert.equal((await aiTurns(s)).length, 0);
  await flushDb();
}));

test("sửa kế hoạch trong lúc kiểm kết nối thì không gửi bản mới cho AI nào", withTestDb(async () => {
  const s = await open();
  const gate = held("");
  const f = fake({}, { ready: gate.reply });
  const running = runRound(s.id, f.deps);
  await gate.begun;
  await act(s, f.deps, { type: "edit", plan: { ...PLAN, audience: "bản chưa yêu cầu đánh giá" } });
  gate.release();
  await running;
  assert.equal(f.calls.length, 0);
  assert.equal((await aiTurns(s)).length, 0);
  assert.match((await view(s)).session.notice, /đã đổi/);
  await flushDb();
}));

test("chốt trong lúc đang kiểm kết nối để sửa thì không gọi Chuyên viên nội dung nữa", withTestDb(async () => {
  const s = await open();
  await runRound(s.id, fake({ claude: [BLOCK] }).deps);
  const gate = held("");
  const f = fake({ chatgpt: [V2] }, { ready: gate.reply });
  const revising = act(s, f.deps, { type: "revise" });
  await gate.begun;
  await act(s, fake({}).deps, { type: "lock" });
  gate.release();
  await assert.rejects(revising, /đã đổi/);
  assert.equal(f.calls.length, 0);
  await flushDb();
}));

test("vòng chạy lại không có kết quả thì ý vòng trước vẫn còn, và không tự sửa theo ý cũ", withTestDb(async () => {
  const s = await open();
  const down = new Error("lỗi mạng");
  const f = fake({ claude: [BLOCK, down, down, NONE], agy: [NONE, down], chatgpt: [V2] });
  await runRound(s.id, f.deps);
  await runRound(s.id, f.deps);
  await act(s, f.deps, { type: "mode", mode: "auto" });
  await runRound(s.id, f.deps);
  assert.equal(f.calls.filter((c) => c.seat.role === "maker").length, 0);
  await act(s, f.deps, { type: "revise" });
  assert.equal(await planVersions(s), 2);
  await flushDb();
}));

test("dán tay trả lại đúng số điện thoại, kể cả số chỉ có trong chỉ đạo", withTestDb(async () => {
  const s = await open();
  const f = fake({}, { ready: async (ai) => (ai === "chatgpt" ? "chưa kết nối" : "") });
  await act(s, f.deps, { type: "direct", text: "Hotline 0901234567" });
  await act(s, f.deps, { type: "lock" });
  await runRound(s.id, f.deps);
  const turn = (await aiTurns(s)).find((t) => t.kind === "write")!;
  assert.match(turn.prompt, /\[SĐT\]/);
  await act(s, f.deps, { type: "paste", turnId: turn.id, text: "Gọi [SĐT] nhé" });
  assert.equal((await view(s)).versions.at(-1)!.content, "Gọi 0901234567 nhé");
  await flushDb();
}));

test("vòng sau thiếu lượt cho Kiểm duyệt nội dung thì ý chặn của vòng trước vẫn còn", withTestDb(async () => {
  const s = await open({ limit: 3 });
  const f = fake({ claude: [BLOCK], chatgpt: [V2] });
  await runRound(s.id, f.deps);
  await runRound(s.id, f.deps);
  await act(s, f.deps, { type: "limit", limit: 60 });
  await act(s, f.deps, { type: "revise" });
  assert.equal(await planVersions(s), 2);
  await flushDb();
}));

test("kiểm V2 mà một bên hết hạn mức thì không tự sửa tiếp", withTestDb(async () => {
  const s = await open({ mode: "auto" });
  const stubborn = JSON.stringify({ findings: [{ level: "block", quote: "mỗi người một gu", reason: "chưa thuyết phục", suggestion: "đổi" }] });
  const f = fake({ claude: [stubborn], agy: [NONE, new RateLimitError("Gemini hết hạn mức")], chatgpt: [V2] });
  await runRound(s.id, f.deps);
  assert.equal(await planVersions(s), 2);
  assert.equal(f.calls.length, 5);
  await flushDb();
}));

test("lời gửi đặt AI vào vai đồng nghiệp trong nhóm và xin một lời nhắn; AI kèm lời nhắn vẫn đọc được góp ý", withTestDb(async () => {
  const s = await open({ mode: "auto" });
  const f = fake({ claude: [JSON.stringify({ say: "Sếp ơi có một chỗ chặn.", ...JSON.parse(BLOCK) }), NONE], chatgpt: [JSON.stringify({ say: "Mình sửa rồi.", ...JSON.parse(V2) })] });
  await runRound(s.id, f.deps);
  const prompt = (role: string) => f.calls.find((c) => c.seat.role === role)!.prompt;
  assert.match(prompt("maker"), /Chuyên viên nội dung/);
  assert.match(prompt("audience"), /Chăm sóc khách hàng/);
  assert.match(prompt("critic"), /Kiểm duyệt nội dung/);
  assert.ok(f.calls.every((c) => c.prompt.includes('"say"') && !/Người làm|Khán giả|Phản biện/.test(c.prompt)));
  assert.equal(await planVersions(s), 2);
  await flushDb();
}));

const OPENING = "Sáng nay bạn pha cà phê kiểu gì?";
const BETTER = "6 giờ sáng, nước vừa sôi. Bạn pha cà phê kiểu gì?";
const REST = "\nPhin hay máy đều được.\nKể mình nghe nhé!";
const OLD_POST = OPENING + REST;
const NEW_POST = BETTER + REST;
const IDEA = JSON.stringify({ findings: [{ level: "note", quote: OPENING, reason: "câu mở chưa có cảnh", suggestion: "thêm giờ" }] });
/** Chuyên viên nội dung đổi đúng câu được góp ý, kèm một mã lạ để thử chen chỗ khác. */
const UPGRADE = async (prompt: string) => JSON.stringify({
  say: "Mình sửa câu mở.",
  edits: [{ id: /\[(find_[^\]]+)\]/.exec(prompt)?.[1], replace: BETTER }, { id: "find_la", replace: "Viết lại hết" }],
});
const pick = (letter: "A" | "B", findings: object[] = []) => JSON.stringify({ say: "Câu mở rõ cảnh hơn.", pick: letter, findings });

/** Chốt kế hoạch rồi chạy vòng nội dung. Chăm sóc khách hàng thấy bản mới là A, Kiểm duyệt thấy bản mới là B. */
async function contentRound(critic: string, limit?: number, idea = IDEA) {
  const s = await open({ limit });
  const f = fake({ chatgpt: [OLD_POST, UPGRADE], agy: [idea, pick("A")], claude: [NONE, critic] });
  await act(s, f.deps, { type: "lock", step: "plan" });
  await runRound(s.id, f.deps);
  const current = async () => { const v = await view(s); return v.versions.find((x) => x.id === v.session.steps.content.versionId)!.content; };
  return { s, f, current, contents: async () => (await view(s)).versions.filter((v) => v.step === "content").map((v) => v.content) };
}

test("nội dung hết lỗi thì tự nâng bản; hai bên chấm mù cùng chọn mới đổi, và không nâng tiếp bản vừa thắng", withTestDb(async () => {
  const { s, f, current } = await contentRound(pick("B"));
  assert.deepEqual(f.calls.map((c) => `${c.seat.role}:${c.task}`), ["maker:write", "audience:review", "critic:review", "maker:revise", "audience:check", "critic:check"]);
  assert.match(f.calls[1].prompt, /hay hơn/);
  const [first, second] = f.calls.slice(4).map((c) => c.prompt);
  assert.ok(first.indexOf(NEW_POST) < first.indexOf(OLD_POST) && second.indexOf(OLD_POST) < second.indexOf(NEW_POST), "đảo thứ tự giữa hai người chấm");
  assert.ok(!/Bản đang xét|V1|V2/.test(first + second), "không lộ bản nào cũ");
  assert.equal(await current(), NEW_POST);
  await runRound(s.id, f.deps);
  assert.deepEqual(f.calls.slice(6).map((c) => c.task), ["review", "review"]);
  await flushDb();
}));

test("không ai nêu ý làm hay hơn thì không tốn lượt nâng bản", withTestDb(async () => {
  const { f, contents } = await contentRound(pick("B"), undefined, NONE);
  assert.equal(f.calls.length, 3);
  assert.deepEqual(await contents(), [OLD_POST]);
  await flushDb();
}));

test("một bên chọn bản cũ thì giữ bản cũ, bản nâng cấp vẫn xem được", withTestDb(async () => {
  const { s, current, contents } = await contentRound(pick("A"));
  assert.equal(await current(), OLD_POST);
  assert.deepEqual(await contents(), [OLD_POST, NEW_POST]);
  assert.match((await view(s)).session.notice, /giữ V1/);
  await flushDb();
}));

test("người chấm chọn bản mới nhưng thấy lỗi chặn thì vẫn giữ bản cũ", withTestDb(async () => {
  const { current } = await contentRound(pick("B", [{ level: "block", quote: "6 giờ sáng", reason: "bịa giờ", suggestion: "bỏ" }]));
  assert.equal(await current(), OLD_POST);
  await flushDb();
}));

test("không đủ 3 lượt thì không nâng bản và báo lý do", withTestDb(async () => {
  const { s, f, current } = await contentRound(pick("B"), 5);
  assert.equal(f.calls.length, 3);
  assert.equal(await current(), OLD_POST);
  assert.match((await view(s)).session.notice, /nâng bản/);
  await flushDb();
}));

test("gắn tag nhiều AI: một tin của chủ kênh, mỗi AI được gọi trả lời một lượt", withTestDb(async () => {
  const s = await open();
  const f = fake({ agy: ["Dạ."], claude: ["Dạ."] });
  await act(s, f.deps, { type: "ask", ai: "agy", also: ["claude", "agy"], text: "@gemini @claude thấy sao?" });
  assert.deepEqual(f.calls.map((c) => c.seat.ai), ["agy", "claude"]);
  assert.equal((await view(s)).turns.filter((t) => t.author === "owner").length, 1);
  await flushDb();
}));
