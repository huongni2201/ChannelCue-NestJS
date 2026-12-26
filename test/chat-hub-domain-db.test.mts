import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb, withSchema } from './helpers/db.mts';

// Lưới an toàn cho các lớp nghiệp vụ dùng DB của Kênh Chat: Inbox, KnowledgeBase, Erp, tickets.
const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { Inbox } = await import('../dist/backend/modules/chat-hub/domain/inbox.mjs');
const { KnowledgeBase } = await import('../dist/backend/modules/chat-hub/domain/knowledge-base.mjs');
const { Erp } = await import('../dist/backend/modules/chat-hub/domain/erp.mjs');
const { openTickets } = await import('../dist/backend/modules/chat-hub/domain/tickets.mjs');

const withDb = (fn: (db: Awaited<ReturnType<typeof openDatabase>>) => Promise<void>) =>
  withTestDb(async (schema) => {
    await withSchema(schema, async () => {
      const db = await openDatabase();
      try { await fn(db); } finally { await db.close(); }
    });
  });

test('Inbox: recordMessage chỉ đọc hàng cuộc chat một lần dù có gắn thẻ + chia người + afterRecord', withDb(async (db) => {
  const inbox = new Inbox(db);
  inbox.autoTags = () => ['si'];
  inbox.pickAssignee = () => 'nv1';
  let seenName: string | undefined;
  inbox.afterRecord = async (_c: string, _id: string, o: { name?: string }) => { seenName = o.name; };
  let reads = 0;
  const get = db.get.bind(db);
  db.get = (sql: string, params: unknown[]) => { if (/FROM conversations WHERE key/.test(sql)) reads++; return get(sql, params); };
  await inbox.recordMessage('web', 'u9', { role: 'customer', text: 'giá sỉ?' });
  assert.equal(reads, 1);
  assert.equal(seenName ?? null, null);
  const conv = await inbox.getConversation('web:u9');
  assert.equal(conv.assignee, 'nv1');
  assert.deepEqual(JSON.parse(conv.tags), ['si']);
}));

test('Inbox: recordMessage tạo cuộc, tin chưa đọc, gắn thẻ và người phụ trách tự động', withDb(async (db) => {
  const inbox = new Inbox(db);
  inbox.autoTags = (text: string) => (/sỉ/i.test(text) ? ['si'] : []);
  inbox.pickAssignee = () => 'nv1';
  const key = await inbox.recordMessage('web', 'u1', { role: 'customer', text: 'Cho em giá sỉ với', name: 'Lan', kind: 'separate' });
  assert.equal(key, 'web:u1');
  const conv = await inbox.getConversation(key);
  assert.equal(conv.assignee, 'nv1');
  assert.deepEqual(JSON.parse(conv.tags), ['si']);
  assert.equal(conv.unread_count, 1);
  assert.equal((await inbox.listConversations('', 100, 'nv1')).length, 1);
  const [listed] = await inbox.listConversations('', 100, null);
  assert.deepEqual(Object.keys(listed).sort(), ['assignee', 'channel', 'contact_id', 'humanActive', 'human_takeover_until', 'key', 'kind', 'last_message', 'last_role', 'name', 'resolved', 'tags', 'unread_count', 'updated_at']);
  assert.deepEqual(listed.tags, ['si']);
  assert.equal(listed.last_role, 'customer');
  assert.equal((await inbox.listConversations('', 100, 'nv-khac')).length, 0);
  const messages = await inbox.listMessages(key);
  assert.equal(messages[0].text, 'Cho em giá sỉ với');
  assert.ok((await inbox.getConversation(key)).unread_count > 0, 'đọc tin không tự đánh dấu đã đọc');
  await inbox.markRead(key);
  assert.equal((await inbox.getConversation(key)).unread_count, 0);
  assert.equal((await inbox.recentMessages(key, 5)).length, 1);
}));

