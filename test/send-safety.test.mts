// Gửi nhầm, gửi trùng, gửi khi đã dừng khẩn cấp (P1-003, P1-004, P1-006, P1-007).
import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { initializeStore, getDb, flushDb } from "../dist/backend/infrastructure/store.js";
import { locateCommentArticle } from "../dist/backend/modules/social/social/browser.js";
import { sendToItem, isBacklog, commentOfPost, watchedPostUrls } from "../dist/backend/modules/social/social/inbox.js";
import { matchRule } from "../dist/backend/modules/social/social/comment-rules.js";
import { runDueBumps } from "../dist/backend/modules/social/social/marketing.js";
import * as javis from "../dist/backend/modules/social/ai/javis.js";
import * as agent from "../dist/backend/modules/social/ai/agent.js";

const fresh = (fn: () => Promise<void>) => withTestDb(async () => {
  await initializeStore();
  try { await fn(); } finally { await flushDb(); }
});

const zaloInbox = () => {
  const d = getDb();
  d.accounts = [{ id: "z1", platform: "zalo", cookies: {}, extra: {} }] as never;
  d.inbox = ["a", "b"].map((n) => ({ id: n, accountId: "z1", platform: "zalo", kind: "message", author: n, threadId: n, status: "new", text: "hi", at: new Date().toISOString() }));
};

test("không thấy đúng bình luận thì báo lỗi, không chọn bình luận khác", async () => {
  // Trang chỉ có bình luận của người khác: bộ chọn chung khớp, bộ chọn theo link thì không.
  const page = { locator: (selector: string) => ({ last: () => ({ count: async () => (selector.includes(":has(") ? 0 : 1) }) }) };
  for (const url of ["https://facebook.com/a/posts/1?comment_id=12", "https://facebook.com/a/posts/1"]) {
    await assert.rejects(locateCommentArticle(page as never, url), /không tìm thấy bình luận/);
  }
});

test("dừng khẩn cấp chặn tin gửi qua Zalo và đánh dấu là chưa gửi", fresh(async () => {
  zaloInbox();
  getDb().settings.automationPaused = true;
  await assert.rejects(sendToItem(getDb().inbox[0], "chào"),
    (e: Error & { notSent?: boolean }) => /dừng khẩn cấp/.test(e.message) && e.notSent === true);
}));

test("dừng khẩn cấp: không mở lượt nhắn lại hay lượt trợ lý mới", fresh(async () => {
  zaloInbox();
  getDb().settings.automationPaused = true;
  const keys = javis.audience().map((c: { key: string }) => c.key);
  assert.throws(() => javis.startRun({ keys, template: "chào" }), /dừng khẩn cấp/);
  assert.throws(() => agent.startRun("nhắn khách"), /dừng khẩn cấp/);
}));

test("dừng khẩn cấp giữa chừng: lượt nhắn lại dừng trước khách kế tiếp", fresh(async () => {
  zaloInbox();
  const keys = javis.audience().map((c: { key: string }) => c.key);
  const run = javis.startRun({ keys, template: "chào", gapSec: 0.01 });
  getDb().settings.automationPaused = true;   // khách đầu đã thử gửi (lỗi vì chưa nối Zalo)
  await new Promise((done) => setTimeout(done, 100));
  assert.equal(run.status, "stopped");
  assert.equal(run.failed, 1);
}));

test("bình luận có sẵn từ lần quét đầu không chạy luật", () => {
  const rule = { id: "r", accountId: "a", actAs: "", keywords: ["giá"], replies: ["ib"], dm: "x", hidePhone: false, postUrls: [], mode: "live" as const, active: true, createdAt: "2026-01-01T00:00:00Z" };
  const item = { key: "k", accountId: "a", author: "An", text: "giá?", url: "u", postUrl: "p", createdAt: "2026-01-02T00:00:00Z" };
  assert.equal(matchRule([rule], { ...item, backlog: true }, []), null);
  assert.ok(matchRule([rule], item, []));
});

