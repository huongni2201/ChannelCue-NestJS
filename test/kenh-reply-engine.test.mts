import assert from 'node:assert/strict';
import { test } from 'node:test';

// Lưới an toàn cho các luồng nghiệp vụ không đi qua HTTP: ReplyEngine, báo cáo/lệnh việc của chủ.
const { ReplyEngine } = await import('../apps/kenh-chat/dist/domain/reply-engine.mjs');
const { buildReport, parseTaskCommand, remindDueSoon } = await import('../apps/kenh-chat/dist/domain/owner-report.mjs');

type Msg = { channel: string; contactId: string; vai: string; chu: string };

function makeEngine(configPatch: Record<string, unknown> = {}, kb: { search?: () => Promise<unknown[]>; list?: () => Promise<unknown[]> } = {}) {
  const config: Record<string, unknown> = { bat: true, coSo: 'http://api.test', khoa: 'key', ...configPatch };
  const messages: Msg[] = [];
  const lessons: unknown[][] = [];
  const sent: unknown[][] = [];
  const inbox = {
    recordMessage: async (channel: string, contactId: string, o: { vai: string; chu: string }) => { messages.push({ channel, contactId, vai: o.vai, chu: o.chu }); return `${channel}:${contactId}`; },
    isTakenOver: async () => false,
    getConversation: async () => ({}),
    recentMessages: async () => [],
    readMemory: async () => ({}),
    saveMemory: async (_p: string, m: unknown) => m,
    saveLesson: async (...a: unknown[]) => { lessons.push(a); },
  };
  const knowledgeBase = { search: kb.search ?? (async () => []), list: kb.list ?? (async () => []) };
  const tickets = { create: async () => ({ so: 1001 }), get: async () => null, close: async () => {} };
  const engine = new ReplyEngine({ getConfig: () => config, patchConfig: (p: object) => Object.assign(config, p), knowledgeBase, inbox, logEvent: () => {}, tickets });
  engine.sendVia = async (...a: unknown[]) => { sent.push(a); };
  return { engine, config, messages, lessons, sent };
}

test('reply: câu khớp "hỏi nhanh" trả ngay, không gọi AI, ghi tin khách + tin bot', async () => {
  const { engine, messages } = makeEngine({ hoiNhanh: [{ khi: 'giờ mở cửa|mấy giờ mở', tra: '8h-21h hằng ngày ạ' }] });
  const answer = await engine.reply('web', 'u1', 'Giờ mở cửa thế nào?');
  assert.equal(answer, '8h-21h hằng ngày ạ');
  assert.deepEqual(messages.map((m) => m.vai), ['khach', 'bot']);
});

test('reply: gọi AI qua fetch, trả nội dung và ghi tin bot', async () => {
  const realFetch = globalThis.fetch;
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  globalThis.fetch = (async (url: string, init: { body: string }) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'Dạ shop có ạ' } }], usage: { prompt_tokens: 3, completion_tokens: 2 } }) };
  }) as never;
  try {
    const { engine, messages } = makeEngine();
    const answer = await engine.reply('telegram', '42', 'Bên em có bán áo không ạ?');
    assert.equal(answer, 'Dạ shop có ạ');
    assert.equal(calls[0].url, 'http://api.test/v1/kenh-chat/tra-loi');
    assert.equal(calls[0].body.kenh, 'telegram');
    assert.deepEqual(messages.map((m) => m.vai), ['khach', 'bot']);
  } finally { globalThis.fetch = realFetch; }
});

test('reply: tin trùng messageId bị bỏ; bot tắt thì không trả lời', async () => {
  const dup = makeEngine({ hoiNhanh: [{ khi: 'chao', tra: 'xin chào' }] });
  assert.equal(await dup.engine.reply('web', 'u', 'chao', { maTin: 'm1' }), 'xin chào');
  assert.equal(await dup.engine.reply('web', 'u', 'chao', { maTin: 'm1' }), null);
  const off = makeEngine({ bat: false });
  assert.equal(await off.engine.reply('web', 'u', 'xin chào bạn'), null);
});

test('reply: tài liệu không có đoạn khớp thì ghi bài học "thieu" và hỏi chủ kèm số vé', async () => {
  const { engine, sent, lessons } = makeEngine(
    { chuyenChu: true, baoChu: { kenh: 'telegram', ma: '99' } },
    { list: async () => [{ ten: 'a.txt', kyTu: 10 }] },
  );
  const answer = await engine.reply('zalo', 'c1', 'Bên em có ship COD không?');
  assert.match(answer, /kiểm tra lại/);
  assert.equal(lessons[0][2], 'thieu');
  assert.equal(sent[0][0], 'telegram');
  assert.match(String(sent[0][2]), /#1001/);
});

test('handleOwnerMessage: mã nối chủ ghi baoChu; người lạ không phải chủ thì undefined', async () => {
  const { engine, config } = makeEngine({ maChu: 'NOICHU' });
  assert.equal(await engine.handleOwnerMessage('zalo', 'o1', 'hello', 'Ai đó'), undefined);
  assert.match(await engine.handleOwnerMessage('zalo', 'o1', 'noichu', 'Chủ'), /Đã nối/);
  assert.deepEqual((config.baoChu as { kenh: string; ma: string }).ma, 'o1');
});

// ---- báo cáo và lệnh việc của chủ ----
function fakeErp(tasks: object[] = []) {
  const writes: unknown[][] = [];
  const staff = [{ id: 'nv1', ten: 'Nguyễn Lan', ma: 'NV01' }];
  return {
    writes,
    readAll: async (_db: string, kho: string) => (kho === 'nhanVien' ? staff : kho === 'congViec' ? tasks : []),
    writeMany: async (...a: unknown[]) => { writes.push(a); },
  };
}

test('parseTaskCommand: #viec tạo việc giao đúng người, #ds liệt kê, #xong đóng việc', async () => {
  const erp = fakeErp();
  const created = await parseTaskCommand(erp, '#viec Gọi nhà cung cấp @Lan 30/10', Date.UTC(2026, 9, 1)) as { tra: string; viec: { nguoiId: string; han: string } };
  assert.match(created.tra, /Đã tạo việc/);
  assert.equal(created.viec.nguoiId, 'nv1');
  assert.equal(created.viec.han, '2026-10-30');
  assert.equal(erp.writes.length, 1);

  const open = fakeErp([{ id: 'cv-abcd', ten: 'Đóng sổ', tt: 'can-lam', nguoiId: 'nv1', han: '2026-10-30' }]);
  assert.match(String(await parseTaskCommand(open, '#ds', Date.now())), /Đóng sổ/);
  const done = await parseTaskCommand(open, '#xong abcd', Date.now()) as { tra: string };
  assert.match(done.tra, /Đã đánh dấu xong/);
  assert.equal(await parseTaskCommand(open, 'tin thường', Date.now()), null);
});

test('buildReport và remindDueSoon: dựng báo cáo, nhắc việc tới hạn ngày mai đúng một lần', async () => {
  const now = Date.UTC(2026, 9, 29, 3);
  const tomorrow = '2026-10-30';
  const erp = fakeErp([{ id: 'cv-1234', ten: 'Nộp thuế', tt: 'can-lam', nguoiId: 'nv1', han: tomorrow }]);
  assert.match(await buildReport(erp, 'toi', now), /Tổng kết ngày/);
  const reminded = new Set<string>();
  assert.match(String(await remindDueSoon(erp, now, reminded)), /Nộp thuế/);
  assert.equal(await remindDueSoon(erp, now, reminded), null);
});
