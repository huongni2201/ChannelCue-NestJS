import "./helpers/env.mts";   // phải đứng đầu: thư mục dữ liệu được chốt khi nạp dist
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { flushDb, getDb, initializeStore } from "../dist/backend/infrastructure/store.js";
import { addField, runInField, updateField } from "../dist/backend/infrastructure/fields.js";
import { FIELD_PATHS } from "../dist/backend/infrastructure/field-request.js";
import { brain, chatPrompt, context, deleteNote, saveNote, shopFacts } from "../dist/backend/modules/social/ai/javis.js";
import { deleteResearch, getBusiness, listResearch, startResearch } from "../dist/backend/modules/social/ai/lab.js";
import { facebookPostRules } from "../dist/backend/modules/social/social/facebook-post-rules.js";
import { withTestDb } from "./helpers/db.mts";
import { startMainServer } from "./helpers/main-server.mts";

const { ConfigStore } = await import("../dist/backend/modules/chat-hub/config.mjs");
const { bindBusinessProfile, bindTourPrices, readBusinessProfile, readProfileForm, tourPostProblem, tourPriceBlock, unbindBusinessProfile, updateBusinessBrand } =
  await import("../dist/backend/modules/chat-hub/public-api.mjs");

const TRAVEL = { name: "Biển Xanh", industry: "du lịch", searchKeywords: [], competitors: [] };
const FASHION = { name: "Mặc Đẹp", industry: "thời trang", searchKeywords: [], competitors: [] };
const PRICES = "Hà Giang: 3N2Đ, giá 3.990.000đ/khách";
const TRAVEL_ONLY = ["Biển Xanh", "Đón tại Mỹ Đình", "Hà Giang mùa hoa", "3.990.000", "Bán tour trọn gói", "Xưng em gọi anh chị"];
const FASHION_ONLY = ["Mặc Đẹp", "Đổi trả trong 7 ngày", "Váy hè mới về", "Chỉ bán đồ nữ", "Gọi khách là nàng"];

const post = (content: string, fieldId?: string) => ({ content, evergreen: true, status: "published", ...(fieldId ? { fieldId } : {}) });

async function seedTwoFields() {
  const { id } = addField("Thời trang");
  const db = getDb();
  updateField(id, { brief: "Chỉ bán đồ nữ", persona: "Gọi khách là nàng" });
  runInField(id, () => updateBusinessBrand(FASHION));
  db.settings.agent = { brief: "Bán tour trọn gói" };
  db.brain = { chatbot: { autoSuggest: false, persona: "Xưng em gọi anh chị" }, notes: [], writes: [] };
  saveNote({ id: "", title: "Đón khách", content: "Đón tại Mỹ Đình", forCustomers: true });
  runInField(id, () => saveNote({ id: "", title: "Đổi trả", content: "Đổi trả trong 7 ngày", forCustomers: true }));
  db.posts = [post("Hà Giang mùa hoa"), post("Váy hè mới về", id)];
  return id;
}

