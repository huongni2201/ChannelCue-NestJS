// Hồi quy cho đợt review: duyệt bài, quyền gửi/đăng, luật bình luận, Radar, CRM, lịch Page, riêng tư, nghiên cứu.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { initializeStore, getDb, flushDb } from "../dist/backend/infrastructure/store.js";
import { dispatch } from "../dist/backend/modules/social/http/router.js";
import "../dist/backend/modules/social/http/routes/campaigns.js";
import "../dist/backend/modules/social/http/routes/posts.js";
import { listPending, autoTick, setCareMode, canAutoSend, enqueueAgentAction, rejectPending } from "../dist/backend/modules/social/social/customer-care.js";
import { campaignHow } from "../dist/backend/modules/social/social/campaigns.js";
import { normPhones } from "../dist/backend/modules/social/social/leads.js";
import { saveRule, deleteRule } from "../dist/backend/modules/social/social/comment-rules.js";
import { runCommentAction } from "../dist/backend/modules/social/social/comment-actions.js";
import { claimSend } from "../dist/backend/modules/social/social/send-lock.js";
import { runRadar } from "../dist/backend/modules/social/social/marketing-radar.js";
import { addIdeas, updateIdea } from "../dist/backend/modules/social/social/ideas.js";
import { fillCalendar, savePagePlan, pagePlan } from "../dist/backend/modules/social/social/page-plan.js";
import { pickCandidates } from "../dist/backend/modules/video-studio/trend-research.mjs";

const fresh = (fn: () => Promise<void>) => withTestDb(async () => {
  await initializeStore();
  try { await fn(); } finally { await flushDb(); }
});
const target = { accountId: "a1", type: "page" as const, targetId: "p1", targetName: "Page" };

