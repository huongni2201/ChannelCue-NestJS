// Hồi quy đợt "reply-2": mất câu trả lời khi app dừng, chống trùng, CRM lỗi, nhật ký quyết định.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";

const { openDatabase } = await import("../dist/backend/modules/chat-hub/database.mjs");
const { Inbox } = await import("../dist/backend/modules/chat-hub/domain/inbox.mjs");
const { ReplyEngine } = await import("../dist/backend/modules/chat-hub/domain/reply-engine.mjs");

/** Một lần "mở app": hộp thư thật trên DB thử, AI giả. */
function boot(db: any, ai: () => Promise<{ text: string; tokens: number }> = async () => ({ text: "dạ", tokens: 0 })) {
  const inbox = new Inbox(db);
  const engine = new ReplyEngine({ getConfig: () => ({ enabled: true }), patchConfig: () => {}, inbox, logEvent: () => {},
    knowledgeBase: { list: async () => [], search: async () => [] } as never, tickets: {} as never });
  engine.quietMs = 0;
  engine.callApi = ai as never;
  return { inbox, engine };
}
const roles = async (db: any, key: string) => (await db.all("SELECT role FROM messages WHERE conversation_key = $1 ORDER BY id", [key])).map((m: { role: string }) => m.role);

test("ARC-02: dừng giữa lúc AI nghĩ, mở lại thì cuộc được đánh dấu cần người, không gọi AI", withTestDb(async () => {
  const db = await openDatabase();
  let calls = 0, asked!: () => void;
  const thinking = new Promise<void>((done) => { asked = done; });
  void boot(db, () => { calls++; asked(); return new Promise<never>(() => {}); }).engine.reply("fb", "p:1", "Bên em có bán áo không ạ?");
  await thinking;
  const { inbox } = boot(db);
  await inbox.recordMessage("fb", "p:2", { role: "customer", text: "xong rồi" });
  await inbox.recordMessage("fb", "p:2", { role: "bot", text: "dạ" });
  await inbox.recordMessage("zalo", "group", { role: "customer", text: "tán gẫu", kind: "group" });
  await inbox.recordMessage("fb", "p:bo-qua", { role: "customer", text: "alo" });
  await inbox.recordMessage("fb", "p:nhan-vien", { role: "customer", text: "alo" });
  await inbox.takeOver("fb:p:nhan-vien");
  await inbox.recordMessage("fb", "p:cu", { role: "customer", text: "hỏi từ hôm kia" });
  await db.exec("UPDATE messages SET sent_at = $1 WHERE conversation_key = 'fb:p:cu'", [Date.now() - 25 * 3600e3]);

  await inbox.flagUnanswered(["fb:p:bo-qua"]);
  await inbox.flagUnanswered(["fb:p:bo-qua"]);   // mở app lần nữa: không đánh dấu chồng

  assert.equal(calls, 1);
  assert.deepEqual(await roles(db, "fb:p:1"), ["customer", "error"]);
  assert.match((await inbox.getConversation("fb:p:1"))!.last_message, /Cần người trả lời/);
  assert.deepEqual(await roles(db, "fb:p:2"), ["customer", "bot"]);
  for (const key of ["zalo:group", "fb:p:bo-qua", "fb:p:nhan-vien", "fb:p:cu"]) assert.deepEqual(await roles(db, key), ["customer"], key);
}));

test("ARC-03: cùng mã tin gửi lại sau khi mở lại app thì 0 lượt gửi", withTestDb(async () => {
  const db = await openDatabase();
  let calls = 0;
  const ai = async () => { calls++; return { text: "dạ", tokens: 0 }; };
  const send = (engine: InstanceType<typeof ReplyEngine>) => engine.reply("fb", "p:1", "Bên em có bán áo không ạ?", { messageId: "fb:m1" });
  assert.equal(await send(boot(db, ai).engine), "dạ");
  const second = boot(db, ai);
  assert.equal(await send(second.engine), null);
  await second.inbox.recordMessage("fb", "p:1", { role: "customer", text: "gửi lại", messageId: "fb:m1" });   // đường lưu thẳng (Zalo OA đang khoá gửi, nhóm Telegram)
  assert.equal(calls, 1);
  assert.deepEqual(await roles(db, "fb:p:1"), ["customer", "bot"]);
}));

