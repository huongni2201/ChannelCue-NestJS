// Hồi quy đợt sửa lỗi tích hợp của bot chat: chốt nguồn, lỗi AI, ngữ cảnh, khung thử bot.
import assert from "node:assert/strict";
import { test } from "node:test";

const { http } = await import("../dist/backend/modules/chat-hub/lib/http.mjs");
const { ReplyEngine } = await import("../dist/backend/modules/chat-hub/domain/reply-engine.mjs");

type Out = { status?: number; content?: string } | Error;

function makeEngine({ config: patch = {} as Record<string, unknown>, docs = [] as object[], search = async (_q: string) => [] as object[] } = {}) {
  const config: Record<string, unknown> = { enabled: true, apiBaseUrl: "http://api.test", apiKey: "key", waitingReply: "CHỜ", ...patch };
  const messages: { role: string; text: string; source?: string }[] = [];
  const inbox = {
    recordMessage: async (channel: string, contactId: string, m: { role: string; text: string; source?: string }) => { messages.push(m); return `${channel}:${contactId}`; },
    isTakenOver: async () => false, getConversation: async () => ({}), recentMessages: async () => [],
    readMemory: async () => ({}), saveMemory: async (_p: string, m: unknown) => m, saveLesson: async () => {},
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
    ["bn tien vay shop", true], ["ib gia em voi", true], ["cai nay bn", true], ["dạ shop ơi\ngia sao", true],
    ["nhà em gia đình đông người", false], ["nha em gia dinh dong nguoi", false], ["em muốn tham gia nhóm", false],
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