test('Inbox: removeTag gỡ đúng thẻ khỏi mọi cuộc trong một câu UPDATE, cuộc không dính thẻ giữ nguyên', withDb(async (db) => {
  const inbox = new Inbox(db);
  for (const id of ['a', 'b', 'c']) await inbox.recordMessage('web', id, { role: 'customer', text: 'xin chào' });
  await inbox.setTags('web:a', ['x', 'y']);
  await inbox.setTags('web:b', ['y']);
  await inbox.setTags('web:c', ['z']);
  const before = (await inbox.getConversation('web:c')).tags;
  await inbox.removeTag('y');
  const tags = async (id: string) => JSON.parse((await inbox.getConversation(`web:${id}`)).tags);
  assert.deepEqual(await tags('a'), ['x']);
  assert.deepEqual(await tags('b'), []);
  assert.equal((await inbox.getConversation('web:b')).tags, '[]');
  assert.equal((await inbox.getConversation('web:c')).tags, before);
}));

test('Inbox: takeOver/returnToBot, ghi nhớ khách, bài học chờ duyệt, ghi chú, thống kê', withDb(async (db) => {
  const inbox = new Inbox(db);
  const key = await inbox.recordMessage('zalo', 'z1', { role: 'customer', text: 'Còn hàng không?' });
  assert.equal(await inbox.isTakenOver(key), false);
  await inbox.takeOver(key, 5);
  assert.equal(await inbox.isTakenOver(key), true);
  await inbox.returnToBot(key);
  assert.equal(await inbox.isTakenOver(key), false);
  await inbox.saveMemory(key, { 'Tên': 'Lan' });
  assert.deepEqual(await inbox.readMemory(key), { 'Tên': 'Lan' });
  await inbox.saveLesson('ship COD không', 'Có ạ', 'pending', key);
  assert.equal((await inbox.listLessons('pending')).length, 1);
  await inbox.addNote(key, 'khách quen', 'Chủ shop');
  assert.ok((await inbox.listMessages(key)).some((m: { role: string }) => m.role === 'note'));
  assert.equal(typeof (await inbox.getStats(7)), 'object');
  assert.equal((await inbox.customers()).length, 1);
}));

test('KnowledgeBase: save → list → search → remove', withDb(async (db) => {
  const kb = new KnowledgeBase(db);
  await kb.save('ship.txt', 'Phí ship nội thành 20k, giao hàng toàn quốc 35k. Thanh toán COD được.');
  assert.equal((await kb.list()).length, 1);
  const found = await kb.search('phí ship nội thành bao nhiêu');
  assert.ok(found.length >= 1);
  await kb.remove('ship.txt');
  assert.equal((await kb.list()).length, 0);
}));

test('Erp: writeMany/readAll/readOne/countRecords, importCsv/exportCsv, findProducts', withDb(async (db) => {
  const logged: string[] = [];
  const erp = new Erp(db, { knowledgeBase: new KnowledgeBase(db), log: (kind: string) => { logged.push(kind); } });
  assert.equal(await erp.currentSeq(), 0);
  await erp.writeMany([{ db: 'revidapi-erp', store: 'products', id: 'sp1', v: { id: 'sp1', code: 'AO1', name: 'Áo thun trắng', salePrice: 120000, stock: 5 } }], 'test');
  assert.equal((await erp.readOne('revidapi-erp', 'products', 'sp1')).name, 'Áo thun trắng');
  assert.equal((await erp.readAll('revidapi-erp', 'products')).length, 1);
  assert.ok((await erp.currentSeq()) >= 1);
  assert.ok((await erp.catalogVersion()) >= 1);
  const since = await erp.changesSince(0);
  assert.equal(since.changes.length, 1);
  assert.equal((await erp.listProducts()).length, 1);
  const hit = await erp.findProducts('áo thun trắng giá bao nhiêu');
  assert.match(hit.text, /Áo thun trắng/);

  await erp.importCsv('Mã,Tên,Giá bán,Tồn\nQ1,Quần jean,300000,3\nQ2,Quần kaki,250000,0\n', 'products');
  assert.equal((await erp.readAll('revidapi-erp', 'products')).length, 3);
  assert.match(await erp.exportCsv('revidapi-erp', 'products'), /Quần jean/);
  await erp.writeMany([{ db: 'revidapi-erp', store: 'products', id: 'sp1', v: null }], 'test');
  assert.equal((await erp.readAll('revidapi-erp', 'products')).length, 2);
}));

