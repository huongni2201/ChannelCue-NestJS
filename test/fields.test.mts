import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { flushDb, getDb, initializeStore } from "../dist/backend/infrastructure/store.js";
import {
  addField, currentFieldId, deleteField, fieldSettings, fieldStamp, listFields, pageFieldId, registerFieldUse, runInField, updateField,
} from "../dist/backend/infrastructure/fields.js";
import { FIELD_PATHS, fieldMiddleware } from "../dist/backend/infrastructure/field-request.js";
import { withTestDb } from "./helpers/db.mts";
import { startMainServer } from "./helpers/main-server.mts";

test("hai việc chạy cùng lúc giữ đúng lĩnh vực qua await", withTestDb(async () => {
  await initializeStore();
  const { id } = addField("Thời trang");
  const read = (field: string) => runInField(field, async () => { await delay(5); return currentFieldId(); });
  assert.deepEqual(await Promise.all([read(id), read("default")]), [id, "default"]);
  assert.equal(currentFieldId(), "default");
  assert.deepEqual(runInField(id, fieldStamp), { fieldId: id });
  assert.deepEqual(fieldStamp(), {});
  assert.throws(() => runInField("khong-co", () => 1), /không còn/);
}));

test("chỉ có Du lịch: Page nào cũng thuộc mặc định; không xoá được mặc định", withTestDb(async () => {
  await initializeStore();
  assert.deepEqual(listFields().map((f) => [f.id, f.name]), [["default", "Du lịch"]]);
  assert.equal(pageFieldId("p1"), "default");
  await assert.rejects(deleteField("default"), /mặc định/);
}));

test("còn dữ liệu thì không xoá và nói rõ còn gì", withTestDb(async () => {
  await initializeStore();
  const { id } = addField("Thời trang");
  registerFieldUse("mục thử", (f) => (f === id ? 2 : 0));
  await assert.rejects(deleteField(id), /2 mục thử/);
}));

test("sửa, gán Page và xoá lĩnh vực", withTestDb(async () => {
  await initializeStore();
  const { id } = addField("Mỹ phẩm");
  assert.throws(() => addField("  mỹ phẩm "), /tên/);
  assert.throws(() => addField("   "), /tên/);
  assert.throws(() => updateField("default", { brief: "x" }), /Sửa ở trang Trợ lý AI và Chatbot/);
  assert.throws(() => updateField(id, { name: "Du lịch", tiktok: "@x" }), /tên/);
  assert.equal(listFields()[1].tiktok, "", "lỗi tên thì không sửa gì");

  const long = "a".repeat(5000);
  const saved = updateField(id, { tiktok: long, brief: long, persona: long });
  assert.deepEqual([saved.tiktok.length, saved.brief.length, saved.persona.length], [100, 4000, 1000]);
  assert.equal(runInField(id, fieldSettings).brief.length, 4000);
  assert.equal(fieldSettings(), getDb().settings);

  updateField("default", { name: "Tour" });
  assert.deepEqual(listFields().map((f) => f.name), ["Tour", "Mỹ phẩm"]);

  assert.equal(pageFieldId("p1"), null);
  getDb().pageFields = { p1: id };
  assert.equal(pageFieldId("p1"), id);

  await deleteField(id);
  assert.deepEqual(listFields().map((f) => f.id), ["default"]);
  assert.throws(() => runInField(id, () => 1), /không còn/);
  await flushDb();
}));

test("xoá lĩnh vực dọn ý, đối thủ, ghi nhớ, bài AI, nghiên cứu của nó; mặc định và lĩnh vực khác còn nguyên", withTestDb(async () => {
  await initializeStore();
  const { id } = addField("Thời trang");
  const { id: other } = addField("Mỹ phẩm");
  const rows = () => [{ id: "cu" }, { id: "xoa", fieldId: id }, { id: "giu", fieldId: other }];
  const db = getDb();
  db.ideas = rows(); db.competitors = rows();
  db.brain = { notes: rows(), writes: rows() };
  db.lab = { research: rows(), videos: [] };
  await deleteField(id);
  const left = { ideas: db.ideas, competitors: db.competitors, notes: db.brain.notes, writes: db.brain.writes, research: db.lab.research };
  for (const [name, list] of Object.entries(left)) assert.deepEqual(list.map((r: { id: string }) => r.id), ["cu", "giu"], name);
  await flushDb();
}));

