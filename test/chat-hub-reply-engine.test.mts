import assert from 'node:assert/strict';
import { test } from 'node:test';

// Lưới an toàn cho các luồng nghiệp vụ không đi qua HTTP: ReplyEngine, báo cáo/lệnh việc của chủ.
const { withTestDb } = await import('./helpers/db.mts');
const { flushDb, getDb, initializeStore } = await import('../dist/backend/infrastructure/store.js');
const { addField, runInField } = await import('../dist/backend/infrastructure/fields.js');
const { http } = await import('../dist/backend/modules/chat-hub/lib/http.mjs');
const { ReplyEngine } = await import('../dist/backend/modules/chat-hub/domain/reply-engine.mjs');
const { buildReport, parseTaskCommand, remindDueSoon } = await import('../dist/backend/modules/chat-hub/domain/owner-report.mjs');

type Msg = { channel: string; contactId: string; role: string; text: string };

function makeEngine(configPatch: Record<string, unknown> = {}, kb: { search?: () => Promise<unknown[]>; list?: () => Promise<unknown[]>; version?: () => Promise<string>; offline?: boolean } = {}) {
  const config: Record<string, unknown> = { enabled: true, apiBaseUrl: 'http://api.test', apiKey: 'key', ...configPatch };
  const messages: Msg[] = [];
  const lessons: unknown[][] = [];
  const memories: unknown[][] = [];
  const sent: unknown[][] = [];
  const inbox = {
    recordMessage: async (channel: string, contactId: string, o: { role: string; text: string }) => { messages.push({ channel, contactId, role: o.role, text: o.text }); return `${channel}:${contactId}`; },
    isTakenOver: async () => false,
    hasSeen: async () => false,
    markSeen: async () => true,
    getConversation: async () => ({}),
    recentMessages: async () => [],
    readMemory: async () => ({}),
    saveMemory: async (p: string, m: unknown) => { memories.push([p, m]); return m; },
    saveLesson: async (...a: unknown[]) => { lessons.push(a); },
    addNote: async () => {},
  };
  const knowledgeBase = { ...kb, search: kb.search ?? (async () => []), list: kb.list ?? (async () => []) };
  const tickets = { create: async () => ({ ticketNo: 1001 }), get: async () => null, close: async () => {} };
  const engine = new ReplyEngine({ getConfig: () => config, patchConfig: (p: object) => Object.assign(config, p), knowledgeBase, inbox, logEvent: () => {}, tickets });
  engine.quietMs = 0;
  engine.sendVia = async (...a: unknown[]) => { sent.push(a); };
  return { engine, config, messages, lessons, sent, memories };
}

test('reply: câu khớp "hỏi nhanh" trả ngay, không gọi AI, ghi tin khách + tin bot', async () => {
  const { engine, messages } = makeEngine({ quickReplies: [{ when: 'giờ mở cửa|mấy giờ mở', reply: '8h-21h hằng ngày ạ' }] });
  const answer = await engine.reply('web', 'u1', 'Giờ mở cửa thế nào?');
  assert.equal(answer, '8h-21h hằng ngày ạ');
  assert.deepEqual(messages.map((m) => m.role), ['customer', 'bot']);
});

test('reply: gọi AI qua HTTP, trả nội dung và ghi tin bot', async () => {
  const realPost = http.post;
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  http.post = (async (url: string, body: Record<string, unknown>) => {
    calls.push({ url, body });
    return { status: 200, data: { choices: [{ message: { content: 'Dạ shop có ạ' } }], usage: { prompt_tokens: 3, completion_tokens: 2 } } };
  }) as never;
  try {
    const { engine, messages } = makeEngine();
    const answer = await engine.reply('telegram', '42', 'Bên em có bán áo không ạ?');
    assert.equal(answer, 'Dạ shop có ạ');
    assert.equal(calls[0].url, 'http://api.test/v1/kenh-chat/tra-loi');
    assert.equal(calls[0].body.kenh, 'telegram');
    assert.deepEqual(messages.map((m) => m.role), ['customer', 'bot']);
  } finally { http.post = realPost; }
});

test('reply: tin trùng messageId bị bỏ; bot tắt thì không trả lời', async () => {
  const dup = makeEngine({ quickReplies: [{ when: 'greeting', reply: 'xin chào' }] });
  assert.equal(await dup.engine.reply('web', 'u', 'greeting', { messageId: 'm1' }), 'xin chào');
  assert.equal(await dup.engine.reply('web', 'u', 'greeting', { messageId: 'm1' }), null);
  const off = makeEngine({ enabled: false });
  assert.equal(await off.engine.reply('web', 'u', 'xin chào bạn'), null);
});