test('Erp.recordChatMessage tạo liên hệ CRM + hội thoại; khách chốt thì có đơn chờ duyệt', withDb(async (db) => {
  const erp = new Erp(db, { log: () => {} });
  await erp.writeMany([{ db: 'revidapi-erp', store: 'products', id: 'sp1', v: { id: 'sp1', code: 'AO1', name: 'Áo thun trắng', salePrice: 120000, stock: 5 } }], 'test');
  await erp.recordChatMessage('web', 'u9', { role: 'customer', text: 'Mình tên là Lan, chốt 2 cái áo thun trắng, sđt 0912345678', name: '' });
  assert.equal((await erp.readAll('revidapi-crm', 'contacts')).length, 1);
  assert.equal((await erp.readAll('revidapi-operations', 'conversations')).length, 1);
  const orders = await erp.readAll('revidapi-erp', 'orders');
  assert.equal(orders.length, 1);
  assert.equal(orders[0].status, 'pending');
  assert.equal(orders[0].lines[0].quantity, 2);
}));

test('tickets: create gộp vé cùng cuộc, get/close', withDb(async (db) => {
  const tickets = openTickets(db);
  const a = await tickets.create('web:u1', 'ship bao lâu', 'Lan');
  const b = await tickets.create('web:u1', 'còn size M không', 'Lan');
  assert.equal(a.ticketNo, b.ticketNo);
  assert.equal((await tickets.get(a.ticketNo)).conversation_key, 'web:u1');
  await tickets.close(a.ticketNo);
}));

test('AiStaff: ensureStaffRecords thêm nhân viên AI một lần; runRound không việc thì êm', withDb(async (db) => {
  const { AiStaff } = await import('../dist/backend/modules/chat-hub/domain/ai-staff.mjs');
  const erp = new Erp(db, { log: () => {} });
  const staff = new AiStaff({ erp, getConfig: () => ({ apiKey: '', apiBaseUrl: 'http://api.test' }), logEvent: () => {}, reportError: () => {} });
  await staff.ensureStaffRecords();
  const first = (await erp.readAll('revidapi-hr', 'staff')).filter((n: { id: string }) => n.id.startsWith('ai-'));
  assert.ok(first.length >= 6);
  await staff.ensureStaffRecords();
  assert.equal((await erp.readAll('revidapi-hr', 'staff')).filter((n: { id: string }) => n.id.startsWith('ai-')).length, first.length);
  await staff.runRound();
}));

test('schedulePosts / scheduleOwnerReport khởi động với dữ liệu rỗng không ném lỗi', withDb(async (db) => {
  const { schedulePosts } = await import('../dist/backend/modules/chat-hub/domain/post-scheduler.mjs');
  const { scheduleOwnerReport } = await import('../dist/backend/modules/chat-hub/domain/owner-report.mjs');
  const { openReminded } = await import('../dist/backend/modules/chat-hub/domain/reminded.mjs');
  const erp = new Erp(db, { log: () => {} });
  const scheduler = schedulePosts({ erp, getConfig: () => ({}), patchConfig: () => {}, reportError: () => {}, listChannels: () => [], browserPool: null });
  await new Promise((r) => setTimeout(r, 100));
  scheduler.stop();
  const reminded = openReminded(db);
  await reminded.add('text', 'k1');
  assert.deepEqual(await reminded.all('text'), ['k1']);
  scheduleOwnerReport({ erp, getConfig: () => ({}), sendVia: async () => {}, reportError: () => {}, remindedStore: reminded });
}));

test('erp: tài liệu nội bộ không vào kho tri thức của bot (bản đã lỡ nạp thì gỡ)', async () => {
  const calls: string[] = [];
  const erp = new Erp(null, { knowledgeBase: { save: async (n: string) => { calls.push('save ' + n); }, remove: async (n: string) => { calls.push('remove ' + n); } } });
  await erp.syncDocument({ v: { id: 'post-1', folder: 'Lịch đăng bài', name: 't', content: '{}' } });
  await erp.syncDocument({ v: { id: 'tl1', folder: 'Thị trường', name: 'x', content: 'y' } });
  assert.deepEqual(calls, ['remove noi-bo-post-1.md', 'remove noi-bo-tl1.md']);
});

