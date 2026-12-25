// Hồi quy đợt sửa lỗi tích hợp của bot chat: chốt nguồn, lỗi AI, ngữ cảnh, khung thử bot.
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";

const { http } = await import("../dist/backend/modules/chat-hub/lib/http.mjs");
const { ReplyEngine } = await import("../dist/backend/modules/chat-hub/domain/reply-engine.mjs");
const { Inbox } = await import("../dist/backend/modules/chat-hub/domain/inbox.mjs");
const { openDatabase } = await import("../dist/backend/modules/chat-hub/database.mjs");
const { openIncoming } = await import("../dist/backend/modules/chat-hub/domain/incoming.mjs");

type Out = { status?: number; content?: string } | Error;

function makeEngine({ config: patch = {} as Record<string, unknown>, docs = [] as object[], search = async (_q: string) => [] as object[] } = {}) {
  const config: Record<string, unknown> = { enabled: true, apiBaseUrl: "http://api.test", apiKey: "key", waitingReply: "CHỜ", ...patch };
  const messages: { role: string; text: string; source?: string }[] = [];
  const inbox = {
    recordMessage: async (channel: string, contactId: string, m: { role: string; text: string; source?: string }) => { messages.push(m); return `${channel}:${contactId}`; },
    isTakenOver: async () => false, getConversation: async () => ({}), recentMessages: async () => [],
    addNote: async () => {}, readMemory: async () => ({}), saveMemory: async (_p: string, m: unknown) => m, saveLesson: async () => {},
  };
  const engine = new ReplyEngine({ getConfig: () => config, patchConfig: () => {}, inbox, logEvent: () => {},
    knowledgeBase: { list: async () => docs, search }, tickets: { create: async () => ({ ticketNo: 1 }), get: async () => null, close: async () => {} } });
  engine.quietMs = 0;
  return { engine, config, messages };
}

/** Thay mọi lượt gọi HTTP bằng AI giả; trả danh sách thân yêu cầu đã gửi. */
async function withAi(handler: (body: any, n: number) => Out, run: (calls: any[]) => Promise<void>) {
  const real = http.post;
  const calls: any[] = [];
  http.post = (async (_url: string, body: any) => {
    calls.push(body);
    const out = handler(body, calls.length);
    if (out instanceof Error) throw out;
    const status = out.status ?? 200;
    return { status, data: status < 400 ? { choices: [{ message: { content: out.content } }] } : { error: { message: "lỗi " + status } } };
  }) as never;
  try { await run(calls); } finally { http.post = real; }
}

test("RAG-02: câu hỏi giá, tồn kho không có nguồn bị chặn dù gõ có dấu hay không dấu", async () => {
  const table: [string, boolean][] = [
    ["Áo khoác da giá bao nhiêu?", true], ["ao khoac da gia bao nhieu?", true], ["AO KHOAC GIA SAO", true],
    ["phi ship ve hue", true], ["giao hang toi da nang mat may ngay", true], ["bao hanh the nao shop", true], ["co doi tra khong", true],
    ["shop co hoan tien khong", true], ["dang khuyen mai gi vay", true], ["co giam gia khong shop", true], ["mau nay con hang khong", true],
    ["shop chuyen giao hang khong", true], ["gia dung khong shop", true], ["đồ gia dụng có những gì", false], ["thuốc gia truyền nhà mình", false],
    ["bn tien vay shop", true], ["ib gia em voi", true], ["cai nay bn", true], ["dạ shop ơi\ngia sao", true],
    ["nhà em gia đình đông người", false], ["nha em gia dinh dong nguoi", false], ["em muốn tham gia nhóm", false],
    ["bn shop", true], ["cai nay bn a", true], ["bn ạ", true], ["bn z shop", true], ["bn mot cai", true], ["bnhiu vay shop", true], ["nhiu tien", true], ["bao tien", true],
    ["het hang chua", true], ["con size M ko", true], ["freeship ko", true], ["phiship", true], ["nhiêu tiền vậy", true], ["còn size M không", true],
    ["Em ở Gia Lai, shop tư vấn mẫu giúp em", false], ["nhà em ở Gia Lâm", false], ["Chị tên Gia Hân nha", false], ["Shop có bán gia vị không", false],
    ["cá phi lê còn tươi không", false], ["có hành phi không shop", false], ["cá rô phi ạ", false], ["sản phẩm không có phụ gia đúng không", false],
    ["em muốn gia nhập hội", false], ["Cảm ơn bn", false], ["o gia lai", false], ["danh gia 5 sao", false], ["gia su", false], ["gia tri", false],
    ["me gia roi mac co hop khong", false], ["chao bn", false], ["ok bn", false], ["shop bn?", false],
    ["anh ay la phi cong", false], ["cho bn hoi cua hang o dau", false], ["shop oi cho minh hoi", false],
  ];
  await withAi(() => ({ content: "dạ" }), async (calls) => {
    for (const [question, gated] of table) {
      const { engine } = makeEngine();
      const before = calls.length;
      assert.equal(await engine.reply("web", "u", question), gated ? "CHỜ" : "dạ", question);
      assert.equal(calls.length - before, gated ? 0 : 1, question);
    }
  });
});

