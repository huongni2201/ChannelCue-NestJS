// Gán Page cho lĩnh vực: không đường nào của Social đăng được sang Page của lĩnh vực khác.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { startMainServer } from "./helpers/main-server.mts";

// Cấu hình Kênh Chat giả, để không đọc config.json thật của checkout.
const chatDir = mkdtempSync(path.join(os.tmpdir(), "cc-page-fields-"));
process.env.CHAT_HUB_DATA = chatDir;
writeFileSync(path.join(chatDir, "config.json"), JSON.stringify({ facebook: { pages: [{ id: "104", name: "Page nối bot", token: "token-gia" }] } }));
after(() => rmSync(chatDir, { recursive: true, force: true }));

const { flushDb, getDb, initializeStore, saveDb } = await import("../dist/backend/infrastructure/store.js");
const { addField, currentFieldId, deleteField, listFields, pageFieldId, runInField, updateField } = await import("../dist/backend/infrastructure/fields.js");
const { assignPage, createField, knownPages, targetsProblem } = await import("../dist/backend/modules/social/social/page-fields.js");
const { approvePost, createPost, updatePost } = await import("../dist/backend/modules/social/social/posts.js");
const { publishPost, io } = await import("../dist/backend/modules/social/social/publisher.js");
const { queuePostImages } = await import("../dist/backend/modules/social/social/post-images.js");
const { syncSheetRows } = await import("../dist/backend/modules/social/social/sheet-posts.js");
const { createEvergreenSlot, evergreenTick } = await import("../dist/backend/modules/social/social/evergreen.js");
const { savePagePlan, pagePlan } = await import("../dist/backend/modules/social/social/page-plan.js");
const { addIdeas } = await import("../dist/backend/modules/social/social/ideas.js");
const { createReviewedPost } = await import("../dist/backend/modules/content-review/post-handoff.js");

const IDS = { p1: "101", p2: "102", p3: "103" } as const;
const page = (name: keyof typeof IDS) => ({ accountId: "a1", type: "page", targetId: IDS[name], targetName: name });
const group = (extra: { actAs?: string } = {}) => ({ accountId: "a1", type: "group", targetId: "900", targetName: "Nhóm", ...extra });
const posts = (): any[] => getDb().posts || [];
const WRONG = /Page "p1" thuộc lĩnh vực Du lịch, bài này thuộc Thời trang\./;

const account = () => ({
  id: "a1", platform: "facebook", label: "Nick",
  pagesCache: { profile: { id: "1", name: "Nick" }, pages: [{ id: IDS.p1, name: "p1" }, { id: IDS.p2, name: "p2" }] },
  groupsCache: { groups: [] },
}) as any;

/** `p1` của Du lịch, `p2` của Thời trang, `p3` xuất hiện sau nên chưa gán. */
async function seed() {
  await initializeStore();
  getDb().accounts.push(account());
  const { id: fashion } = createField("Thời trang");
  assignPage(IDS.p2, fashion);
  getDb().accounts[0].pagesCache!.pages.push({ id: IDS.p3, name: "p3" });
  return fashion;
}

const pageTest = (name: string, fn: () => Promise<void>) => test(name, withTestDb(async () => {
  try { await fn(); } finally { await flushDb(); }
}));

pageTest("Page đang có vào mặc định, Page xuất hiện sau thì chưa gán", async () => {
  await initializeStore();
  getDb().accounts.push(account());
  getDb().posts = [{ id: "cu", status: "draft", targets: [{ accountId: "a1", type: "page", targetId: "105", targetName: "Page trong bài cũ" }, group({ actAs: "106" })] }];
  assert.ok(!knownPages().some((p) => "token" in p), "không trả token ra ngoài");
  const { id: fashion } = createField("Thời trang");
  for (const id of [IDS.p1, IDS.p2, "104", "105", "106"]) assert.equal(pageFieldId(id), "default", id);
  getDb().accounts[0].pagesCache!.pages.push({ id: IDS.p3, name: "p3" });
  createField("Mỹ phẩm");
  assert.equal(pageFieldId(IDS.p3), null, "lần tạo sau không tự gán");
  assert.equal(pageFieldId("constructor"), null);
  assert.deepEqual(knownPages().find((p) => p.id === "104"), { id: "104", name: "Page nối bot", fieldId: "default" });
  assert.throws(() => assignPage("999", fashion), /Không tìm thấy Page/);
  assert.throws(() => assignPage(IDS.p3, "khong-co"), /không còn/);
  assert.throws(() => createField("Thời trang"), /trùng tên/);
});