test('ERP: chỉ lấy bài đến hạn và kênh đang chờ, không phục hồi bản đã xóa', withDb(async db => {
  const erp = new Erp(db);
  const makeDocument = (id: string, body: unknown, folder = 'Lịch đăng bài') => ({
    db: 'revidapi-operations', store: 'documents', id,
    v: { id, folder: folder, content: JSON.stringify(body), updatedAt: 1 },
  });
  const due = { status: 'approved', timestamp: 100 };
  const waiting = { results: { a: { pending: true } } };
  await erp.writeMany([
    makeDocument('due', due), makeDocument('wait', { ...waiting, status: 'error' }),
    makeDocument('cancel', { ...waiting, status: 'cancelled' }), makeDocument('future', { ...due, timestamp: 500 }),
    makeDocument('other', due, 'Thị trường'), makeDocument('draft', { status: 'draft' }),
    { ...makeDocument('invalid', {}), v: { folder: 'Lịch đăng bài', content: 'not JSON' } },
  ]);
  assert.deepEqual((await erp.duePosts(100)).map(r => r.id), ['wait', 'due']);
  assert.equal((await erp.planningDocuments()).length, 6);
  const plan = await db.all('EXPLAIN QUERY PLAN SELECT id FROM erp_calendar WHERE due <= 100 ORDER BY due, id');
  assert.match(JSON.stringify(plan), /erp_calendar_due/);
  await erp.updatePost('wait', b => ({ ...b, results: {}, status: 'published' }));
  await erp.writeMany([{ ...makeDocument('due', due), v: null }]);
  const seq = await erp.currentSeq();
  assert.equal(await erp.updatePost('due', () => due), false);
  assert.equal(await erp.currentSeq(), seq);
  assert.equal(await erp.readOne('revidapi-operations', 'documents', 'due'), null);
  assert.deepEqual(await erp.duePosts(100), []);
}));

const wooOrder = (extra: Record<string, unknown> = {}) => ({
  id: 7, number: '7', status: 'processing', payment_method: 'bacs', date_paid: '2026-12-24T09:00:00', total: '210000', discount_total: '20000', shipping_total: '30000',
  billing: { first_name: 'Lan', phone: '0900000000' },
  line_items: [{ name: 'Áo', sku: 'AO', quantity: 2, subtotal: '200000', total: '180000', price: 90000 }], ...extra,
});
const orderTotal = (d: Record<string, any>) => d.lines.reduce((sum: number, x: { quantity: number; price: number }) => sum + x.quantity * x.price, 0) - d.discount + d.shippingFee;
const editOrder = (erp: InstanceType<typeof Erp>, order: Record<string, any>, patch: Record<string, unknown>) =>
  erp.writeMany([{ db: 'revidapi-erp', store: 'orders', id: order.id, v: { ...order, ...patch } }], 'bang:may1');

test('đơn Woo có mã giảm giá: tổng đơn bằng đúng số khách trả', withDb(async (db) => {
  const order = (await new Erp(db).receiveWooOrder(wooOrder()))!;
  assert.equal(order.lines[0].price, 100000);
  assert.equal(order.discount, 20000);
  assert.equal(orderTotal(order), order.collected);
}));

test('nhân viên đã huỷ đơn Woo: web gửi cập nhật thì vẫn huỷ', withDb(async (db) => {
  const erp = new Erp(db);
  const order = (await erp.receiveWooOrder(wooOrder()))!;
  await editOrder(erp, order, { status: 'cancelled' });
  await erp.receiveWooOrder(wooOrder({ customer_note: 'giao sớm' }));
  await erp.receiveWooOrder(wooOrder({ status: 'cancelled' }));
  await erp.receiveWooOrder(wooOrder());
  assert.equal((await erp.readOne('revidapi-erp', 'orders', order.id)).status, 'cancelled');
}));

test('nhân viên đã sửa đơn Woo đang chờ: web báo đã trả tiền thì chỉ cập nhật tiền, lần nào cũng giữ phần sửa', withDb(async (db) => {
  const erp = new Erp(db);
  const order = (await erp.receiveWooOrder(wooOrder({ status: 'pending', date_paid: null })))!;
  assert.equal(order.collected, 0);
  const lines = [{ ...order.lines[0], quantity: 5 }];
  await editOrder(erp, order, { lines, note: 'đã gọi khách' });
  await erp.receiveWooOrder(wooOrder());
  await erp.receiveWooOrder(wooOrder({ customer_note: 'giao sớm' }));
  const saved = await erp.readOne('revidapi-erp', 'orders', order.id);
  assert.deepEqual([saved.lines[0].quantity, saved.note, saved.collected, saved.status], [5, 'đã gọi khách', 210000, 'pending']);
}));