test("RAG-03: câu hỏi giá kèm ảnh mà không có nguồn thì giữ chỗ, câu chung kèm ảnh vẫn trả lời", async () => {
  const image = "data:image/png;base64,AAAA";
  await withAi(() => ({ content: "dạ" }), async (calls) => {
    assert.equal(await makeEngine().engine.reply("web", "u", "cái này bao nhiêu vậy shop", { images: [image] }), "CHỜ");
    const later = makeEngine().engine;
    await later.reply("web", "u", "", { images: [image] });
    const before = calls.length;
    assert.equal(await later.reply("web", "u", "cai nay gia sao"), "CHỜ");   // ảnh vừa gửi được gắn lại
    assert.equal(calls.length, before);
    assert.equal(await makeEngine().engine.reply("web", "u", "mẫu này đẹp quá shop ơi", { images: [image] }), "dạ");
    assert.deepEqual(calls.at(-1).anh, [image]);
  });
});

test("INT-01: bảng mã lỗi AI: số lượt gọi, câu gửi khách, cảnh báo và đánh dấu cần người", async () => {
  const models = { model: "chinh", fallbackModel: "phu", onErrorReply: "Xin lỗi" };
  const table: [number | "mạng", string[], string | null][] = [
    [408, ["chinh", "phu"], "Xin lỗi"], [429, ["chinh", "phu"], "Xin lỗi"], [500, ["chinh", "phu"], "Xin lỗi"], [503, ["chinh", "phu"], "Xin lỗi"],
    ["mạng", ["chinh", "phu"], "Xin lỗi"], [400, ["chinh"], "Xin lỗi"], [401, ["chinh"], "Xin lỗi"], [402, ["chinh"], null], [403, ["chinh"], null],
  ];
  for (const [status, called, sent] of table) {
    await withAi(() => (status === "mạng" ? new Error("timeout") : { status }), async (calls) => {
      const { engine, messages } = makeEngine({ config: models });
      assert.equal(await engine.reply("web", "u", "Bên em có bán áo không ạ?"), sent, String(status));
      assert.deepEqual(calls.map((c) => c.model), called, String(status));
      assert.match(engine.apiError, status === "mạng" ? /timeout/ : new RegExp("lỗi " + status), String(status));
      assert.deepEqual(messages.map((m) => m.role), sent ? ["customer", "bot", "error"] : ["customer", "error"], String(status));
      assert.match(messages.at(-1)!.text, /Cần người trả lời/);
    });
  }
  // Không đặt câu khi lỗi: khách không nhận gì nhưng cuộc chat vẫn được đánh dấu.
  await withAi(() => ({ status: 500 }), async () => {
    const { engine, messages } = makeEngine();
    assert.equal(await engine.reply("web", "u", "Bên em có bán áo không ạ?"), null);
    assert.deepEqual(messages.map((m) => m.role), ["customer", "error"]);
  });
  await withAi((body) => (body.model === "chinh" ? { status: 429 } : { content: "dạ" }), async () => {
    const { engine, messages } = makeEngine({ config: models });
    assert.equal(await engine.reply("web", "u", "Bên em có bán áo không ạ?"), "dạ");
    assert.equal(engine.apiError, "");
    assert.deepEqual(messages.map((m) => m.role), ["customer", "bot"]);
  });
});