test("nút duyệt: mã có dấu hai chấm bị mã hoá trên URL vẫn tới đúng route", fresh(async () => {
  getDb().posts = [{ id: "p1", status: "review", content: "x", targets: [] }];
  const server = createServer((req, res) => {
    const url = new URL(req.url!, "http://x");
    if (!dispatch(req, res, url.pathname, url)) res.writeHead(404).end();
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  try {
    const { port } = server.address() as { port: number };
    const res = await fetch(`http://127.0.0.1:${port}/api/duyet/${encodeURIComponent("po:p1")}/bo`, { method: "POST" });
    assert.equal(res.status, 200);
    assert.equal(getDb().posts[0].status, "draft");
  } finally { server.close(); }
}));

test("màn duyệt trả đủ nội dung, không cắt", fresh(async () => {
  const long = "x".repeat(400);
  getDb().posts = [{ id: "p1", status: "review", content: long, targets: [] }];
  getDb().outreach = { items: [{ id: "o1", status: "draft", text: long }] };
  enqueueAgentAction("campaign_comment", { text: long });
  enqueueAgentAction("reply_message", { text: long });
  assert.deepEqual(listPending().map((x) => (x.text as string).length), [400, 400, 400, 400]);
}));

test("tắt tự động gửi thì tin chăm khách không vào hàng gửi", fresh(async () => {
  setCareMode("tu-dong");
  getDb().outreach = { settings: { autoSend: false }, items: [{ id: "o1", status: "draft", text: "chào", profileUrl: "https://www.facebook.com/profile.php?id=100000000000001" }] };
  assert.deepEqual((await autoTick()).done, []);
  assert.equal(getDb().outreach.items[0].status, "draft");
  assert.equal(canAutoSend("send_outreach", { ids: ["o1"] }), false);
}));

test("chế độ người chăm sóc: chiến dịch không tự đăng", fresh(async () => {
  setCareMode("tay");
  assert.equal(campaignHow({ dryRun: false, autoApprove: true }), "queue");
  assert.equal(campaignHow({ dryRun: true }), "dry");
}));

test("số điện thoại có dấu cách, chấm, gạch vẫn nhận ra", () => {
  assert.deepEqual(normPhones("gọi 090 000 0000 hoặc 0912.345.678, +84 98-765-4321"), ["0900000000", "0912345678", "0987654321"]);
});

const payload = { itemId: "i1", ruleId: "r", accountId: "a1", actAs: "", reply: "cũ", dm: "", hide: false, phones: [] as string[], dryRun: false };
function seedComment() {
  getDb().accounts = [{ id: "a1", platform: "facebook" }];
  getDb().inbox = [{ id: "i1", key: "k1", status: "new", url: "https://facebook.com/p/1", author: "B", text: "giá" }];
}

test("luật đã xoá hoặc tắt: tác vụ đang chờ không gửi", fresh(async () => {
  seedComment();
  const rule = saveRule({ accountId: "a1", keywords: ["giá"], replies: ["cũ"], mode: "live" });
  deleteRule(rule.id);
  let sent = 0;
  const count = async () => { sent++; return { ok: true }; };
  await runCommentAction({ ...payload, ruleId: rule.id }, { hide: count, reply: count, dm: count });
  assert.equal(sent, 0);
  assert.equal(getDb().inbox[0].status, "new");
}));

test("không giữ được quyền gửi thì không ghi là đã trả lời", fresh(async () => {
  seedComment();
  const rule = saveRule({ accountId: "a1", keywords: ["giá"], replies: ["cũ"], mode: "live" });
  const release = claimSend("i1");
  try {
    const count = async () => ({ ok: true });
    const steps = await runCommentAction({ ...payload, ruleId: rule.id }, { hide: count, reply: count, dm: count });
    assert.deepEqual(steps.map((s) => s.status), ["failed"]);
    assert.equal(getDb().inbox[0].status, "new");
  } finally { release?.(); }
}));

test("Radar xử lý hết bình luận theo lô 40, tên và SĐT khách không gửi cho AI", fresh(async () => {
  getDb().accounts = [{ id: "a1", platform: "facebook" }];
  const comments = Array.from({ length: 60 }, (_, i) => ({ author: "Nguyễn Lan", text: `hỏi giá ${i} 0912345678`, link: `c${i}` }));
  const radar = { id: "rd", accountId: "a1", product: "áo", sources: [], posts: [{ url: "u", title: "t" }], seen: {}, minScore: 1 };
  const prompts: string[] = [];
  await runRadar(radar, {
    readPostComments: async () => comments,
    ask: async (messages: { content: string }[]) => {
      prompts.push(messages[1].content);
      return { text: JSON.stringify({ items: messages[1].content.split("\n").map((_, i) => ({ i: i + 1, score: 90 })) }) };
    },
  });
  assert.equal(getDb().leads.length, 60);
  assert.equal(prompts.length, 2);
  assert.doesNotMatch(prompts.join(), /Nguyễn Lan|0912345678/);
  assert.equal(getDb().leads[0].phone, "0912345678");
}));

async function seedPlan() {
  getDb().accounts = [{ id: "a1", platform: "facebook" }];
  getDb().posts = [];
  for (let i = 0; i < 8; i++) {
    const [made] = addIdeas([{ title: `ý${i}`, angle: "", why: "", category: "huu-ich", sources: [{ kind: "question", ref: "q", text: "đổi trả 77 ngày, gọi 0912345678" }] }]).added;
    updateIdea(made.id, { status: "picked" });
  }
  savePagePlan({ enabled: true, target });
}
const now = new Date("2026-12-01T08:00:00");

test("tắt lập lịch khi AI đang viết thì dừng, không tạo bài", fresh(async () => {
  await seedPlan();
  const r = await fillCalendar(now, { ask: async () => { pagePlan().enabled = false; return { text: "bài", provider: "chatgpt" as const }; } });
  assert.equal(r.created, 0);
  assert.equal(getDb().posts.length, 0);
}));

test("nguồn của ý tưởng được đưa vào yêu cầu viết bài (đã che SĐT); bài bị bỏ qua nhường lại ngày", fresh(async () => {
  await seedPlan();
  let prompt = "";
  const ask = async (p: string) => { prompt = p; return { text: "bài", provider: "chatgpt" as const }; };
  await fillCalendar(now, { ask });
  assert.match(prompt, /77 ngày/);
  assert.doesNotMatch(prompt, /0912345678/);
  await rejectPending(`po:${getDb().posts[0].id}`);
  assert.equal((await fillCalendar(now, { ask })).created, 1);
}));

test("chọn video nghiên cứu theo nền tảng, độ dài, thời gian", () => {
  const videos = [
    { id: "a", nen: "youtube", giay: 400, ngay: Date.parse("2020-01-01"), xem: 900, xemGio: 1, thich: 0 },
    { id: "b", nen: "tiktok", giay: 30, ngay: Date.now(), xem: 100, xemGio: 50, thich: 0 },
  ];
  assert.deepEqual(pickCandidates(videos, { nen: ["tiktok"], doDai: "ngan", huong: "trend", khung: 7 }).map((v) => v.id), ["b"]);
});

const approveOverHttp = async (postId: string, body?: unknown) => {
  const server = createServer((req, res) => {
    const url = new URL(req.url!, "http://x");
    if (!dispatch(req, res, url.pathname, url)) res.writeHead(404).end();
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  try {
    const { port } = server.address() as { port: number };
    const res = await fetch(`http://127.0.0.1:${port}/api/posts/${postId}/approve`, { method: "POST", body: body ? JSON.stringify(body) : undefined });
    return res.status;
  } finally { server.close(); }
};

test("duyệt ở màn soạn bài lưu luôn nội dung vừa sửa; bài ý tưởng duyệt muộn dời sang khung giờ trống", fresh(async () => {
  getDb().accounts = [{ id: "a1", platform: "facebook" }] as never;
  getDb().posts = [{ id: "p1", kind: "post", status: "review", source: "idea", content: "cũ", targets: [target], scheduledAt: "2020-01-01T00:00:00.000Z" }];
  assert.equal(await approveOverHttp("p1", { content: "mới", targets: [target], status: "draft", scheduledAt: "2020-01-01T00:00:00.000Z" }), 200);
  const post = getDb().posts[0];
  assert.equal(post.content, "mới");
  assert.equal(post.status, "scheduled");
  const at = new Date(post.scheduledAt);
  assert.ok(at.getTime() > Date.now());
  assert.equal(at.getMinutes(), 0, "phải rơi vào khung giờ đẹp, không phải sau 60 giây");
}));

test("duyệt với nội dung không hợp lệ thì bài vẫn chờ duyệt", fresh(async () => {
  getDb().accounts = [{ id: "a1", platform: "facebook" }] as never;
  getDb().posts = [{ id: "p1", kind: "post", status: "review", content: "cũ", targets: [target] }];
  assert.notEqual(await approveOverHttp("p1", { content: "", targets: [target] }), 200);
  assert.equal(getDb().posts[0].status, "review");
}));