test("ARC-03: lưu tin lỗi thì mã tin không bị đánh dấu, lần thử lại vẫn trả lời", withTestDb(async () => {
  const db = await openDatabase();
  const first = boot(db);
  first.inbox.autoTags = () => { throw new Error("đĩa đầy"); };
  await assert.rejects(first.engine.reply("fb", "p:1", "alo shop", { messageId: "fb:m2" }), /đĩa đầy/);
  assert.equal(await boot(db).engine.reply("fb", "p:1", "alo shop", { messageId: "fb:m2" }), "dạ");
}));

test("ARC-03: lệnh của chủ gửi lại không chạy lần hai; dấu mã tin được dọn sau 7 ngày", withTestDb(async () => {
  const db = await openDatabase();
  let linked = 0;
  const owner = () => {
    const inbox = new Inbox(db);
    const engine = new ReplyEngine({ getConfig: () => ({ enabled: true, ownerCode: "NOICHU" }), patchConfig: () => { linked++; }, inbox, logEvent: () => {},
      knowledgeBase: {} as never, tickets: {} as never });
    return { inbox, send: () => engine.reply("telegram", "1", "NOICHU", { messageId: "tg:1:1" }) };
  };
  assert.match((await owner().send())!, /Đã nối/);
  const later = owner();
  assert.equal(await later.send(), null);
  assert.equal(linked, 1);
  await later.inbox.pruneOld();
  assert.equal(await later.inbox.hasSeen("tg:1:1"), true);
  await db.exec("UPDATE reminded SET reminded_at = $1", [new Date(Date.now() - 8 * 86400e3).toISOString()]);
  await later.inbox.pruneOld();
  assert.equal(await later.inbox.hasSeen("tg:1:1"), false);
}));

const { Erp } = await import("../dist/backend/modules/chat-hub/domain/erp.mjs");

test("ARC-04: CRM lỗi thì tin khách vẫn còn; làm bù sau đúng một lần, không để lại bản ghi dở dang", withTestDb(async () => {
  const db = await openDatabase();
  const erp = new Erp(db, { log: () => {} });
  await erp.writeMany([{ db: "revidapi-erp", store: "products", id: "sp1", v: { id: "sp1", code: "AO1", name: "Áo thun trắng", salePrice: 120000, stock: 5 } }], "test");
  const writeMany = erp.writeMany.bind(erp);
  erp.writeMany = async () => { throw new Error("bản ghi CRM hỏng"); };
  const { inbox, engine } = boot(db);
  const errors: string[] = [];
  inbox.afterRecord = (channel, contactId, message) => erp.recordChatMessage(channel, contactId, message);
  inbox.onCrmError = (e) => errors.push(e.message);

  const text = "chốt 2 cái áo thun trắng, sđt 0912345678";
  await inbox.recordMessage("fb", "p:1", { role: "customer", text });
  assert.deepEqual(await roles(db, "fb:p:1"), ["customer"]);
  assert.deepEqual(errors, ["bản ghi CRM hỏng"]);
  assert.equal((await erp.readAll("revidapi-operations", "conversations")).length, 0);
  assert.equal(await engine.reply("fb", "p:2", "Bên em có bán áo không ạ?"), "dạ");   // CRM hỏng vẫn trả lời khách

  erp.writeMany = writeMany;
  await inbox.retryCrm();
  await inbox.retryCrm();
  const chats = await erp.readAll("revidapi-operations", "conversations");
  const chat = chats.find((c) => c.id === "kc-fb_p_1")!;
  assert.deepEqual(chat.messages.map((t: { text: string }) => t.text), [text]);
  const sent = await db.get("SELECT sent_at FROM messages WHERE conversation_key = 'fb:p:1'");
  assert.equal(chat.messages[0].timestamp, sent.sent_at);
  assert.equal((await erp.readAll("revidapi-erp", "orders")).length, 1);
  assert.equal((await db.all("SELECT 1 FROM reminded WHERE kind = 'crm-cho'")).length, 0);
}));

const { KnowledgeBase } = await import("../dist/backend/modules/chat-hub/domain/knowledge-base.mjs");
const { DocumentsController } = await import("../dist/backend/modules/chat-hub/http/controllers/documents.controller.mjs");
const { http } = await import("../dist/backend/modules/chat-hub/lib/http.mjs");
const { Readable } = await import("node:stream");

