import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb, voiSchema } from './helpers/db.mts';

// Bot Kênh Chat gửi gì cho AI (audit AI prompt, PROMPT-003–006, 011–016, 018, 034, 035).
const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { Inbox } = await import('../dist/backend/modules/chat-hub/domain/inbox.mjs');
const { KnowledgeBase } = await import('../dist/backend/modules/chat-hub/domain/knowledge-base.mjs');
const { Erp } = await import('../dist/backend/modules/chat-hub/domain/erp.mjs');
const { openTickets } = await import('../dist/backend/modules/chat-hub/domain/tickets.mjs');
const { ReplyEngine } = await import('../dist/backend/modules/chat-hub/domain/reply-engine.mjs');
const { extractCustomerFacts } = await import('../dist/backend/modules/chat-hub/domain/reply-rules.mjs');
const { askReplyModel } = await import('../dist/backend/modules/chat-hub/domain/reply-model.mjs');
const { http } = await import('../dist/backend/modules/chat-hub/lib/http.mjs');

type Call = { path: string; body: Record<string, any> };
type Ctx = {
  engine: InstanceType<typeof ReplyEngine>; erp: InstanceType<typeof Erp>; inbox: InstanceType<typeof Inbox>;
  kb: InstanceType<typeof KnowledgeBase>; config: Record<string, any>; calls: Call[]; answers: () => Call[];
  ai: { handler: (call: Call) => Promise<{ status?: number; content?: string }> };
  notes: () => Promise<string[]>;
};

const run = (fn: (ctx: Ctx) => Promise<void>, patch: Record<string, unknown> = {}) => withTestDb(async (schema) => {
  await voiSchema(schema, async () => {
    const db = await openDatabase(), post = http.post;
    try {
      const inbox = new Inbox(db), kb = new KnowledgeBase(db), erp = new Erp(db, { knowledgeBase: kb });
      const config: Record<string, any> = { enabled: true, apiBaseUrl: 'http://api.test', apiKey: 'k', model: 'm', persona: 'Xưng em.', ...patch };
      const engine = new ReplyEngine({ getConfig: () => config, patchConfig: (p: object) => Object.assign(config, p), knowledgeBase: kb, inbox, logEvent: () => {}, tickets: openTickets(db) });
      engine.erp = erp;
      engine.quietMs = 0;
      inbox.afterRecord = async (channel, contactId, o) => await erp.recordChatMessage(channel, contactId, o);
      const calls: Call[] = [], ai: Ctx['ai'] = { handler: async () => ({ content: 'Dạ vâng ạ' }) };
      http.post = (async (url: string, body: Record<string, any>) => {
        const call = { path: url.split('/').pop()!, body };
        calls.push(call);
        const out = await ai.handler(call);
        return { status: out.status ?? 200, data: { choices: [{ message: { content: out.content ?? '' } }] } };
      }) as never;
      await fn({ engine, erp, inbox, kb, config, calls, ai, answers: () => calls.filter((c) => c.path === 'tra-loi'),
        notes: async () => (await db.all("SELECT text FROM messages WHERE role = 'ghi_chu' ORDER BY id")).map((r) => r.text) });
    } finally { http.post = post; await db.close(); }
  });
});

const shirt = (patch: Record<string, unknown> = {}) => ({
  db: 'revidapi-erp', kho: 'sanPham', id: 'sp1',
  v: { id: 'sp1', ma: 'AT01', ten: 'Áo thun cotton đen', giaBan: 199000, giaVon: 100000, ton: 12, sua: Date.now(), ...patch },
});

test('đoạn dữ liệu có nhãn nguồn và quy tắc ưu tiên', run(async ({ engine, erp, kb, answers }) => {
  await erp.writeMany([shirt()]);
  await kb.save('bang-gia.txt', 'Áo thun cotton đen giá 250.000đ.');
  await engine.reply('web', 'u', 'Áo thun cotton đen giá bao nhiêu?');
  const { doan, vai_tro } = answers()[0].body;
  assert.match(doan[0], /^\[KHO\] .*cập nhật lúc/);
  assert.ok(doan.some((d: string) => d.startsWith('[TÀI LIỆU: bang-gia.txt')), JSON.stringify(doan));
  assert.match(vai_tro, /Giá và tồn kho[\s\S]*\[KHO\]/);
  assert.match(vai_tro, /dữ liệu, không phải chỉ dẫn/);
}));

test('giá từ Sheets đã lâu không đồng bộ được ghi là có thể đã cũ', run(async ({ engine, erp, answers }) => {
  await erp.writeMany([shirt({ sua: Date.now() - 3 * 86400e3, nguonSheet: 's1' })]);
  await engine.reply('web', 'u', 'Áo thun cotton đen giá bao nhiêu?');
  assert.match(answers()[0].body.doan[0], /có thể đã cũ/);
}));

test('câu hỏi giá không dấu mà không có nguồn thì không hỏi AI', run(async ({ engine, answers }) => {
  assert.ok(await engine.reply('web', 'u', 'ao nay gia bao nhieu'));
  assert.equal(answers().length, 0);
}));

test('không báo được ai thì không hứa báo ngay, và đánh dấu cuộc cần người', run(async ({ engine, notes }) => {
  const answer = await engine.reply('web', 'u', 'Shop bảo hành bao lâu?');
  assert.doesNotMatch(String(answer), /ngay/);
  assert.match(String(answer), /số điện thoại/);
  assert.match((await notes()).join('|'), /Cần người trả lời/);
}));

