// Ý tưởng, đối thủ và lịch đăng Page tách theo lĩnh vực; việc chạy nền lấy lĩnh vực từ bản ghi.
import "./helpers/env.mts";   // phải đứng đầu: thư mục dữ liệu được chốt khi nạp dist
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { flushDb, getDb, initializeStore } from "../dist/backend/infrastructure/store.js";
import { deleteField, runInField, updateField } from "../dist/backend/infrastructure/fields.js";
import { assignPage, createField } from "../dist/backend/modules/social/social/page-fields.js";
import { addIdeas, findIdea, listIdeas, updateIdea } from "../dist/backend/modules/social/social/ideas.js";
import { collectSignals, generateIdeas, ideaSettings, ideasTick, saveIdeaSettings } from "../dist/backend/modules/social/social/idea-generator.js";
import { addCompetitor, listCompetitors } from "../dist/backend/modules/social/social/competitors.js";
import { fillCalendar, pagePlan, pagePlanTick, savePagePlan } from "../dist/backend/modules/social/social/page-plan.js";
import { createReviewedPost, openIdeaSession, postHandoff } from "../dist/backend/modules/content-review/post-handoff.js";
import { applyAction, type ReviewDeps } from "../dist/backend/modules/content-review/engine.js";
import * as reviews from "../dist/backend/modules/content-review/store.js";
import { withTestDb } from "./helpers/db.mts";

const { ConfigStore } = await import("../dist/backend/modules/chat-hub/config.mjs");
const { bindBusinessProfile, bindTourPrices, unbindBusinessProfile, updateBusinessBrand } = await import("../dist/backend/modules/chat-hub/public-api.mjs");

const TRAVEL = { name: "Biển Xanh", industry: "du lịch", searchKeywords: [], competitors: [] };
const FASHION = { name: "Mặc Đẹp", industry: "thời trang", searchKeywords: [], competitors: [] };
const now = new Date("2026-12-01T08:00:00");
const target = (targetId: string) => ({ accountId: "a1", type: "page" as const, targetId, targetName: targetId });
const posts = (): any[] => getDb().posts || [];
const reply = (text = "Nội dung bài viết thử") => ({ text, provider: "chatgpt" as const });

const idea = (title: string) => ({
  title, angle: "", why: "", category: "huu-ich" as const,
  sources: [{ kind: "question" as const, ref: "q", text: "hỏi" }],
});
const picked = (title: string) => {
  const [made] = addIdeas([idea(title)]).added;
  updateIdea(made.id, { status: "picked" });
  return made;
};