pageTest("tạo, sửa, duyệt không sang được Page của lĩnh vực khác", async () => {
  const fashion = await seed();
  const toP1 = { content: "Áo mới", targets: [page("p1")] };
  await assert.rejects(async () => runInField(fashion, () => createPost(toP1)), WRONG);
  const post = runInField(fashion, () => createPost({ ...toP1, targets: [page("p2")], status: "review" }));
  assert.equal(post.fieldId, fashion);
  assert.throws(() => updatePost(post.id, { targets: [page("p1")] }), WRONG);   // sửa, ngoài ALS
  await assert.rejects(approvePost(post.id, { targets: [page("p1")] }), WRONG);  // duyệt
  assert.throws(() => runInField(fashion, () => createPost({ ...toP1, targets: [group({ actAs: IDS.p1 })] })), WRONG);
  assert.ok(runInField(fashion, () => createPost({ ...toP1, targets: [group()] })));   // nhóm thường
  assert.throws(() => createPost({ ...toP1, targets: [page("p3")] }), /Page "p3" chưa gán lĩnh vực\. Gán ở Hồ sơ doanh nghiệp\./);
  assert.equal(createPost({ ...toP1, fieldId: fashion }).fieldId, undefined, "không nhận fieldId từ ngoài");
  assert.equal(updatePost(post.id, { content: "Áo mới hơn", fieldId: "default" }).fieldId, fashion);
  assert.throws(() => assignPage(IDS.p2, "default"), /Page còn 1 bài chờ đăng\. Đăng hoặc xoá xong rồi đổi\./);
  assert.equal(targetsProblem([{ type: "profile", targetId: "" }, group()], fashion), "");
});

pageTest("trước khi đăng vẫn kiểm: không mở trình duyệt, lượt đăng chạy đúng lĩnh vực của bài", async () => {
  const fashion = await seed();
  const real = { ...io };
  const opened: [string, string][] = [];
  io.createPost = (async (_a: unknown, where: { targetId: string }) => { opened.push([where.targetId, currentFieldId()]); return { ok: true, pending: false, url: "" }; }) as typeof io.createPost;
  io.jitter = async () => {};
  try {
    const push = (id: string, target: keyof typeof IDS, fieldId?: string) =>
      posts().push({ id, status: "scheduled", content: "x", targets: [page(target)], ...(fieldId ? { fieldId } : {}) });
    getDb().posts = [];
    push("sai", "p1", fashion);
    const bad = await publishPost("sai");
    assert.equal(opened.length, 0);
    assert.match(bad.results![`a1:page:${IDS.p1}`].error!, WRONG);
    push("thoi-trang", "p2", fashion);
    push("du-lich", "p1");
    await publishPost("thoi-trang");
    await runInField(fashion, () => publishPost("du-lich")); // hàng đợi thừa hưởng lĩnh vực của request khác
    assert.deepEqual(opened, [[IDS.p2, fashion], [IDS.p1, "default"]]);
  } finally {
    Object.assign(io, real);
  }
});

pageTest("ảnh AI vẽ trong lĩnh vực của bài", async () => {
  const fashion = await seed();
  const post = runInField(fashion, () => createPost({ content: "Áo", targets: [page("p2")], status: "review" }));
  const seen: string[] = [];
  const make = (async () => { seen.push(currentFieldId()); return { buf: Buffer.from("anh"), type: "image/png", provider: "chatgpt" }; }) as never;
  await queuePostImages(post.id, 1, make);
  assert.deepEqual(seen, [fashion]);
  assert.equal(posts().find((p) => p.id === post.id).media.length, 1);
});

pageTest("Sheet: lĩnh vực theo Page đầu tiên trong dòng", async () => {
  const fashion = await seed();
  const now = Date.UTC(2026, 11, 24);
  const row = (rev: string, targets: string[]) => ({ id: "r1", status: "approved", rev, at: "28/12/2026 19:00", content: "Chào", targets, files: [] });
  await syncSheetRows([row("v1", ["Trang · p2"])], now);
  assert.equal(posts()[0].fieldId, fashion);
  await syncSheetRows([row("v2", ["Trang · p1"])], now);
  assert.equal(posts().length, 1);
  assert.equal(posts()[0].fieldId, undefined);
  assert.equal(posts()[0].targets[0].targetId, IDS.p1);
  const mixed = await syncSheetRows([row("v3", ["Trang · p1", "Trang · p2"])], now);
  assert.match(mixed.rows[0].result, /Page "p2" thuộc lĩnh vực Thời trang, bài này thuộc Du lịch/);
  const unassigned = await syncSheetRows([{ ...row("v1", ["Trang · p3"]), id: "r2" }], now);
  assert.match(unassigned.rows[0].result, /chưa gán lĩnh vực/);
});

pageTest("đăng lại chỉ lấy bài cùng lĩnh vực với Page của khung giờ", async () => {
  const fashion = await seed();
  const now = new Date();
  getDb().posts = [{ id: "goc", status: "published", evergreen: true, content: "Áo", fieldId: fashion, targets: [], publishedAt: new Date(now.getTime() - 60 * 86_400_000).toISOString() }];
  const slot = (name: keyof typeof IDS) => createEvergreenSlot({ target: page(name), hours: [now.getHours()] });
  assert.throws(() => slot("p3"), /chưa gán lĩnh vực/);
  slot("p1");
  assert.equal(await evergreenTick(now), 0);
  slot("p2");
  assert.equal(await evergreenTick(now), 1);
  assert.equal(posts()[1].fieldId, fashion);
  assert.equal(posts()[1].targets[0].targetId, IDS.p2);
});