test('reply: tài liệu không có đoạn khớp thì ghi bài học "thieu" và hỏi chủ kèm số vé', async () => {
  const { engine, sent, lessons } = makeEngine(
    { askOwnerWhenUnsure: true, ownerChannel: { channel: 'telegram', contactId: '99' } },
    { list: async () => [{ name: 'a.txt', chars: 10 }] },
  );
  const answer = await engine.reply('zalo', 'c1', 'Bên em có ship COD không?');
  assert.match(answer, /kiểm tra lại/);
  assert.equal(lessons[0][2], 'missing');
  assert.equal(sent[0][0], 'telegram');
  assert.match(String(sent[0][2]), /#1001/);
});

function mockFetch(handler: (body: Record<string, unknown>) => { status?: number; content?: string } | Error) {
  const calls: Record<string, unknown>[] = [];
  const realPost = http.post;
  http.post = (async (_url: string, body: Record<string, unknown>) => {
    calls.push(body);
    const out = handler(body);
    if (out instanceof Error) throw out;
    const status = out.status ?? 200;
    return { status, data: (status < 400 ? { choices: [{ message: { content: out.content } }], usage: { prompt_tokens: 3, completion_tokens: 2 } } : { error: { message: 'lỗi ' + status } }) };
  }) as never;
  return { calls, restore: () => { http.post = realPost; } };
}

test('reply: ngoài giờ làm việc trả câu ngoài giờ, không gọi AI', async () => {
  const { engine, messages } = makeEngine({ activeHours: '00:00-00:00', afterHoursReply: 'Shop nghỉ rồi ạ' });
  assert.equal(await engine.reply('web', 'u', 'shop ơi còn hàng không'), 'Shop nghỉ rồi ạ');
  assert.deepEqual(messages.map((m) => m.role), ['customer', 'bot']);
});

test('reply: AI quá hạn (không có mã HTTP) thì thử model dự phòng', async () => {
  const f = mockFetch((body) => (body.model === 'chinh' ? new Error('timeout') : { content: 'Dạ có ạ' }));
  try {
    const { engine } = makeEngine({ model: 'chinh', fallbackModel: 'phu' });
    assert.equal(await engine.reply('web', 'u', 'Bên em có bán áo không ạ?'), 'Dạ có ạ');
    assert.deepEqual(f.calls.map((c) => c.model), ['chinh', 'phu']);
  } finally { f.restore(); }
});

test('reply: lỗi 403, 402 → bot im; lỗi khác → câu khi lỗi; lỗi nào cũng báo apiError', async () => {
  for (const [status, expectAnswer] of [[403, null], [402, null], [500, 'Xin lỗi, lỗi rồi']] as const) {
    const f = mockFetch(() => ({ status }));
    try {
      const { engine } = makeEngine({ onErrorReply: 'Xin lỗi, lỗi rồi' });
      assert.equal(await engine.reply('web', 'u', 'Bên em có bán áo không ạ?'), expectAnswer, 'status ' + status);
      assert.match(engine.apiError, new RegExp('lỗi ' + status), 'apiError ' + status);
    } finally { f.restore(); }
  }
});

test('reply: ghi nhớ SĐT/tên khách tự xưng; dòng [[NHO:]] của model được tách khỏi câu trả lời và lưu', async () => {
  const f = mockFetch(() => ({ content: 'Dạ em ghi nhận ạ [[NHO: Size=M; Màu=không]]' }));
  try {
    const { engine, memories } = makeEngine();
    assert.equal(await engine.reply('web', 'u', 'em tên là Lan, sđt 0912 345 678'), 'Dạ em ghi nhận ạ');
    assert.deepEqual(memories[0], ['web:u', { 'SĐT': '0912345678', 'Tên': 'Lan' }]);
    assert.deepEqual(memories[1], ['web:u', { Size: 'M' }]);
    assert.equal((f.calls[0].ghi_nho as Record<string, string>)['Tên'], 'Lan');
  } finally { f.restore(); }
});

test('reply: tắt bot trong lúc AI đang nghĩ (cấu hình thay bằng đối tượng mới) thì không trả lời', async () => {
  const { engine, config, messages } = makeEngine();
  let current: Record<string, unknown> = config;
  Object.assign(engine, { getConfig: () => current });
  engine.callApi = async () => { current = { ...current, enabled: false }; return { text: 'Dạ có ạ', tokens: 1 }; };
  assert.equal(await engine.reply('web', 'u', 'xin chào bạn'), null);
  assert.deepEqual(messages.map((m) => m.role), ['customer']);
});

test('reply: tắt bot trong lúc tìm tài liệu thì không gửi cả câu "chờ em"', async () => {
  const { engine, config, messages } = makeEngine();
  let current: Record<string, unknown> = config;
  Object.assign(engine, { getConfig: () => current });
  engine.searchDocuments = async () => { current = { ...current, enabled: false }; return { passages: [], tokens: 0 }; };
  assert.equal(await engine.reply('web', 'u', 'Giá bao nhiêu vậy?'), null);
  assert.deepEqual(messages.map((m) => m.role), ['customer']);
});

test('handleOwnerMessage: mã nối chủ ghi ownerChannel; người lạ không phải chủ thì undefined', async () => {
  const { engine, config } = makeEngine({ ownerCode: 'NOICHU' });
  assert.equal(await engine.handleOwnerMessage('zalo', 'o1', 'hello', 'Ai đó'), undefined);
  assert.match(await engine.handleOwnerMessage('zalo', 'o1', 'noichu', 'Chủ'), /Đã nối/);
  assert.deepEqual((config.ownerChannel as { channel: string; contactId: string }).contactId, 'o1');
});

// ---- báo cáo và lệnh việc của chủ ----
function fakeErp(tasks: object[] = []) {
  const writes: unknown[][] = [];
  const staff = [{ id: 'nv1', name: 'Nguyễn Lan', code: 'NV01' }];
  return {
    writes,
    readAll: async (_db: string, store: string) => (store === 'staff' ? staff : store === 'tasks' ? tasks : []),
    writeMany: async (...a: unknown[]) => { writes.push(a); },
  };
}

test('parseTaskCommand: #viec tạo việc giao đúng người, #ds liệt kê, #xong đóng việc', async () => {
  const erp = fakeErp();
  const created = await parseTaskCommand(erp, '#viec Gọi nhà cung cấp @Lan 30/10', Date.UTC(2026, 9, 1)) as { answer: string; task: { assigneeId: string; deadline: string } };
  assert.match(created.answer, /Đã tạo việc/);
  assert.equal(created.task.assigneeId, 'nv1');
  assert.equal(created.task.deadline, '2026-10-30');
  assert.equal(erp.writes.length, 1);

  const open = fakeErp([{ id: 'cv-abcd', name: 'Đóng sổ', status: 'todo', assigneeId: 'nv1', deadline: '2026-10-30' }]);
  assert.match(String(await parseTaskCommand(open, '#ds', Date.now())), /Đóng sổ/);
  const done = await parseTaskCommand(open, '#xong abcd', Date.now()) as { answer: string };
  assert.match(done.answer, /Đã đánh dấu xong/);
  assert.equal(await parseTaskCommand(open, 'tin thường', Date.now()), null);
});

test('buildReport và remindDueSoon: dựng báo cáo, nhắc việc tới hạn ngày mai đúng một lần', async () => {
  const now = Date.UTC(2026, 9, 29, 3);
  const tomorrow = '2026-10-30';
  const erp = fakeErp([{ id: 'cv-1234', name: 'Nộp thuế', status: 'todo', assigneeId: 'nv1', deadline: tomorrow }]);
  assert.match(await buildReport(erp, 'evening', now), /Tổng kết ngày/);
  const reminded = new Set<string>();
  assert.match(String(await remindDueSoon(erp, now, reminded)), /Nộp thuế/);
  assert.equal(await remindDueSoon(erp, now, reminded), null);
});

test('reply: chỉ có bằng chứng yếu thì không đưa vào AI, câu hỏi giá trả câu chờ', async () => {
  const f = mockFetch(() => ({ content: '35.000đ ạ' }));
  try {
    const { engine, lessons } = makeEngine({ waitingReply: 'Để em kiểm tra ạ' }, { search: async () => [{ source: 'ship.txt', text: 'Toàn quốc 35.000đ', strong: false }] });
    assert.equal(await engine.reply('web', 'w', 'Phí ship bao nhiêu vậy shop?'), 'Để em kiểm tra ạ');
    assert.equal(f.calls.length, 0);
    assert.equal(lessons.length, 1);
  } finally { f.restore(); }
});

test('reply: đoạn yếu không lọt vào câu gửi cùng đoạn mạnh', async () => {
  const f = mockFetch(() => ({ content: 'Dạ 2-3 ngày ạ' }));
  try {
    const { engine } = makeEngine({}, { search: async () => [{ source: 'ship.txt', text: 'giao 2-3 ngày', strong: true }, { source: 'khac.txt', text: 'CHƯA XÁC THỰC', strong: false }] });
    await engine.reply('web', 'x', 'Ship bao lâu vậy shop?');
    assert.deepEqual(f.calls[0].doan, ['[TÀI LIỆU: ship.txt]\ngiao 2-3 ngày']);
  } finally { f.restore(); }
});

test('searchDocuments: chế độ local không gọi AI mở rộng từ khoá', async () => {
  const { engine } = makeEngine({}, { list: async () => [{ name: 'a' }], offline: true });
  let calls = 0;
  engine.callApi = async () => { calls++; return { text: 'x', tokens: 1 } as never; };
  assert.deepEqual(await engine.searchDocuments({}, 'gì đó'), { passages: [], tokens: 0 });
  assert.equal(calls, 0);
});

test('searchDocuments: chỉ có đoạn yếu vẫn mở rộng từ khoá để tìm bằng chứng mạnh', async () => {
  const { engine } = makeEngine({}, {
    list: async () => [{ name: 'a' }],
    search: (async (_q: string, extra: string[] = []) => [{ source: 'a', text: extra.length ? 'mạnh' : 'yếu', strong: extra.length > 0 }]) as never,
  });
  engine.callApi = async () => ({ text: 'bông', tokens: 1 }) as never;
  assert.deepEqual((await engine.searchDocuments({}, 'có cotton không')).passages.map((p) => p.text), ['mạnh']);
});

test('reply: đang dừng khẩn cấp thì bot ghi tin khách nhưng không trả lời; khung thử bot vẫn chạy', async () => {
  const { engine, messages } = makeEngine({ quickReplies: [{ when: 'greeting', reply: 'xin chào' }] });
  engine.isPaused = () => true;
  assert.equal(await engine.reply('web', 'u', 'greeting'), null);
  assert.deepEqual(messages.map((m) => m.role), ['customer']);
  assert.equal(await engine.reply('sandbox', 'u', 'greeting'), 'xin chào');
});

test('nhóm: hai người nhắn gần nhau thì email của người nào lưu đúng người đó', async () => {
  const { engine, memories } = makeEngine();
  engine.quietMs = 30;
  engine.callApi = async () => ({ text: 'Dạ', tokens: 1 }) as never;
  const say = (senderId: string, text: string) => engine.reply('zalo', 'g1', text, { kind: 'group', senderId, senderName: senderId });
  await Promise.all([say('A', 'alice@example.test'), say('B', 'hello')]);
  assert.deepEqual(memories.filter(([, m]) => JSON.stringify(m).includes('alice@')).map(([who]) => who), ['zalo:A']);
});

test('reply: Page lĩnh vực khác hoặc chưa gán thì lưu tin nhưng không trả lời; Page mặc định vẫn trả lời', withTestDb(async () => {
  await initializeStore();
  const fashion = addField('Thời trang').id;
  getDb().pageFields = { p1: 'default', p2: fashion };
  const f = mockFetch(() => ({ content: 'Dạ giá 100k ạ' }));
  try {
    const { engine, config, messages, sent } = makeEngine(
      { askOwnerWhenUnsure: true, ownerChannel: { channel: 'telegram', contactId: '99' } },
      { search: async () => [{ source: 'gia.txt', text: 'giá 100k', strong: true }], list: async () => [{ name: 'gia.txt', chars: 10 }] },
    );
    for (const contact of ['p2:khach1', 'p3:khach1']) {
      const trace: { reason?: string } = {};
      assert.equal(await engine.reply('fb', contact, 'giá bao nhiêu', { trace }), null, contact);
      assert.equal(trace.reason, 'Page này thuộc lĩnh vực khác hoặc chưa gán lĩnh vực nên bot không trả lời.');
    }
    assert.equal(f.calls.length, 0);
    assert.equal(sent.length, 0);
    assert.deepEqual(messages.map((m) => [m.contactId, m.role]), [['p2:khach1', 'customer'], ['p3:khach1', 'customer']]);
    // Ngoài giờ cũng không gửi câu ngoài giờ sang Page đó.
    Object.assign(config, { activeHours: '00:00-00:00', afterHoursReply: 'Ngoài giờ ạ' });
    assert.equal(await engine.replyBlocker('fb:p2:khach1'), 'silent');
    Object.assign(config, { activeHours: '' });
    // Lượt chạy thừa hưởng lĩnh vực của request khác vẫn theo Page, không theo lĩnh vực đang chọn.
    assert.equal(await runInField(fashion, () => engine.reply('fb', 'p1:khach1', 'giá bao nhiêu')), 'Dạ giá 100k ạ');
    assert.equal(await runInField(fashion, () => engine.reply('fb', 'p2:khach2', 'giá bao nhiêu')), null);
    assert.equal(f.calls.length, 1);
  } finally { f.restore(); getDb().fields = []; await flushDb(); }
}));