test('đơn Woo thanh toán hỏng rồi trả lại được: đơn sống lại vì web huỷ, không phải nhân viên', withDb(async (db) => {
  const erp = new Erp(db);
  assert.equal((await erp.receiveWooOrder(wooOrder({ status: 'failed', date_paid: null })))!.status, 'cancelled');
  assert.equal((await erp.receiveWooOrder(wooOrder()))!.status, 'pending');
}));

test('sự kiện Woo cũ tới muộn không làm đơn đã huỷ sống lại, sự kiện mới hơn thì được', withDb(async (db) => {
  const erp = new Erp(db);
  const at = (hour: number, extra: Record<string, unknown> = {}) => wooOrder({ date_modified_gmt: `2026-12-24T${hour}:00:00`, ...extra });
  await erp.receiveWooOrder(at(11, { status: 'cancelled' }));
  assert.equal((await erp.receiveWooOrder(at(10)))!.status, 'cancelled');
  assert.equal((await erp.readOne('revidapi-erp', 'orders', 'woo-7')).status, 'cancelled');
  assert.equal((await erp.receiveWooOrder(at(12)))!.status, 'pending');
}));

test('đơn nhân viên đã sửa: lần thu tiền mới nhất vẫn chặn được sự kiện huỷ cũ hơn', withDb(async (db) => {
  const erp = new Erp(db);
  const at = (hour: number, extra: Record<string, unknown> = {}) => wooOrder({ date_modified_gmt: `2026-12-24T${hour}:00:00`, ...extra });
  const order = (await erp.receiveWooOrder(at(10, { status: 'pending', date_paid: null })))!;
  await editOrder(erp, order, { note: 'đã gọi khách' });
  await erp.receiveWooOrder(at(12));
  assert.equal((await erp.receiveWooOrder(at(11, { status: 'cancelled' })))!.status, 'pending');
}));

test('đơn Woo đọc lại mà web không đổi trạng thái: không ghi đè tiền và trạng thái nhân viên đã sửa', withDb(async (db) => {
  const erp = new Erp(db);
  const order = (await erp.receiveWooOrder(wooOrder()))!;
  await editOrder(erp, order, { collected: 0, status: 'cancelled' });
  await erp.receiveWooOrder(wooOrder());
  await editOrder(erp, { ...order, wooTt: order.wooTt }, { collected: 0 });
  await erp.receiveWooOrder(wooOrder());
  const saved = await erp.readOne('revidapi-erp', 'orders', order.id);
  assert.equal(saved.collected, 0);
}));

test('Erp: hai người chốt trong một nhóm ra hai đơn, mỗi người sửa đơn của mình', withDb(async (db) => {
  const erp = new Erp(db, { log: () => {} });
  await erp.writeMany([{ db: 'revidapi-erp', store: 'products', id: 'sp1', v: { id: 'sp1', code: 'AO1', name: 'Áo thun trắng', salePrice: 120000, stock: 5 } }, { db: 'revidapi-erp', store: 'products', id: 'sp2', v: { id: 'sp2', code: 'Q1', name: 'Quần jean xanh', salePrice: 200000, stock: 5 } }], 'test');
  const say = (who: string, senderId: string, text: string) => erp.recordChatMessage('web', 'g1', { role: 'customer', text: `${who}: ${text}`, name: 'Nhóm sỉ', kind: 'group', sender: senderId });
  await say('Lan', '1', 'chốt 2 cái áo thun trắng, sđt 0912345678');
  await say('Minh', '2', 'chốt 1 cái quần jean xanh');
  await say('Lan', '1', 'chốt 3 cái áo thun trắng');
  const orders = (await erp.readAll('revidapi-erp', 'orders')).sort((a: { customerName: string }, b: { customerName: string }) => a.customerName.localeCompare(b.customerName));
  assert.deepEqual(orders.map((o: { customerName: string; phoneNumber: string; lines: { quantity: number; name: string }[] }) => [o.customerName, o.phoneNumber, o.lines[0].quantity, o.lines[0].name]),
    [['Lan (Nhóm sỉ)', '0912345678', 3, 'Áo thun trắng'], ['Minh (Nhóm sỉ)', '', 1, 'Quần jean xanh']]);
}));