pageTest("bài đã đăng vẫn lưu được sau khi Page đổi lĩnh vực", async () => {
  const fashion = await seed();
  const post = runInField(fashion, () => createPost({ content: "Áo", targets: [page("p2")], status: "published" }));
  assignPage(IDS.p2, "default");
  assert.equal(updatePost(post.id, { evergreen: true }).fieldId, fashion);
  assert.throws(() => updatePost(post.id, { status: "draft" }), /Du lịch/);
});

pageTest("lịch Page: không nhận Page lĩnh vực khác, Page đang trong lịch không đổi được", async () => {
  const fashion = await seed();
  const target = (name: keyof typeof IDS) => ({ accountId: "a1", targetId: IDS[name], targetName: name });
  assert.throws(() => savePagePlan({ enabled: true, target: target("p2") }), /thuộc lĩnh vực Thời trang/);
  assert.equal(pagePlan().target, null);
  savePagePlan({ enabled: false, target: target("p1") });
  assert.throws(() => assignPage(IDS.p1, fashion), /Page đang dùng trong Lịch đăng Page của Du lịch\. Chọn Page khác ở đó trước\./);
  updateField("default", { name: "Tour" });
  assert.throws(() => assignPage(IDS.p1, fashion), /của Tour\./);
  assignPage(IDS.p1, "default"); // gán lại đúng lĩnh vực đang có thì không chặn
});

pageTest("bài từ hội đồng theo lĩnh vực của ý, không theo request đã chạy lượt nền", async () => {
  const fashion = await seed();
  savePagePlan({ target: { accountId: "a1", targetId: IDS.p1, targetName: "p1" }, images: 0 });
  const [idea] = addIdeas([{ title: "Tour", angle: "", why: "", category: "huu-ich", sources: [{ kind: "question", ref: "q", text: "t" }] }]).added;
  const session = { id: "s1", source: { kind: "idea", ref: idea.id }, snapshot: { contentType: "photo", channels: ["facebook"] } } as never;
  const post = await runInField(fashion, () => createReviewedPost(session, "Tour Hà Giang"));
  assert.equal(post.fieldId, undefined);
  assert.equal(post.targets![0].targetId, IDS.p1);
});

pageTest("một lĩnh vực: Page nào cũng đăng được, bài không có fieldId", async () => {
  await initializeStore();
  getDb().accounts.push(account());
  const post = createPost({ content: "Chào", targets: [page("p3"), group({ actAs: "999" })] });
  assert.ok(!("fieldId" in post));
  assert.ok(!("fieldId" in updatePost(post.id, { content: "Chào bạn" })));
});

pageTest("còn Page, bài hoặc ý ở hội đồng thì không xoá được lĩnh vực", async () => {
  const fashion = await seed();
  await assert.rejects(deleteField(fashion), /1 Page/);
  assignPage(IDS.p2, "default");
  getDb().posts = [{ id: "b", status: "published", fieldId: fashion }];
  getDb().ideas = [{ id: "y", status: "picked", reviewSessionId: "s1", fieldId: fashion }];
  await assert.rejects(deleteField(fashion), (error: Error) => /1 bài/.test(error.message) && /1 ý ở hội đồng/.test(error.message));
  getDb().posts = [];
  getDb().ideas = [];
  await deleteField(fashion);
  assert.deepEqual(listFields().map((f) => f.id), ["default"]);
  assert.equal(addField("Mỹ phẩm").name, "Mỹ phẩm");
});

test("server: danh sách Page và gán Page qua /api/fields", withTestDb(async () => {
  await initializeStore();
  getDb().accounts.push(account());
  saveDb();
  await flushDb();
  const server = await startMainServer();
  try {
    const send = async (method: string, url: string, body?: unknown) => {
      const res = await fetch(server.base + url, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: res.status, body: await res.json() as any };
    };
    const added = await send("POST", "/api/fields", { name: "Thời trang" });
    assert.equal((await send("PATCH", `/api/fields/pages/${IDS.p2}`, { fieldId: added.body.id })).status, 200);
    assert.equal((await send("PATCH", `/api/fields/pages/${IDS.p2}`, { fieldId: "khong-co" })).status, 400);
    assert.equal((await send("PATCH", "/api/fields/pages/999", { fieldId: added.body.id })).status, 400);
    assert.deepEqual((await send("GET", "/api/fields")).body.pages, [
      { id: IDS.p1, name: "p1", fieldId: "default" }, { id: IDS.p2, name: "p2", fieldId: added.body.id },
    ]);
  } finally { await server.close(); }
}));