test("RAG-04: khách đổi sang hàng khác rồi hỏi lại đúng câu cũ thì AI được hỏi lại", async () => {
  await withAi((_body, n) => ({ content: `Trả lời ${n}` }), async () => {
    const { engine } = makeEngine({ search: async () => [{ source: "gia.txt", text: "bảng giá" }] });
    const ask = (text: string) => engine.reply("web", "u", text);
    assert.equal(await ask("Giá gửi hàng về Huế là bao nhiêu?"), "Trả lời 1");
    assert.equal(await ask("Thôi mình xem sang mẫu quần jean xanh"), "Trả lời 2");
    assert.equal(await ask("Giá gửi hàng về Huế là bao nhiêu?"), "Trả lời 3");
  });
});

test("RAG-05: mỗi đoạn gửi AI kèm tên tài liệu và ngày cập nhật", async () => {
  const day = (d: string) => Date.parse(d + "T03:00:00Z");
  const docs = [{ name: "doi-tra-cu.txt", saved_at: day("2025-01-05") }, { name: "doi-tra-moi.txt", saved_at: day("2026-12-20") }];
  const passages = [{ source: "doi-tra-moi.txt", text: "Đổi trả 30 ngày" }, { source: "doi-tra-cu.txt", text: "Đổi trả 7 ngày" }, { source: "Kho hàng", text: "Áo: giá 100k" }];
  await withAi(() => ({ content: "dạ" }), async (calls) => {
    const { engine, messages } = makeEngine({ docs, search: async () => passages });
    await engine.reply("web", "u", "đổi trả trong mấy ngày");
    assert.deepEqual(calls[0].doan, [
      "[TÀI LIỆU: doi-tra-moi.txt, cập nhật 20/12/2026]\nĐổi trả 30 ngày",
      "[TÀI LIỆU: doi-tra-cu.txt, cập nhật 05/01/2025]\nĐổi trả 7 ngày",
      "[TÀI LIỆU: Kho hàng]\nÁo: giá 100k",
    ]);
    assert.equal(messages.at(-1)!.source, "doi-tra-moi.txt, doi-tra-cu.txt, Kho hàng");
  });
});

test("UX-04: khung thử bot trả lý do bot im và các đoạn đã dùng", async () => {
  await import("reflect-metadata");
  const { DocumentsController } = await import("../dist/backend/modules/chat-hub/http/controllers/documents.controller.mjs");
  const ask = async (options: Parameters<typeof makeEngine>[0], text = "Bên em có bán áo không ạ?") => {
    const { engine } = makeEngine(options);
    const inbox = { db: { get: async () => undefined, exec: async () => {} } };
    let body: any;
    // @RawHandler nhận (req, res) như khi chạy thật.
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ text }))]), { url: "/chat-hub/api/bot-test" });
    const res = { writeHead: () => {}, end: (json: string) => { body = JSON.parse(json); } };
    const controller = new DocumentsController({ inbox, replyEngine: engine } as never) as any;
    await controller.postApiBotTest(req, res);
    return body;
  };
  const search = async () => [{ source: "ao.txt", text: "Có áo thun", strong: true }, { source: "cu.txt", text: "đoạn yếu", strong: false }];
  await withAi(() => ({ content: "dạ có" }), async () => {
    const ok = await ask({ search });
    assert.deepEqual(ok, { reply: "dạ có", sources: [], reason: "", passages: [{ source: "ao.txt", text: "Có áo thun" }] });
    assert.match((await ask({ config: { enabled: false } })).reason, /Bot đang tắt/);
    assert.match((await ask({ config: { activeHours: "00:00-00:00" } })).reason, /Ngoài giờ hoạt động/);
    const noSource = await ask({}, "giá bao nhiêu vậy shop");
    assert.equal(noSource.reply, "CHỜ");
    assert.match(noSource.reason, /không hỏi AI/);
  });
  await withAi(() => ({ status: 401 }), async () => {
    const failed = await ask({ search });
    assert.equal(failed.reply, null);
    assert.match(failed.reason, /Gọi AI bị lỗi: lỗi 401/);
    assert.equal(failed.passages.length, 1);
  });
  await withAi(() => ({ content: "" }), async () => {
    assert.match((await ask({ search })).reason, /câu trống/);
  });
});

