// Phần tính của giao diện hội đồng: kết luận chung và tô câu trích.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chatMessage, openFindings, readMentions, splitQuote, stances, timeline, verdict } from "../frontend/src/features/content-review/view.ts";

const finding = (id: string, level: string, quoteOk = true) => ({ id, level, quote: "q", reason: "r", suggestion: "s", quoteOk });
function view(patch: { findings?: object[]; rulings?: object; status?: string; running?: boolean; versionId?: string | null; postId?: string } = {}) {
  const versionId = patch.versionId === undefined ? "v1" : patch.versionId;
  const turns = patch.findings ? [{ step: "plan", round: 1, kind: "review", author: "claude", role: "critic", status: "done", versionId: "v1", findings: patch.findings }] : [];
  return {
    session: { mode: "ask", status: patch.status ?? "open", postId: patch.postId ?? "p1", step: "plan", rulings: patch.rulings ?? {}, steps: { plan: { round: 1, versionId, seats: { maker: "chatgpt", audience: "agy", critic: "claude" } } } },
    versions: [{ id: "v1", n: 1, author: "owner" }], turns, running: patch.running ?? false,
  } as any;
}

test("ý còn mở: mọi block/fix chưa bác và ý chủ kênh đã đồng ý; ghi chú và ý đã bác thì không", () => {
  const findings = [finding("a", "block"), finding("b", "fix", false), finding("c", "note"), finding("d", "fix")];
  assert.deepEqual(openFindings(view({ findings, rulings: { c: "accept", d: "reject" } })).map((f) => f.id), ["a", "b", "c"]);
});

test("kết luận chung theo trạng thái", () => {
  assert.match(verdict(view()).title, /Chưa có góp ý/);
  assert.match(verdict(view({ running: true })).title, /đang làm/);
  assert.match(verdict(view({ findings: [finding("a", "block"), finding("b", "fix")] })).title, /1 ý chặn, 1 ý nên sửa/);
  assert.match(verdict(view({ findings: [] })).title, /Không còn ý/);
  assert.match(verdict(view({ status: "done" })).title, /Chờ duyệt/);
  assert.match(verdict(view({ status: "cancelled" })).title, /đã hủy/);
});

test("tách câu trích để tô sáng", () => {
  assert.deepEqual(splitQuote("Cà phê ngon nhất Đà Lạt nhé", "ngon nhất"), ["Cà phê ", "ngon nhất", " Đà Lạt nhé"]);
  assert.equal(splitQuote("abc", "xyz"), null);
  assert.equal(splitQuote("abc", ""), null);
});

test("không báo hết lỗi khi ý chặn còn đó: vòng sau rỗng, kết quả tham khảo, câu trích không khớp", () => {
  const rerun = view({ findings: [finding("a", "block")] });
  rerun.session.steps.plan.round = 2;
  assert.match(verdict(rerun).title, /1 ý chặn/);
  assert.match(verdict(rerun).detail, /vòng trước/);

  const stale = view({ findings: [finding("a", "block")] });
  stale.turns[0].status = "stale";
  assert.match(verdict(stale).title, /không có kết quả/);

  assert.match(verdict(view({ findings: [finding("a", "block", false)] })).title, /1 ý chặn/);
});

test("đã chốt mà chưa tạo được bài thì nói rõ", () => {
  assert.match(verdict(view({ status: "done", postId: "" })).title, /chưa tạo được bài/);
});

test("nói rõ ý của từng AI; chỉ báo đồng thuận khi cả hai bên góp ý đều đồng ý", () => {
  const texts = (v: any) => stances(v).map((s) => `${s.ai}: ${s.text}`);
  const waiting = view({ findings: [finding("a", "block")] });
  assert.deepEqual(texts(waiting), ["chatgpt: Chờ bạn bấm “Sửa theo ý kiến”", "agy: Chưa góp ý", "claude: Còn 1 ý"]);

  const half = view({ findings: [finding("n", "note")] });
  assert.deepEqual(texts(half), ["chatgpt: Chưa có ý phải sửa", "agy: Chưa góp ý", "claude: Đồng ý"]);
  assert.doesNotMatch(verdict(half).title, /đồng thuận/);

  const agreed = view({ findings: [] });
  agreed.turns.push({ ...agreed.turns[0], author: "agy", role: "audience" });
  agreed.versions = [{ id: "v1", n: 2, author: "chatgpt" }];
  assert.deepEqual(texts(agreed), ["chatgpt: Đã viết V2", "agy: Đồng ý", "claude: Đồng ý"]);
  assert.match(verdict(agreed).title, /đồng thuận/);

  assert.equal(texts(view({ findings: [finding("a", "block")], rulings: { a: "reject" } }))[2], "claude: Bạn đã bác ý");
});

