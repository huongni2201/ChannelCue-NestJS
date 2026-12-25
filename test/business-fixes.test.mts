import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb, withSchema } from './helpers/db.mts';

const { initializeStore, getDb, flushDb } = await import('../dist/backend/infrastructure/store.js');
const guard = await import('../dist/backend/modules/social/accounts/guard.js');
const care = await import('../dist/backend/modules/social/social/customer-care.js');
const { bindZaloPersonal } = await import('../dist/backend/modules/chat-hub/public-api.mjs');
const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { Erp } = await import('../dist/backend/modules/chat-hub/domain/erp.mjs');
const { ReplyEngine } = await import('../dist/backend/modules/chat-hub/domain/reply-engine.mjs');

const withDb = (fn: (erp: InstanceType<typeof Erp>) => Promise<void>) =>
  withTestDb(async (schema) => withSchema(schema, async () => {
    const db = await openDatabase();
    try { await fn(new Erp(db, { log: () => {} })); } finally { await db.close(); }
  }));

test('trả lời khách có hạn mức riêng, không ăn vào hạn mức đăng bài và nhắn chủ động', withTestDb(async () => {
  await initializeStore();
  getDb().accounts = [{ id: 'a1', platform: 'facebook' }];
  for (let i = 0; i < 10; i++) guard.recordAction('a1', `u${i}`, { kind: 'reply' });
  guard.checkAccount('a1');
  guard.checkAccount('a1', Date.now(), { kind: 'dm' });
  guard.checkAccount('a1', Date.now(), { kind: 'reply' });
  for (let i = 0; i < 10; i++) guard.recordAction('a1', `v${i}`, { kind: 'reply' });
  assert.throws(() => guard.checkAccount('a1', Date.now(), { kind: 'reply' }), /20 lượt/);
  await flushDb();
}));

const greeting = { id: 'i1', accountId: 'a1', platform: 'facebook', kind: 'message', threadId: 't1', status: 'new', text: 'chào shop', suggestion: 'Dạ chào ạ' };

test('gửi tự động lỗi: tin vẫn "mới", chuyển sang chờ người duyệt kèm lý do', withTestDb(async () => {
  await initializeStore();
  const unbind = bindZaloPersonal(() => false);
  try {
    care.setCareMode('automatic');
    getDb().inbox = [{ ...greeting, createdAt: new Date().toISOString() }];
    await care.autoTick({ sendReply: async () => { throw new Error('không thấy ô nhập'); } });
    assert.equal(getDb().inbox[0].status, 'new');
    const [pending] = care.listPending();
    assert.equal(pending.auto, false);
    assert.match(String(pending.note), /gửi tự động lỗi: không thấy ô nhập/);
    await flushDb();
  } finally { unbind(); }
}));

test('lỗi chắc chắn chưa gửi (chưa kết nối): hoãn rồi thử lại, không gắn lỗi vĩnh viễn', withTestDb(async () => {
  await initializeStore();
  const unbind = bindZaloPersonal(() => false);
  try {
    care.setCareMode('automatic');
    getDb().inbox = [{ ...greeting, createdAt: new Date().toISOString() }];
    await care.autoTick({ sendReply: async () => { throw Object.assign(new Error('Zalo chưa kết nối'), { notSent: true }); } });
    assert.equal(care.listPending()[0].auto, false);
    getDb().inbox[0].autoRetryAt = new Date(Date.now() - 1000).toISOString();
    assert.equal(care.listPending()[0].auto, true);
    await flushDb();
  } finally { unbind(); }
}));

const product = { db: 'revidapi-erp', store: 'products', id: 'sp1', v: { id: 'sp1', code: 'AO1', name: 'Áo thun trắng', salePrice: 120000, stock: 5 } };
const contacts = (erp: InstanceType<typeof Erp>) => erp.readAll('revidapi-crm', 'contacts');
const orders = (erp: InstanceType<typeof Erp>) => erp.readAll('revidapi-erp', 'orders');
const say = (erp: InstanceType<typeof Erp>, id: string, text: string, name = '') => erp.recordChatMessage('web', id, { role: 'customer', text, name });