test("INT-01/I2: HTTP 200 mà không có chữ nào cũng là AI hỏng: thử model dự phòng, rồi báo cần người", async () => {
  for (const content of ["", "<think>đang nghĩ", "[[NHO: Tên=A]]"]) {
    await withAi(() => ({ content }), async (calls) => {
      const { engine, messages } = makeEngine({ config: { model: "chinh", fallbackModel: "phu", onErrorReply: "Xin lỗi" } });
      assert.equal(await engine.reply("web", "u", "Bên em có bán áo không ạ?"), "Xin lỗi", content);
      assert.deepEqual(calls.map((c) => c.model), ["chinh", "phu"], content);
      assert.match(engine.apiError, /câu trống/);
      assert.deepEqual(messages.map((m) => m.role), ["customer", "bot", "error"]);
    });
  }
});

test("INT-01/M2: chạy thử bot bị lỗi không bật cảnh báo khách thật", async () => {
  await withAi(() => ({ status: 500 }), async () => {
    const { engine } = makeEngine();
    await engine.reply("sandbox", "u", "Bên em có bán áo không ạ?");
    assert.equal(engine.apiError, "");
  });
});

test("INT-01/I3: câu báo lỗi đã gửi nhưng cuộc chat vẫn được tính là khách đang chờ", withTestDb(async () => {
  const inbox = new Inbox(await openDatabase());
  await inbox.recordMessage("web", "u", { role: "customer", text: "hỏi" });
  await inbox.recordMessage("web", "u", { role: "bot", text: "Xin lỗi" });
  await inbox.recordMessage("web", "u", { role: "error", text: "Cần người trả lời khách." });
  await inbox.recordMessage("web", "u", { role: "note", text: "ghi chú" });
  assert.equal((await inbox.listConversations())[0].last_role, "customer");
  await inbox.recordMessage("web", "u", { role: "staff", text: "Dạ" });
  assert.equal((await inbox.listConversations())[0].last_role, "staff");
}));

test("RAG-11: mỗi tin khách để lại một dòng quyết định, không chứa nội dung tin", withTestDb(async () => {
  const inbox = new Inbox(await openDatabase());
  await withAi((body) => (body.cau.includes("hỏng") ? { status: 401 } : { content: "dạ" }), async () => {
    for (const [question, messageId] of [["shop ơi cho hỏi", "m1"], ["giá áo bao nhiêu", "m2"], ["câu làm hỏng nhé", "m3"]]) {
      const { engine } = makeEngine({ config: { model: "chinh" } });
      Object.assign(engine, { inbox });
      await engine.reply("web", "u", question, { messageId });
    }
  });
  const rows = (await inbox.recentDecisions()).reverse();
  assert.deepEqual(rows.map((r) => [r.message_id, r.outcome]), [["m1", "tra-loi"], ["m2", "cau-cho"], ["m3", "error"]]);
  assert.equal(rows[0].model, "chinh");
  assert.doesNotMatch(JSON.stringify(rows), /cho hỏi|giá áo|câu làm/);
}));

test("ARC-06: tin xử lý hỏng được đếm cho Cảnh báo, hết lượt thử vẫn còn đó", withTestDb(async () => {
  const db = await openDatabase();
  for (let boot = 0; boot < 5; boot++) {
    const incoming = openIncoming(db);
    incoming.on("web", async () => { throw new Error("CSDL bận"); });
    if (!boot) await (await incoming.accept("web", [{ a: 1 }]))().catch(() => {});
    else await (await incoming.pending(() => {}))();
  }
  assert.deepEqual(await openIncoming(db).failed(), { count: 1, error: "CSDL bận" });
}));