test("chỉ nhận bình luận có link thuộc đúng bài đang quét", () => {
  const fb = "https://www.facebook.com";
  const group = `${fb}/groups/nhom/permalink/111/`;
  assert.equal(commentOfPost(`${fb}/groups/222/posts/111/?comment_id=5`, group), true);
  // Trang hiện cả bảng tin: bình luận bài người khác không được tính vào bài của mình.
  assert.equal(commentOfPost(`${fb}/nguoikhac/posts/pfbid0abc?comment_id=5`, group), false);
  assert.equal(commentOfPost(`${fb}/groups/222/posts/999/?comment_id=5`, group), false);
  assert.equal(commentOfPost("", group), false);
  assert.equal(commentOfPost(`${fb}/groups/222/posts/111/?comment_id=5`, `${fb}/groups/222`), false);
  // Mã pfbid đổi theo lượt xem: cùng chủ bài thì nhận.
  assert.equal(commentOfPost(`${fb}/shop/posts/pfbid0b?comment_id=5`, `${fb}/shop/posts/pfbid0a`), true);
  assert.equal(commentOfPost(`${fb}/permalink.php?story_fbid=pfbid0b&id=2&comment_id=5`, `${fb}/permalink.php?story_fbid=pfbid0a&id=1`), false);
});

test("không quét trang nhóm khi đăng xong không lấy được link bài", fresh(async () => {
  const post = "https://www.facebook.com/groups/1/permalink/2/";
  getDb().posts = [{ id: "p", results: { "a:group:1": { status: "ok", url: post }, "a:group:3": { status: "ok", url: "https://www.facebook.com/groups/3" } } }] as never;
  assert.deepEqual(watchedPostUrls("a"), [post]);
}));

test("bài app vừa đăng thì bình luận ở lần quét đầu vẫn là mới", fresh(async () => {
  const now = Date.now();
  const at = (hoursAgo: number) => new Date(now - hoursAgo * 3600_000).toISOString();
  getDb().posts = [{ id: "p", results: { "a:page:1": { status: "ok", url: "new", at: at(1) }, "a:page:2": { status: "ok", url: "old", at: at(30) } } }] as never;
  const state = {};
  assert.equal(isBacklog(state, "a", "new", now), false);
  assert.equal(isBacklog(state, "a", "old", now), true);
  assert.equal(isBacklog(state, "a", "other", now), true);
  assert.equal(isBacklog(state, "a", "other", now), false); // lần quét sau
}));

test("lịch úp hai giờ cách 10 phút chạy đúng 2 lượt", fresh(async () => {
  getDb().bumps = [{ id: "b", active: true, times: ["08:00", "08:10"] }] as never;
  const fired: string[] = [];
  const start = new Date(2026, 0, 5, 8, 0, 0).getTime();
  for (let i = 0; i < 80; i++) runDueBumps(start + i * 15_000, (_b, slot) => fired.push(slot));
  assert.deepEqual(fired, ["08:00", "08:10"]);
}));

test("lịch úp đã chạy theo dữ liệu cũ (lastSlot) không chạy lại sau khi cập nhật", fresh(async () => {
  const start = new Date(2026, 0, 5, 8, 1, 0);
  getDb().bumps = [{ id: "b", active: true, times: ["08:00"], lastSlot: `${start.toDateString()}|08:00` }] as never;
  runDueBumps(start.getTime(), () => assert.fail("không được chạy lại"));
}));

test("nhắn lại: khách có thể đã nhận thì chỉ gửi lại khi người dùng xác nhận", fresh(async () => {
  zaloInbox();
  const [key] = javis.audience().map((c: { key: string }) => c.key);
  let sends = 0;
  const finish = async (run: { status: string }) => { while (run.status === "running") await new Promise((done) => setTimeout(done, 5)); };
  const deps = (error?: Error) => ({ personalize: async () => "", send: async () => { sends++; if (error) throw error; } });
  const unsure = () => javis.audience().find((c: { key: string }) => c.key === key)?.maybeSentAt;

  await finish(javis.startRun({ keys: [key], template: "chào" }, deps(Object.assign(new Error("mất mạng"), { unsure: true }))));
  assert.ok(unsure());
  assert.throws(() => javis.startRun({ keys: [key], template: "chào" }, deps()), /có thể đã nhận/);
  assert.equal(sends, 1);

  await finish(javis.startRun({ keys: [key], template: "chào", confirmed: true }, deps()));
  assert.equal(sends, 2);
  assert.equal(unsure(), null);
}));

test("Zalo đứt mạng giữa lúc gửi thì lỗi mang dấu chưa rõ; Zalo từ chối thì không", fresh(async () => {
  zaloInbox();
  const failure = async (error: Error) => {
    const io = { replyMessenger: async () => {}, replyFacebook: async () => {}, replyZalo: async () => { throw error; } };
    return sendToItem(getDb().inbox[0], "chào", { io } as never).then(() => null, (e: Error & { unsure?: boolean }) => !!e.unsure);
  };
  assert.equal(await failure(new TypeError("fetch failed", { cause: { code: "UND_ERR_SOCKET" } })), true);
  assert.equal(await failure(new Error("Zalo từ chối")), false);
}));