test("RAG-06: hai đuôi tệp và hai trang cùng website thành tài liệu riêng; nạp lại đúng tên thì báo đã thay", withTestDb(async () => {
  const knowledgeBase = new KnowledgeBase(await openDatabase());
  const controller = new DocumentsController({ knowledgeBase, config: { get: () => ({ apiBaseUrl: "http://api.test", apiKey: "k" }) } } as never);
  const add = async (body: object) => {
    let sent: any;
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: "POST", headers: {}, url: "/api/documents", socket: {} });
    await (controller.postApiDocuments as never as (req: unknown, res: unknown) => Promise<void>).call(controller, req, { writeHead: () => {}, end: (s: string) => { sent = JSON.parse(s); } });
    return sent;
  };

  // Tên tệp PDF/Word giữ đuôi; tài liệu cũ (.txt) giữ nguyên mã.
  assert.deepEqual(await knowledgeBase.save("bang-gia.pdf", "giá trong pdf"), { name: "bang-gia.pdf", replaced: false });
  assert.deepEqual(await knowledgeBase.save("bang-gia.docx", "giá trong word"), { name: "bang-gia.docx", replaced: false });
  assert.deepEqual(await knowledgeBase.save("bang-gia", "giá dán tay"), { name: "bang-gia.txt", replaced: false });
  assert.deepEqual(await knowledgeBase.save("bang-gia.pdf", "giá mới"), { name: "bang-gia.pdf", replaced: true });
  const long = "a".repeat(100);
  assert.notEqual((await knowledgeBase.save(long + ".pdf", "x")).name, (await knowledgeBase.save(long + ".xlsx", "y")).name);

  const realPost = http.post;
  http.post = (async (_url: string, body: { url: string }) => ({ status: 200, data: { text: "nội dung " + body.url } })) as never;
  try {
    const urls = ["https://shop.vn/", "https://shop.vn/chinh-sach/doi-tra", "https://shop.vn/chinh-sach/bao-hanh", "https://shop.vn/sp?id=1", "https://shop.vn/sp?id=2",
      `https://shop.vn/${"muc/".repeat(30)}mot`, `https://shop.vn/${"muc/".repeat(30)}hai`];
    const names: string[] = [];
    for (const url of urls) { const r = await add({ url }); assert.equal(r.replaced, false, url); names.push(r.name); }
    assert.equal(new Set(names).size, urls.length, names.join(" "));
    assert.equal(names[0], "shop.vn.txt");
    assert.equal(names[1], "shop.vn-chinh-sach-doi-tra.txt");
    assert.equal((await add({ url: urls[1] })).replaced, true);
  } finally { http.post = realPost; }
}));

test("RAG-08: ngưỡng tối thiểu từng nhóm và trần 'mạnh mà sai' trên tập eval (FTS)", withTestDb(async () => {
  const data = JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures/rag-eval.json"), "utf8")) as { docs: Record<string, string>; intents: { split: string; expect: string; questions: [string, string][] }[] };
  const kb = new KnowledgeBase(await openDatabase());
  for (const [name, text] of Object.entries(data.docs)) await kb.save(name, text);
  let wrongStrong = 0;
  const found: Record<string, number> = {}, sure: Record<string, number> = {};
  for (const intent of data.intents.filter((i) => i.split === "eval")) for (const [group, question] of intent.questions) {
    const passages = await kb.search(question);
    const strong = passages.filter((p) => p.strong !== false);
    const right = (list: { text: string }[]) => !!intent.expect && list.some((p) => p.text.includes(intent.expect));
    if (strong.length && !right(strong)) wrongStrong++;
    if (right(passages)) found[group] = (found[group] || 0) + 1;
    if (right(strong)) sure[group] = (sure[group] || 0) + 1;
  }
  assert.ok(wrongStrong <= 6, `bằng chứng mạnh sai ${wrongStrong}`);
  for (const [group, min] of Object.entries({ same: 10, paraphrase: 7, nodiacritics: 10, typo: 8, price: 2, negation: 2, sku: 3 })) assert.ok((found[group] || 0) >= min, `tìm thấy ${group}: ${found[group]}`);
  for (const [group, min] of Object.entries({ same: 10, paraphrase: 2, nodiacritics: 10, typo: 8, price: 1, negation: 2, sku: 3 })) assert.ok((sure[group] || 0) >= min, `mạnh đúng ${group}: ${sure[group]}`);
}));

test("RAG-08: từ khoá AI mở rộng phải khớp ít nhất hai từ mới đủ mạnh", withTestDb(async () => {
  const kb = new KnowledgeBase(await openDatabase());
  await kb.save("ship", "Giao các tỉnh qua bưu điện trong ba ngày.");
  const question = "gửi về quê mình thì bao lâu tới nơi vậy bạn ơi";
  const strongWith = async (extra: string[]) => (await kb.search(question, extra)).some((p) => p.strong);
  assert.equal(await strongWith([]), false);
  assert.equal(await strongWith(["bưu điện"]), true);
}));