/** DB tạm, hồ sơ du lịch trong config.json của Kênh Chat và bảng giá tour giả. */
const fresh = (fn: (config: InstanceType<typeof ConfigStore>, file: string) => Promise<void>) => withTestDb(async () => {
  await initializeStore();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cc-field-"));
  const file = path.join(dir, "config.json");
  const config = new ConfigStore(file, {});
  config.patch({ businessProfile: TRAVEL, businessProfileDraft: null, businessProfileVersion: 1 });
  bindBusinessProfile(config);
  const unbind = bindTourPrices(() => PRICES);
  try { await fn(config, file); }
  finally {
    unbind();
    unbindBusinessProfile(config);
    await flushDb();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("prompt hai lĩnh vực chạy cùng lúc không lẫn nhau", fresh(async () => {
  const fashion = await seedTwoFields();
  const prompt = (f: string) => runInField(f, async () => { await delay(5); return [context(), facebookPostRules(), tourPriceBlock()].join("\n"); });
  const [a, b] = await Promise.all([prompt("default"), prompt(fashion)]);
  for (const text of TRAVEL_ONLY) { assert.ok(a.includes(text), `du lịch thiếu ${text}`); assert.ok(!b.includes(text), `thời trang lẫn ${text}`); }
  for (const text of FASHION_ONLY) { assert.ok(b.includes(text), `thời trang thiếu ${text}`); assert.ok(!a.includes(text), `du lịch lẫn ${text}`); }
  assert.ok(!runInField(fashion, shopFacts).includes("Biển Xanh"));
}));

test("lĩnh vực chưa có hồ sơ thì trống, không lấy hồ sơ du lịch", fresh(async () => {
  getDb().brain = { business: { name: "Hồ sơ cũ" } };
  const { id } = addField("Mỹ phẩm");
  runInField(id, () => {
    assert.equal(readBusinessProfile(), null);
    assert.deepEqual(getBusiness(), {});
    assert.equal(context(), "");
  });
}));

test("ghi hồ sơ thời trang không đụng config.json của du lịch", fresh(async (_config, file) => {
  const fashion = await seedTwoFields();
  const before = fs.readFileSync(file, "utf8");
  runInField(fashion, () => updateBusinessBrand({ usp: "Đổi size miễn phí" }));
  assert.equal(readBusinessProfile()?.usp, undefined);
  assert.equal(runInField(fashion, readBusinessProfile)?.usp, "Đổi size miễn phí");
  assert.equal(runInField(fashion, readBusinessProfile)?.name, "Mặc Đẹp");
  assert.deepEqual(runInField(fashion, readProfileForm).businessProfileDraft, null);
  assert.equal(fs.readFileSync(file, "utf8"), before);
}));

test("bài thời trang ghi giá không bị đối chiếu bảng tour", fresh(async () => {
  const fashion = await seedTwoFields();
  assert.match(tourPostProblem("Tour Hà Giang 1.000.000đ"), /1\.000\.000đ/);
  assert.equal(runInField(fashion, () => tourPostProblem("Tour Hà Giang 1.000.000đ")), "");
}));

test("ghi nhớ, bài viết và nghiên cứu chỉ thấy và chỉ xoá trong lĩnh vực của mình", fresh(async () => {
  const fashion = await seedTwoFields();
  const db = getDb();
  db.brain.writes = [{ id: "w1", text: "bài du lịch" }, { id: "w2", text: "bài váy", fieldId: fashion }];
  db.lab = { research: [{ id: "rs1", topic: "du lịch" }, { id: "rs2", topic: "váy", fieldId: fashion }], videos: [] };
  const titles = () => brain().notes.map((n: { title: string }) => n.title);
  assert.deepEqual(titles(), ["Đón khách"]);
  assert.deepEqual(brain().writes.map((w: { id?: string }) => w.id), ["w1"]);
  assert.deepEqual(listResearch().map((r: { id?: string }) => r.id), ["rs1"]);
  assert.equal(brain().brief, "Bán tour trọn gói");
  db.brain.notes.push({ id: "n-noi-bo", title: "Giá vốn", content: "x", forCustomers: false, fieldId: fashion });
  assert.deepEqual(brain().chatNotes, { shared: 1, total: 1 });
  runInField(fashion, () => {
    assert.deepEqual(brain().chatNotes, { shared: 1, total: 1 }, "chat thử luôn dùng ghi nhớ mặc định");
    db.brain.notes.pop();
    assert.deepEqual(titles(), ["Đổi trả"]);
    assert.deepEqual(brain().writes.map((w: { id?: string }) => w.id), ["w2"]);
    assert.deepEqual(listResearch().map((r: { id?: string }) => r.id), ["rs2"]);
    assert.equal(brain().brief, "Chỉ bán đồ nữ");
    assert.equal(brain().chatbot.persona, "Xưng em gọi anh chị");
  });

  const travelNote = db.brain.notes.find((n: { title: string }) => n.title === "Đón khách");
  assert.ok(!("fieldId" in travelNote), "mặc định không ghi fieldId");
  runInField(fashion, () => { deleteNote(travelNote.id); deleteResearch("rs1"); });
  runInField(fashion, () => saveNote({ id: travelNote.id, title: "Sửa nhầm", content: "x" }));
  assert.deepEqual(titles(), ["Đón khách"]);
  assert.deepEqual(listResearch().map((r: { id?: string }) => r.id), ["rs1"]);
}));

test("nghiên cứu mới mang lĩnh vực đang chạy", fresh(async () => {
  const fashion = await seedTwoFields();
  const db = getDb();
  // Không có tài khoản AI nên lượt nghiên cứu lỗi ngay, không gọi AI thật.
  db.accounts = [];
  db.settings.aiUse = { research: { provider: "gemini" } };
  const travel = startResearch({ topic: "Mùa hoa", goal: "" });
  const dress = runInField(fashion, () => startResearch({ topic: "Váy hè", goal: "" }));
  assert.ok(!("fieldId" in travel));
  assert.equal((dress as { fieldId?: string }).fieldId, fashion);
  while (travel.status === "running" || dress.status === "running") await delay(5);
}));

test("chat thử ngoài lĩnh vực nào vẫn là du lịch; đường của bot, Hộp thư, trợ lý không theo lĩnh vực", fresh(async () => {
  await seedTwoFields();
  const system = chatPrompt([{ role: "user", content: "giá?" }]).messages[0].content;
  assert.ok(system.includes("Biển Xanh"));
  assert.ok(!system.includes("Mặc Đẹp"));
  for (const url of ["/api/chatbot/test", "/api/inbox", "/api/agent/runs", "/api/approvals"]) assert.doesNotMatch(url, FIELD_PATHS);
}));

test("server: lưu và đọc hồ sơ qua HTTP theo header; lĩnh vực còn giữ sau khi đọc body", withTestDb(async () => {
  await initializeStore();
  const { id: fashion } = addField("Thời trang");
  await flushDb();
  const server = await startMainServer({ businessProfile: TRAVEL, businessProfileDraft: null, businessProfileVersion: 1 });
  let stored = false;
  try {
    const headers = (field?: string): Record<string, string> => ({ "content-type": "application/json", ...(field ? { "x-field-id": field } : {}) });
    const getJson = async (url: string, field?: string) => (await fetch(server.base + url, { headers: headers(field) })).json() as Promise<any>;
    const status = (field?: string) => getJson("/chat-hub/api/status", field);

    const saved = await fetch(server.base + "/chat-hub/api/business-profile", { method: "POST", headers: headers(fashion), body: JSON.stringify(FASHION) });
    assert.equal(saved.status, 200, await saved.clone().text());
    assert.equal((await status(fashion)).config.businessProfile.name, "Mặc Đẹp");
    assert.equal((await status()).config.businessProfile.name, "Biển Xanh");
    assert.equal((await getJson("/api/business", fashion)).industry, "thời trang");

    const patched = await fetch(server.base + "/api/business", { method: "PATCH", headers: headers(fashion), body: JSON.stringify({ usp: "Đổi size miễn phí" }) });
    assert.equal(patched.status, 200, await patched.clone().text());
    assert.equal((await getJson("/api/business", fashion)).usp, "Đổi size miễn phí");
    assert.equal((await getJson("/api/business")).usp, undefined);
    assert.equal((await status()).config.businessProfile.name, "Biển Xanh");

    const preflight = await fetch(server.base + "/chat-hub/api/business-profile", { method: "OPTIONS", headers: { origin: "http://localhost:5173" } });
    assert.match(preflight.headers.get("access-control-allow-headers") ?? "", /x-field-id/);
    stored = true;
  } finally {
    await server.close((dataDir) => {
      if (!stored) return;
      const config = JSON.parse(fs.readFileSync(path.join(dataDir, "config.json"), "utf8"));
      assert.equal(config.businessProfile.name, "Biển Xanh");
      assert.equal(config.businessProfile.usp, undefined);
      const db = new DatabaseSync(path.join(dataDir, "test.db"), { readOnly: true });
      const section = (name: string) => db.prepare("SELECT payload FROM cc_state WHERE section = ? ORDER BY slot").all(name).map((r) => String(r.payload)).join("\n");
      try {
        assert.match(section("fields"), /Đổi size miễn phí/);
        assert.doesNotMatch(section("settings"), /Mặc Đẹp|Đổi size/);
      } finally { db.close(); }
    });
  }
}));
