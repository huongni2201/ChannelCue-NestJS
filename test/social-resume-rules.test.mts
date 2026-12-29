// Viết lại bài, dựng lại Lab, xuất CSV, xin vào nhóm, lượt xem chưa đo, tắt chiến dịch.
import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { withTestDb } from "./helpers/db.mts";

const dataDir = path.join(os.tmpdir(), `cc-resume-rules-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import("../dist/backend/infrastructure/store.js");
const { rewriteMany } = await import("../dist/backend/modules/social/ai/webchat/rewrite.js");
const lab = await import("../dist/backend/modules/social/ai/lab.js");
const { leadsCsv } = await import("../dist/backend/modules/social/social/leads.js");
const { recover } = await import("../dist/backend/modules/social/queue/boot.js");
const { runCampaign } = await import("../dist/backend/modules/social/social/campaigns.js");

const fresh = (fn: () => Promise<void>) => withTestDb(async () => {
  await store.initializeStore();
  try { await fn(); } finally { await store.flushDb(); }
});

test("bản viết lại nào cũng giống: dùng bản ít giống nhất, không trả về lỗi", async () => {
  const out = await rewriteMany([{ key: "a", text: "Sổ tay bìa xanh bền đẹp" }, { key: "b", text: "Sổ tay bìa xanh bền đẹp" }], { ask: async () => "Mời bạn ghé xem cuốn sổ mới về hôm nay" });
  assert.deepEqual(out.map((o) => o.ok), [true, true]);
  assert.ok(out[1].ok && out[1].note);
});

test("Lab: dựng lại sau lỗi không tạo lại cảnh đã có", fresh(async () => {
  const db = store.getDb() as Record<string, any>;
  db.lab = { research: [], videos: [{ id: "lv_1", remake: { shots: [{ prompt: "a" }, { prompt: "b" }] } }] };
  mkdirSync(path.join(dataDir, "lab", "lv_1"), { recursive: true });
  let calls = 0, broken = true;
  const media = async () => { calls++; if (broken && calls === 2) throw new Error("hỏng cảnh 2"); return { buf: Buffer.from("clip"), type: "video/mp4", provider: "x" }; };
  const settle = async () => { for (let i = 0; i < 500 && db.lab.videos[0].render.status === "running"; i++) await new Promise((done) => setTimeout(done, 20)); };
  lab.renderRemake("lv_1", media as never); await settle();
  assert.equal(db.lab.videos[0].render.error, "hỏng cảnh 2");
  broken = false; calls = 0;
  lab.renderRemake("lv_1", media as never); await settle();
  assert.equal(calls, 1);
}));

test("CSV lead đủ mọi dòng, không cắt theo màn hình", fresh(async () => {
  store.getDb().leads = Array.from({ length: 500 }, (_, i) => ({ id: `l${i}`, author: `A${i}`, phones: [], text: "x" })) as never;
  assert.equal(leadsCsv().split("\r\n").length, 501);
}));

test("khởi động lại: việc dở của Lab, Studio và nhóm đang xin vào được đóng lại", fresh(async () => {
  const db = store.getDb() as Record<string, any>;
  db.lab = { research: [{ id: "r", status: "running" }], videos: [{ id: "v", status: "done", render: { status: "running" } }] };
  db.studio = [{ id: "s", status: "queued" }];
  db.groupScans = [{ kind: "search", items: [{ id: "g", joinState: "queued" }] }];
  recover();
  assert.deepEqual([db.lab.research[0].status, db.lab.videos[0].render.status, db.studio[0].status, db.groupScans[0].items[0].joinState], ["error", "error", "error", "failed"]);
}));

test("tắt chiến dịch giữa lượt: không bình luận thêm", fresh(async () => {
  const db = store.getDb() as Record<string, any>;
  db.settings.careMode = "automatic";
  db.accounts = [{ id: "a", platform: "facebook", cookies: {} }];
  const c = { id: "c", name: "c", accountId: "a", active: true, autoApprove: true, keywords: [], groups: [{ id: "g", name: "g" }], actAs: [], comments: ["chào"], images: [], imageRate: 0, dailyLimit: 10 };
  let posted = 0;
  await runCampaign(c, {
    readGroupFeed: async () => [{ url: "u1", text: "a" }, { url: "u2", text: "b" }],
    engagePost: async () => { posted++; c.active = false; },
    jitter: async () => {},
  } as never);
  assert.equal(posted, 1);
}));

test("đổi tài khoản và nội dung giữa lượt quét: lượt cũ không bình luận", fresh(async () => {
  const db = store.getDb() as Record<string, any>;
  db.settings.careMode = "automatic";
  db.accounts = [{ id: "a", platform: "facebook", cookies: {} }, { id: "b", platform: "facebook", cookies: {} }];
  const c = { id: "c", name: "c", accountId: "a", active: true, autoApprove: true, keywords: [], groups: [{ id: "g", name: "g" }], actAs: [""], comments: ["của A"], images: [], imageRate: 0, dailyLimit: 10 };
  let posted = 0;
  await runCampaign(c, {
    readGroupFeed: async () => { Object.assign(c, { accountId: "b", comments: ["của B"] }); return [{ url: "u1", text: "a" }]; },
    engagePost: async () => { posted++; },
    jitter: async () => {},
  } as never);
  assert.equal(posted, 0);
}));