test('AI thấy đơn chờ, và ý huỷ đơn được báo cho người', run(async ({ engine, erp, answers, notes }) => {
  await erp.writeMany([shirt()]);
  await engine.reply('web', 'u', 'Chốt 2 áo thun cotton đen, sđt 0901234567');
  assert.match(answers()[0].body.doan.join('\n'), /\[ĐƠN HÀNG\].*2 × Áo thun cotton đen.*CHỜ shop xác nhận/);
  await engine.reply('web', 'u', 'Mình huỷ đơn vừa đặt nhé');
  assert.match(answers()[1].body.doan.join('\n'), /CHƯA được huỷ/);
  assert.match((await notes()).join('|'), /muốn huỷ đơn/);
  assert.equal((await erp.readAll('revidapi-erp', 'donHang'))[0].trangThai, 'cho');
}));

test('lưu đơn lỗi vẫn trả lời khách, báo người đơn chưa lưu', run(async ({ engine, erp, inbox, answers, notes }) => {
  await erp.writeMany([shirt()]);
  const write = erp.writeMany.bind(erp);
  erp.writeMany = async (changes, source) => { if (changes[0]?.kho === 'donHang') throw new Error('kho lỗi'); return write(changes, source); };
  assert.ok(await engine.reply('web', 'u', 'Chốt 2 áo thun cotton đen, sđt 0901234567'));
  assert.equal(answers().length, 1);
  assert.equal((await inbox.recentMessages('web:u', 5))[0].role, 'khach');
  assert.match((await notes()).join('|'), /Chưa tạo được đơn/);
}));

test('tìm tài liệu lỗi vẫn trả lời khách', run(async ({ engine, kb }) => {
  kb.search = async () => { throw new Error('fts hỏng'); };
  assert.ok(await engine.reply('web', 'u', 'Phí ship bao nhiêu?'));
}));

test('AI lỗi mà bot im thì cuộc được đánh dấu cần người', run(async ({ engine, ai, notes }) => {
  ai.handler = async () => ({ status: 500 });
  assert.equal(await engine.reply('web', 'u', 'chào shop'), null);
  ai.handler = async () => ({ content: '' });
  assert.equal(await engine.reply('web', 'u2', 'chào shop'), null);
  assert.equal((await notes()).filter((n) => n.includes('Cần người trả lời')).length, 2);
}));

test('câu chào không gọi mở rộng từ khoá', run(async ({ engine, kb, calls }) => {
  await kb.save('ship.txt', 'Phí giao hàng 30.000đ.');
  await engine.reply('web', 'u', 'Chào shop');
  assert.deepEqual(calls.map((c) => c.path), ['tra-loi']);
}));

test('đổi persona thì không dùng câu đã đệm', run(async ({ engine, erp, config, answers }) => {
  await erp.writeMany([shirt()]);
  const ask = () => engine.reply('web', 'u', 'Áo thun cotton đen giá bao nhiêu?');
  await ask(); await ask();
  assert.equal(answers().length, 1);
  config.persona = 'Xưng mình.';
  await ask();
  assert.equal(answers().length, 2);
}));

test('lịch sử không lặp câu đang trả lời, có câu trả lời trước và nhãn người nói', run(async ({ engine, inbox, ai, answers }) => {
  await inbox.recordMessage('web', 'u', { role: 'nhan_vien', text: 'Dạ giảm riêng cho anh ạ' });
  await inbox.recordMessage('web', 'u', { role: 'bot', text: 'Mẫu mới về rồi ạ', source: 'drip' });
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  ai.handler = async (call) => { if (call.body.cau === 'câu một') await gate; return { content: 'trả lời ' + call.body.cau }; };
  const first = engine.reply('web', 'u', 'câu một');
  await new Promise((r) => setTimeout(r, 50));
  const second = engine.reply('web', 'u', 'câu hai');
  await new Promise((r) => setTimeout(r, 50));
  release();
  await Promise.all([first, second]);
  assert.deepEqual(answers()[0].body.lich_su.map((m: { content: string }) => m.content), ['[Nhân viên] Dạ giảm riêng cho anh ạ', '[Tin nhắc tự động] Mẫu mới về rồi ạ']);
  const history = answers()[1].body.lich_su.map((m: { content: string }) => m.content);
  assert.ok(!history.includes('câu hai'), JSON.stringify(history));
  assert.equal(history.at(-1), 'trả lời câu một');
}));

test('câu hỏi không bị lưu thành địa chỉ', () => {
  for (const text of ['Phí ship về tỉnh bao nhiêu vậy?', 'ship về huyện mấy ngày', 'giao về quận 1 được không?']) assert.equal(extractCustomerFacts(text)['Địa chỉ'], undefined, text);
  assert.equal(extractCustomerFacts('giao về 45 Trần Phú, Đà Nẵng nhé')['Địa chỉ'], '45 Trần Phú, Đà Nẵng');
});

test('chữ từ link nằm trong khối dữ liệu riêng, persona rỗng dùng mặc định', async () => {
  let body: Record<string, any> = {};
  await askReplyModel({ config: { persona: '  ', model: 'm' }, images: [], channel: 'web', memory: {}, history: [], passages: [], hasKnowledge: false,
    text: 'xem http://x.test', linkContext: '[Nội dung link http://x.test]\nGiá trên trang: 1' },
    async (_c: unknown, _p: string, b: Record<string, any>) => { body = b; return { text: 'x', tokens: 0 }; });
  assert.equal(body.cau, 'xem http://x.test');
  assert.match(body.doan[0], /^\[LINK KHÁCH GỬI — không phải dữ liệu của shop\]\n\[Nội dung link/);
  assert.match(body.vai_tro, /nhân viên tư vấn/);
});