test('CRM: trùng tên không gộp; trùng số điện thoại (0 hay +84) thì gộp', withDb(async (erp) => {
  await say(erp, 'u1', 'alo', 'Lan');
  await say(erp, 'u2', 'alo', 'Lan');
  assert.equal((await contacts(erp)).length, 2);
  await say(erp, 'u3', 'số em 0912345678', 'Mai');
  await say(erp, 'u4', 'số em +84912345678', 'Mai khác');
  assert.equal((await contacts(erp)).length, 3);
}));

test('Sheet: không xoá khách tạo từ chat; mất quá nửa số dòng thì chờ xác nhận', withDb(async (erp) => {
  await say(erp, 'u1', 'số em 0912345678', 'Lan');
  await erp.importCsv('Tên,SĐT\nLan,0912345678\n', 'contacts', 'sheet#0');
  await erp.importCsv('Tên,SĐT\nHoa,0987654321\n', 'contacts', 'sheet#0');
  assert.deepEqual((await contacts(erp)).map((c) => c.name).sort(), ['Hoa', 'Lan']);

  const rows = (n: number) => 'Mã,Tên,Giá\n' + Array.from({ length: n }, (_, i) => `M${i},Hàng ${i},1000`).join('\n');
  await erp.importCsv(rows(12), 'products', 'sheet#1');
  await assert.rejects(erp.importCsv(rows(2), 'products', 'sheet#1'), /chưa xoá/);
  assert.equal((await erp.readAll('revidapi-erp', 'products')).length, 12);
  await erp.importCsv(rows(2), 'products', 'sheet#1', { allowMassDelete: true });
  assert.equal((await erp.readAll('revidapi-erp', 'products')).length, 2);
}));

test('đơn chờ: câu phủ định hoặc câu hỏi không ra đơn', withDb(async (erp) => {
  await erp.writeMany([product], 'test');
  for (const [i, text] of ['mình chưa mua áo thun trắng đâu', 'áo thun trắng đặt online được không?', 'muốn mua áo thun trắng quá', 'không lấy áo thun trắng nữa'].entries()) await say(erp, `n${i}`, text);
  assert.equal((await orders(erp)).length, 0);
  await say(erp, 'y1', 'chốt áo thun trắng');
  await say(erp, 'y2', 'mua áo thun trắng, sđt 0912345678');
  assert.equal((await orders(erp)).length, 2);
}));

test('đơn chờ: khách đổi số lượng thì cập nhật; nhân viên đã sửa đơn thì giữ nguyên', withDb(async (erp) => {
  await erp.writeMany([product], 'test');
  await say(erp, 'u1', 'chốt 2 cái áo thun trắng');
  await say(erp, 'u1', 'đổi lại chốt 3 cái áo thun trắng');
  let [order] = await orders(erp);
  assert.equal((await orders(erp)).length, 1);
  assert.equal(order.lines[0].quantity, 3);
  await erp.writeMany([{ db: 'revidapi-erp', store: 'orders', id: order.id, v: { ...order, lines: [{ ...order.lines[0], price: 100000 }] } }], 'test');
  await say(erp, 'u1', 'chốt 5 cái áo thun trắng');
  [order] = await orders(erp);
  assert.equal(order.lines[0].quantity, 3);
}));

test('khách nhắn liền 3 tin: bot gọi AI một lần với đủ 3 tin', async () => {
  const asked: string[] = [];
  const inbox = {
    recordMessage: async (c: string, id: string) => `${c}:${id}`, isTakenOver: async () => false, getConversation: async () => ({}),
    recentMessages: async () => [], readMemory: async () => ({}), saveMemory: async () => ({}), saveLesson: async () => {},
  };
  const engine = new ReplyEngine({ getConfig: () => ({ enabled: true }), patchConfig: () => {}, knowledgeBase: { search: async () => [{ source: 'gia.txt', text: 'giá 100k' }], list: async () => [] }, inbox, logEvent: () => {}, tickets: {} });
  engine.quietMs = 40;
  engine.answerWithAi = async (turn: Record<string, any>) => { asked.push(turn.incomingText); return 'dạ'; };
  const answers = await Promise.all(['cho hỏi', 'áo thun', 'giá sao'].map((t) => engine.reply('web', 'u1', t)));
  assert.deepEqual(answers, [null, null, 'dạ']);
  assert.deepEqual(asked, ['cho hỏi\náo thun\ngiá sao']);
});