/** Hai lĩnh vực, mỗi bên một Page: `p1` du lịch, `p2` thời trang. */
const fresh = (fn: (fashion: string) => Promise<void>) => withTestDb(async () => {
  await initializeStore();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cc-field-ideas-"));
  const config = new ConfigStore(path.join(dir, "config.json"), {});
  config.patch({ businessProfile: TRAVEL, businessProfileDraft: null, businessProfileVersion: 1 });
  bindBusinessProfile(config);
  const db = getDb();
  db.accounts = [{ id: "a1", platform: "facebook", pagesCache: { pages: [{ id: "101", name: "p1" }, { id: "102", name: "p2" }] } }];
  db.posts = [];
  const { id: fashion } = createField("Thời trang");
  assignPage("102", fashion);
  runInField(fashion, () => updateBusinessBrand(FASHION));
  try { await fn(fashion); }
  finally {
    unbindBusinessProfile(config);
    await flushDb();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const enablePlan = (pageId: string) => savePagePlan({ enabled: true, target: target(pageId), images: 0 });

test("ý của hai lĩnh vực tách nhau, trùng tiêu đề vẫn nhận", fresh(async (fashion) => {
  assert.equal(addIdeas([idea("Mẹo xếp vali")]).added.length, 1);
  assert.equal(runInField(fashion, () => addIdeas([idea("Mẹo xếp vali")])).added.length, 1);
  assert.equal(listIdeas().length, 1);
  const [theirs] = runInField(fashion, () => listIdeas());
  assert.equal(theirs.fieldId, fashion);
  assert.ok(!("fieldId" in listIdeas()[0]), "mặc định không ghi fieldId");
  assert.equal(findIdea(theirs.id), theirs);
  assert.equal(updateIdea(theirs.id, { status: "picked" }).status, "picked");
}));

test("300 ý du lịch mới không đẩy mất ý thời trang", fresh(async (fashion) => {
  runInField(fashion, () => addIdeas([idea("áo dài")]));
  addIdeas(Array.from({ length: 301 }, (_, i) => idea(`ý${i}`)));
  assert.equal(listIdeas().length, 300);
  assert.equal(runInField(fashion, () => listIdeas()).length, 1);
}));

test("câu hỏi của khách chỉ thành tín hiệu ở mặc định", fresh(async (fashion) => {
  getDb().inbox = [{ id: "m1", text: "Tour giá bao nhiêu?", createdAt: new Date().toISOString() }];
  const questions = async (f: string) => (await runInField(f, () => collectSignals())).filter((s) => s.kind === "question").length;
  assert.equal(await questions("default"), 1);
  assert.equal(await questions(fashion), 0);
}));

test("đối thủ tách theo lĩnh vực; cùng link theo dõi được ở cả hai", fresh(async (fashion) => {
  const input = { url: "https://facebook.com/doithu", accountId: "a1" };
  addCompetitor(input);
  runInField(fashion, () => addCompetitor(input));
  assert.throws(() => addCompetitor(input), /đã có trong danh sách/);
  assert.equal(listCompetitors().length, 1);
  assert.equal(runInField(fashion, () => listCompetitors())[0].fieldId, fashion);
}));

test("ý tưởng tự tạo cho từng lĩnh vực đang bật; một bên lỗi bên kia vẫn chạy", fresh(async (fashion) => {
  saveIdeaSettings({ enabled: true });
  runInField(fashion, () => saveIdeaSettings({ enabled: true }));
  const made = '[{"title":"Váy linen","angle":"","why":"","category":"huu-ich","sources":[],"trend":{"text":"t","link":"https://a.vn/x"}}]';
  await ideasTick(Date.now(), { ask: async (prompt: string) => { if (prompt.includes("Biển Xanh")) throw new Error("hỏng"); return reply(made); } });
  assert.equal(listIdeas().length, 0);
  assert.equal(ideaSettings().lastError, "hỏng");
  assert.equal(runInField(fashion, () => listIdeas()).length, 1);
  assert.equal(runInField(fashion, ideaSettings).lastError, "");
}));

test("xoá lĩnh vực giữa lúc AI đang nghĩ ý thì không để lại ý mồ côi", fresh(async () => {
  const { id } = createField("Mỹ phẩm");
  const made = '[{"title":"Son","angle":"","why":"","category":"huu-ich","sources":[],"trend":{"text":"t","link":"https://a.vn/x"}}]';
  await assert.rejects(runInField(id, () => generateIdeas({ ask: async () => { await deleteField(id); return reply(made); } })), /không còn/);
  assert.equal((getDb().ideas || []).length, 0);
}));

test("lịch chạy nền viết đúng lĩnh vực", fresh(async (fashion) => {
  enablePlan("101");
  picked("ý du lịch");
  runInField(fashion, () => { enablePlan("102"); picked("ý thời trang"); });
  const prompts: string[] = [];
  await pagePlanTick(now, { ask: async (prompt: string) => { prompts.push(prompt); return reply(); } });
  const theirs = prompts.find((p) => p.includes("ý thời trang"))!;
  assert.ok(theirs.includes("Mặc Đẹp"));
  assert.ok(!theirs.includes("Biển Xanh"));
  assert.deepEqual(posts().map((p) => [p.targets[0].targetId, p.fieldId]), [["101", undefined], ["102", fashion]]);
}));

test("mỗi lĩnh vực một lịch Page, từ chối Page của lĩnh vực khác", fresh(async (fashion) => {
  enablePlan("101");
  assert.equal(runInField(fashion, pagePlan).target, null);
  assert.throws(() => runInField(fashion, () => enablePlan("101")), /thuộc lĩnh vực Du lịch/);
  runInField(fashion, () => enablePlan("102"));
  assert.equal(pagePlan().target!.targetId, "101");
}));

test("gỡ Page khỏi lịch thì chuyển lĩnh vực được, lĩnh vực đó xoá được", fresh(async (fashion) => {
  runInField(fashion, () => enablePlan("102"));
  assert.throws(() => assignPage("102", "default"), /Lịch đăng Page của Thời trang/);
  runInField(fashion, () => savePagePlan({ enabled: false, target: null }));
  assignPage("102", "default");
  await deleteField(fashion);
}));

test("đổi lĩnh vực khi AI đang viết, bài vẫn thuộc lĩnh vực lúc bấm", fresh(async (fashion) => {
  runInField(fashion, () => { enablePlan("102"); picked("ý thời trang"); });
  let release = () => {};
  let asked = () => {};
  const started = new Promise<void>((done) => { asked = done; });
  const filling = runInField(fashion, () => fillCalendar(now, { ask: async () => { asked(); await new Promise<void>((done) => { release = done; }); return reply(); } }));
  await started;
  // Đang viết thì lượt của lĩnh vực khác không bị chặn.
  enablePlan("101");
  picked("ý du lịch");
  assert.equal((await fillCalendar(now, { ask: async () => reply() })).created, 1);
  release();
  assert.equal((await filling).created, 1);
  assert.equal(posts().find((p) => p.targets[0].targetId === "102").fieldId, fashion);
}));

test("lịch du lịch lỗi thì lịch thời trang vẫn chạy", fresh(async (fashion) => {
  enablePlan("101");
  picked("ý du lịch");
  runInField(fashion, () => { enablePlan("102"); picked("ý thời trang"); });
  await pagePlanTick(now, { ask: async (prompt: string) => { if (prompt.includes("ý du lịch")) throw new Error("hỏng"); return reply(); } });
  assert.equal(pagePlan().lastError, "hỏng");
  assert.deepEqual(posts().map((p) => p.targets[0].targetId), ["102"]);
}));

test("chốt phiên hội đồng khi đang ở lĩnh vực khác vẫn theo lĩnh vực của ý", fresh(async (fashion) => {
  savePagePlan({ enabled: false, target: target("101"), images: 0 });
  const mine = picked("Hà Giang");
  updateIdea(mine.id, { reviewSessionId: "s1" });
  updateField(fashion, { brief: "Chỉ bán đồ nữ" });
  const session: any = { id: "s1", source: { kind: "idea", ref: mine.id }, snapshot: { title: mine.title, angle: "", sources: [], target: "a1:page:101" } };
  const post = await runInField(fashion, () => createReviewedPost(session, "Tour Hà Giang"));
  assert.equal(post.targets![0].targetId, "101");
  assert.ok(!("fieldId" in post));
  assert.equal(findIdea(mine.id)!.status, "used");
}));

test("hội đồng chạy theo lĩnh vực của ý, không theo lĩnh vực đang chọn", fresh(async (fashion) => {
  const unbind = bindTourPrices(() => "Hà Giang: 3N2Đ, giá 3.990.000đ/khách");
  try {
    savePagePlan({ enabled: false, target: target("101"), images: 0 });
    runInField(fashion, () => savePagePlan({ enabled: false, target: target("102"), images: 0 }));
    const prompts: string[] = [];
    const background: Promise<void>[] = [];
    const deps: ReviewDeps = {
      ask: async (_seat, prompt) => { prompts.push(prompt); return { text: '{"say":"","findings":[]}' }; },
      detach: (work) => { background.push(work); },
      handoff: postHandoff(async () => {}),
    };
    const act = async (id: string, action: Parameters<typeof applyAction>[2]) => {
      await applyAction(id, (await reviews.readSession(id))!.session.revision, action, deps);
      await Promise.all(background.splice(0));
    };
    const plan = { title: "t", angle: "a", audience: "n", goal: "g", measure: "m", message: "c", materials: "v", keep: "" };
    const asked = async (ideaId: string) => {
      const session = await openIdeaSession({ ideaId, plan });
      prompts.length = 0;
      await act(session.id, { type: "run" });
      assert.equal(prompts.length, 2);
      return { session, text: prompts.join("\n") };
    };

    const travel = await asked(picked("Hà Giang mùa hoa").id);
    assert.ok(!("fieldId" in travel.session.snapshot));
    assert.ok(travel.text.includes("Biển Xanh") && travel.text.includes("3.990.000"));

    // Màn hình đang ở Du lịch, ý thì của Thời trang.
    const theirs = runInField(fashion, () => picked("Váy linen mùa hè"));
    const mine = await asked(theirs.id);
    assert.equal(mine.session.snapshot.fieldId, fashion);
    assert.equal(mine.session.snapshot.target, "a1:page:102");
    assert.ok(mine.text.includes("Mặc Đẹp"));
    assert.ok(!mine.text.includes("Biển Xanh") && !mine.text.includes("3.990.000"));

    await act(mine.session.id, { type: "lock" });
    await act(mine.session.id, { type: "edit", content: "Váy linen về rồi" });
    await act(mine.session.id, { type: "lock" });
    assert.deepEqual(posts().map((p) => [p.targets[0].targetId, p.fieldId]), [["102", fashion]]);
  } finally { unbind(); }
}));