test("vòng sau chỉ một bên đọc được: ý chặn của bên kia không biến mất", () => {
  const v = view({ findings: [finding("a", "block")] });
  v.session.steps.plan.round = 2;
  v.turns.push({ ...v.turns[0], author: "agy", role: "audience", round: 2, findings: [] });
  assert.deepEqual(openFindings(v).map((f) => f.id), ["a"]);
});

test("bác một ý chỉ ẩn ý đó và lần chính ghế ấy nêu lại, không ẩn ý của bên kia về cùng câu", () => {
  const v = view({ findings: [finding("a", "block"), finding("same", "fix")], rulings: { a: "reject" } });
  v.session.steps.plan.round = 2;
  v.turns.push({ ...v.turns[0], author: "agy", role: "audience", findings: [finding("b", "fix")] });
  assert.deepEqual(openFindings(v).map((f) => f.id), ["same", "b"]);
  v.turns.push({ ...v.turns[0], round: 2, findings: [finding("again", "block")] });
  assert.deepEqual(openFindings(v).map((f) => f.id), ["b"]);
});

test("chọn lại bản cũ đã đồng thuận thì vẫn báo đồng thuận", () => {
  const v = view({ findings: [] });
  v.turns.push({ ...v.turns[0], author: "agy", role: "audience" });
  v.turns.push(...v.turns.map((t: object) => ({ ...t, round: 2, versionId: "v2" })));
  v.session.steps.plan.round = 2;
  assert.deepEqual(stances(v).slice(1).map((s) => s.text), ["Đồng ý", "Đồng ý"]);
  assert.match(verdict(v).title, /đồng thuận/);
});

test("lời nhắn cả nhóm: lấy câu AI viết, lượt cũ hoặc chữ hỏng thì có câu thay thế", () => {
  const turn = (patch: object) => ({ kind: "review", status: "done", reply: "", findings: [], responses: [], ...patch }) as any;
  assert.equal(chatMessage(turn({ reply: 'Đây: {"say":" Mình thấy ổn sếp ạ. ","findings":[]}' })), "Mình thấy ổn sếp ạ.");
  assert.match(chatMessage(turn({ reply: '{"findings":[]}' })), /đồng ý/);
  assert.match(chatMessage(turn({ reply: "không phải JSON", findings: [finding("a", "fix")] })), /1 góp ý/);
  assert.match(chatMessage(turn({ reply: '{"say":{"x":1}}', kind: "revise" })), /bản mới/);
  assert.equal(chatMessage(turn({ kind: "ask", reply: "Vì câu đó dài." })), "Vì câu đó dài.");
});

test("dòng chat xếp theo thời gian: lượt, chỉ đạo và bản viết nằm đúng chỗ, sang vòng mới thì có vạch ngăn", () => {
  const v = view({ findings: [] });
  const at = (s: number) => `2026-12-30T00:00:0${s}.000Z`;
  v.versions = [{ id: "v1", step: "plan", n: 1, author: "owner", createdAt: at(1) }, { id: "v2", step: "plan", n: 2, author: "chatgpt", createdAt: at(5) }];
  v.session.directives = [{ id: "d", text: "ngắn thôi", at: at(3) }];
  v.turns = [
    { ...v.turns[0], id: "t1", createdAt: at(2) }, { ...v.turns[0], id: "t2", kind: "revise", createdAt: at(4) },
    { ...v.turns[0], id: "t3", round: 2, createdAt: at(6) },
  ];
  assert.deepEqual(timeline(v).map((i) => `${i.type}:${i.type === "divider" ? `${i.step} ${i.round}` : i.key}`),
    ["version:v1", "divider:plan 1", "turn:t1", "directive:d", "turn:t2", "version:v2", "divider:plan 2", "turn:t3"]);
});

test("không gắn tag thì nhắn cả nhóm; @tên gọi riêng AI, @chỉđạo thành chỉ đạo", () => {
  assert.deepEqual(readMentions("Bài ổn chưa?"), { ais: [], direct: false, text: "Bài ổn chưa?" });
  assert.deepEqual(readMentions("@Gemini @claude @gemini thấy sao?").ais, ["agy", "claude"]);
  assert.deepEqual(readMentions("@chỉđạo viết ngắn hơn"), { ais: [], direct: true, text: "viết ngắn hơn" });
  assert.deepEqual(readMentions("@chidao  bỏ giá").text, "bỏ giá");
  assert.deepEqual(readMentions("gửi a@gemini.com và @lan").ais, []);
});

test("lượt chấm mù nói rõ chọn bản nào", () => {
  const vote = (decision: "accept" | "reject") => chatMessage({ kind: "compare", reply: "", findings: [], responses: [{ id: "v2", decision, reason: "Câu mở rõ hơn." }] } as never);
  assert.equal(vote("accept"), "Mình chọn bản mới. Câu mở rõ hơn.");
  assert.equal(vote("reject"), "Mình chọn giữ bản cũ. Câu mở rõ hơn.");
});
