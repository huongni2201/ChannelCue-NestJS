// Phần tính của giao diện hội đồng: kết luận chung và tô câu trích.
import assert from "node:assert/strict";
import { test } from "node:test";
import { openFindings, splitQuote, stances, verdict } from "../frontend/src/features/content-review/view.ts";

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
