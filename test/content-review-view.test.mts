// Phần tính của giao diện hội đồng: kết luận chung và tô câu trích.
import assert from "node:assert/strict";
import { test } from "node:test";
import { openFindings, splitQuote, verdict } from "../frontend/src/features/content-review/view.ts";

const finding = (id: string, level: string, quoteOk = true) => ({ id, level, quote: "q", reason: "r", suggestion: "s", quoteOk });
function view(patch: { findings?: object[]; rulings?: object; status?: string; running?: boolean; versionId?: string | null; postId?: string } = {}) {
  const versionId = patch.versionId === undefined ? "v1" : patch.versionId;
  const turns = patch.findings ? [{ step: "plan", round: 1, kind: "review", status: "done", versionId: "v1", findings: patch.findings }] : [];
  return {
    session: { status: patch.status ?? "open", postId: patch.postId ?? "p1", step: "plan", rulings: patch.rulings ?? {}, steps: { plan: { round: 1, versionId } } },
    versions: [{ id: "v1" }], turns, running: patch.running ?? false,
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