test("bị từ chối xoá thì không mất gì; chưa có kho nào thì không tạo kho rỗng", withTestDb(async () => {
  await initializeStore();
  const { id: held } = addField("Thời trang");
  const { id: empty } = addField("Mỹ phẩm");
  registerFieldUse("mục giữ", (f) => (f === held ? 1 : 0));
  getDb().ideas = [{ id: "a", fieldId: held }];
  await assert.rejects(deleteField(held), /1 mục giữ/);
  assert.equal(getDb().ideas.length, 1);
  await deleteField(empty);
  assert.ok(!("competitors" in getDb()) && !("lab" in getDb()));
  await flushDb();
}));

test("server: thêm, sửa, xoá lĩnh vực qua /api/fields", withTestDb(async () => {
  await initializeStore(); await flushDb();
  const server = await startMainServer();
  try {
    const send = async (method: string, url: string, body?: unknown, field?: string) => {
      const res = await fetch(server.base + url, {
        method, headers: { "content-type": "application/json", ...(field ? { "x-field-id": field } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: res.status, body: await res.json() as any };
    };
    assert.deepEqual((await send("GET", "/api/fields")).body, {
      fields: [{ id: "default", name: "Du lịch", tiktok: "", brief: "", persona: "" }], pages: [],
    });
    const added = await send("POST", "/api/fields", { name: "Thời trang" });
    assert.equal(added.status, 200);
    assert.equal((await send("POST", "/api/fields", { name: "Thời trang" })).status, 400);
    const url = "/api/fields/" + added.body.id;
    assert.equal((await send("PATCH", url, { tiktok: "shop.vay", persona: "xưng shop" })).body.persona, "xưng shop");
    assert.equal((await send("PATCH", "/api/fields/default", { brief: "x" })).status, 400);
    await send("POST", "/api/brain/notes", { title: "Đổi trả", content: "7 ngày" }, added.body.id);
    await send("POST", "/api/brain/notes", { title: "Đón khách", content: "tại sân bay" });
    assert.equal((await send("DELETE", url, undefined, added.body.id)).status, 200, "xoá lĩnh vực đang chọn");
    assert.deepEqual((await send("GET", "/api/brain")).body.notes.map((n: { title: string }) => n.title), ["Đón khách"]);
    assert.equal((await send("DELETE", "/api/fields/default")).status, 400);
    assert.equal((await send("GET", "/api/fields")).body.fields.length, 1);
  } finally { await server.close(); }
}));

test("middleware chỉ mở lĩnh vực cho đường dẫn nội dung, bỏ qua header từ đường hầm", withTestDb(async () => {
  await initializeStore();
  const { id } = addField("Thời trang");
  const seen = (url: string, headers: Record<string, string>) => {
    let field = "";
    fieldMiddleware({ url, headers } as never, {} as never, () => { field = currentFieldId(); });
    return field;
  };
  const header = { "x-field-id": id };
  assert.equal(seen("/api/ideas?x=1", header), id);
  assert.equal(seen("/video-studio/", header), id);
  assert.equal(seen("/api/evergreen/slots", header), id);
  assert.equal(seen("/api/inbox", header), "default");
  assert.equal(seen("/api/ideas", { ...header, "x-forwarded-for": "1.2.3.4" }), "default");
  for (const path of ["/api/chatbot/test", "/api/inbox", "/api/agent/runs", "/api/approvals"]) assert.doesNotMatch(path, FIELD_PATHS);
  await flushDb();
}));

test("server: mã lạ trả 400, /api/fields vẫn đọc được", withTestDb(async () => {
  await initializeStore(); await flushDb();
  const server = await startMainServer();
  try {
    const headers = { "x-field-id": "khong-co" };
    const bad = await fetch(server.base + "/api/ideas", { headers });
    assert.equal(bad.status, 400);
    assert.deepEqual(await bad.json(), { error: "Lĩnh vực này không còn. Tải lại trang." });
    assert.notEqual((await fetch(server.base + "/api/fields", { headers })).status, 400);
    assert.equal((await fetch(server.base + "/api/ideas")).status, 200);
    const preflight = await fetch(server.base + "/api/ideas", { method: "OPTIONS", headers: { origin: server.base } });
    assert.match(preflight.headers.get("access-control-allow-headers") ?? "", /x-field-id/);
  } finally { await server.close(); }
}));

test('trần lịch sử tính riêng từng lĩnh vực, không xoá bản ghi của bên kia', async () => {
  const { capCurrentField } = await import('../dist/backend/infrastructure/fields.js');
  const rows = () => [{ n: 1, fieldId: 'other' }, { n: 2 }, { n: 3 }, { n: 4 }];
  const newestLast = rows(); capCurrentField(newestLast, 2, 'last');
  assert.deepEqual(newestLast.map((r) => r.n), [1, 3, 4]);
  const newestFirst = rows(); capCurrentField(newestFirst, 2, 'first');
  assert.deepEqual(newestFirst.map((r) => r.n), [1, 2, 3]);
});
