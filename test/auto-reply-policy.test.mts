import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-auto-reply-test-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import('../dist/backend/infrastructure/store.js');
const { autoSendVerdict } = await import('../dist/backend/modules/social/social/auto-reply-policy.js');
const { factsIn } = await import('../dist/backend/modules/social/ai/webchat/prompt.js');
const care = await import('../dist/backend/modules/social/social/customer-care.js');
const { bindZaloPersonal } = await import('../dist/backend/modules/chat-hub/public-api.mjs');
const { claimSend } = await import('../dist/backend/modules/social/social/send-lock.js');
const { firstScanOf, closeThread, parseThreadRow, addMessengerRow, repairGroupRows } = await import('../dist/backend/modules/social/social/inbox.js');

const NOW = Date.parse('2026-12-22T10:00:00Z');
const at = (hoursAgo: number) => new Date(NOW - hoursAgo * 3600_000).toISOString();
const ctx = { now: NOW, newerFromSameThread: false, zaloHandledByChatHub: false };
const verdict = (item: Record<string, unknown>, extra = {}) =>
  autoSendVerdict({ platform: 'facebook', createdAt: at(1), sources: ['ship.txt'], ...item }, { ...ctx, ...extra }).auto;

test('chỉ tự gửi khi có tài liệu hoặc là lời chào', () => {
  assert.equal(verdict({ text: 'ship tỉnh bao nhiêu' }), true);
  assert.equal(verdict({ text: 'chào shop', sources: [] }), true);
  assert.equal(verdict({ text: 'có xuất hóa đơn đỏ không', sources: [] }), false);
});

test('câu trả lời có giá, %, link, ưu đãi không có trong tài liệu → cần người duyệt', () => {
  const text = 'ship tỉnh bao nhiêu';
  const facts = factsIn('Phí ship tỉnh 35.000đ, giảm 10% đơn đầu. Đặt tại https://shopmay.vn/dat-hang. Hotline 0901 234 567');
  for (const suggestion of ['Dạ ship 35k ạ', 'Dạ 35.000 đồng ạ', 'Giảm 10 % ạ', 'Xem shopmay.vn/dat-hang nhé', 'Gọi +84901234567 ạ', 'Dạ 2-3 ngày ạ']) assert.equal(verdict({ text, facts, suggestion }), true, suggestion);
  for (const suggestion of ['Dạ ship 25k ạ', 'Dạ 350.000đ ạ', 'Giảm 20% ạ', 'Xem shopmay.com nhé', 'Gọi 0909999999 ạ', 'Dạ miễn phí ship ạ', 'Dạ 1tr2 ạ', 'ok <<<']) assert.equal(verdict({ text, facts, suggestion }), false, suggestion);
  assert.equal(verdict({ text, suggestion: 'Dạ 35k ạ' }), false, 'nháp cũ chưa ghi facts');
  assert.equal(verdict({ text: 'chào shop', sources: [], facts, suggestion: 'Chào bạn, đang giảm 50%' }), false);
});

test('số tiền viết khác kiểu vẫn là một', () => {
  assert.deepEqual(factsIn('1,2tr'), factsIn('1.200.000đ'));
  assert.deepEqual(factsIn('1tr2'), factsIn('1.200.000'));
  assert.deepEqual(factsIn('size 38, ngày 12/11, 3 cái'), []);
});

test('khiếu nại, hoàn tiền, mặc cả → cần người duyệt, dù có tài liệu', () => {
  assert.equal(verdict({ text: 'giá bao nhiêu, hàng lỗi hoàn tiền đi' }), false);
  assert.equal(verdict({ text: 'bớt cho mình chút được không' }), false);
  assert.equal(verdict({ text: 'bot cho minh chut duoc khong' }), false);
});

test('đã có luật xử lý, tin mới hơn, tin cũ, Zalo do Kênh Chat lo → không tự gửi', () => {
  const text = 'ship tỉnh bao nhiêu';
  assert.equal(verdict({ text, auto: { steps: [] } }), false);
  assert.equal(verdict({ text, autoTaskAt: at(0) }), false);
  assert.equal(verdict({ text }, { newerFromSameThread: true }), false);
  assert.equal(verdict({ text, createdAt: at(25) }), false);
  assert.equal(verdict({ text, platform: 'zalo' }, { zaloHandledByChatHub: true }), false);
  assert.equal(verdict({ text }, { zaloHandledByChatHub: true }), true);
});

const withStore = (fn: () => Promise<void>) => withTestDb(async () => {
  await store.initializeStore();
  const unbind = bindZaloPersonal(() => false);
  try { care.setCareMode('automatic'); await fn(); } finally { unbind(); await store.flushDb(); }
});

function seed(id: string, extra: Record<string, unknown> = {}) {
  const db = store.getDb();
  db.inbox ||= [];
  const item = { id, key: id, platform: 'facebook', accountId: 'a1', kind: 'message', threadId: id, author: 'An', text: 'ship tỉnh bao nhiêu', status: 'new', suggestion: 'Dạ 35k ạ', facts: ['35000đ'], sources: ['ship.txt'], createdAt: new Date().toISOString(), ...extra };
  db.inbox.unshift(item);
  return item;
}

function fakeSend(sent: string[], delayMs = 0) {
  return { sendReply: async (itemId: string) => {
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    sent.push(itemId);
    const it = store.getDb().inbox.find((x: { id: string }) => x.id === itemId);
    it.status = 'replied';
    return it;
  } };
}

test('autoTick chỉ gửi câu an toàn, tin bị chặn không chiếm chỗ và hiện lý do', withStore(async () => {
  const sent: string[] = [];
  seed('ok');
  for (const id of ['k1', 'k2', 'k3']) seed(id, { text: 'hàng lỗi, hoàn tiền' });
  await care.autoTick(fakeSend(sent));
  assert.deepEqual(sent, ['ok']);
  const blocked = care.listPending().find((x) => x.id === 'ib:k1')!;
  assert.match(String(blocked.note), /cần bạn duyệt/i);
  assert.deepEqual(blocked.sources, ['ship.txt']);
}));

test('tin mới hơn trong cùng cuộc → không gửi nháp cũ', withStore(async () => {
  const sent: string[] = [];
  seed('stale', { threadId: 't', createdAt: new Date(Date.now() - 60_000).toISOString() });
  seed('moi', { threadId: 't', suggestion: '' });
  await care.autoTick(fakeSend(sent));
  assert.deepEqual(sent, []);
}));

test('duyệt không tự trừ hạn mức lần hai (sendReply đã trừ)', withStore(async () => {
  seed('a');
  await care.approvePending('ib:a', {}, fakeSend([]));
  assert.equal(Object.values<any>(store.getDb().agentUsage || {}).reduce((n, u) => n + u.comments, 0), 0);
}));

test('một tin chỉ gửi một lần, kể cả bấm duyệt hai lần cùng lúc', withStore(async () => {
  const sent: string[] = [];
  seed('a');
  const deps = fakeSend(sent, 20);
  const results = await Promise.allSettled([care.approvePending('ib:a', {}, deps), care.approvePending('ib:a', {}, deps)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  await assert.rejects(care.approvePending('ib:a', {}, deps));
  assert.deepEqual(sent, ['a']);
}));

test('các cách than phiền khác nhau đều phải chờ người duyệt', () => {
  for (const text of ['giá bao nhiêu, hàng bị lỗi rồi shop', 'áo bị rách, ship lại mất mấy ngày', 'shop giao sai hàng, đổi trả thế nào', 'trả lại tiền cho tôi, phí ship bao nhiêu', 'hoàn lại tiền giúp mình, giá 200k mà', 'chưa nhận được hàng, ship mấy ngày', 'thiếu 1 cái rồi shop', 'huy don giup minh']) assert.equal(verdict({ text }), false, text);
});

test('lời chào chỉ gồm chào và từ đệm', () => {
  for (const text of ['chào shop', 'alo shop ơi', 'hello ad ạ']) assert.equal(verdict({ text, sources: [] }), true, text);
  for (const text of ['hello shop giá bao nhiêu', 'chào shop hàng đâu rồi', 'alo sao chưa giao hàng', 'cháo này bao nhiêu tiền']) assert.equal(verdict({ text, sources: [] }), false, text);
});

test('Kênh Chat chưa sẵn sàng, tin của chính shop, nhóm Zalo, tin tồn cũ → không tự gửi', () => {
  const text = 'ship tỉnh bao nhiêu';
  assert.equal(verdict({ text }, { zaloHandledByChatHub: null }), false);
  assert.equal(verdict({ text: 'chào shop', sources: [] }, { zaloHandledByChatHub: null }), false);
  assert.equal(verdict({ text, fromSelf: true }), false);
  assert.equal(verdict({ text, platform: 'zalo', threadType: 1 }), false);
  assert.equal(verdict({ text, platform: 'zalo', hubZalo: true }), false);
  assert.equal(verdict({ text, backlog: true }), false);
});

test('lần quét đầu của một bài là tin tồn, lần sau thì không', () => {
  const state: Record<string, unknown> = {};
  assert.equal(firstScanOf(state, 'u1'), true);
  assert.equal(firstScanOf(state, 'u1'), false);
  assert.equal(firstScanOf(state, 'u2'), true);
});

test('tin mới hoặc đổi chế độ giữa vòng → dừng gửi nháp cũ', withStore(async () => {
  const sent: string[] = [];
  seed('b'); seed('a');
  const base = fakeSend(sent);
  await care.autoTick({ sendReply: async (itemId: string) => {
    const r = await base.sendReply(itemId);
    seed('b2', { threadId: 'b', suggestion: '', createdAt: new Date(Date.now() + 1000).toISOString() });
    return r;
  } });
  assert.deepEqual(sent, ['a']);
}));

test('đổi sang "tự tay" giữa vòng thì dừng', withStore(async () => {
  const sent: string[] = [];
  seed('b'); seed('a');
  const base = fakeSend(sent);
  await care.autoTick({ sendReply: async (itemId: string) => { care.setCareMode('manual'); return base.sendReply(itemId); } });
  assert.deepEqual(sent, ['a']);
}));

test('hai bình luận cùng người cùng lúc → không tự gửi câu nào', withStore(async () => {
  const sent: string[] = [];
  const createdAt = new Date().toISOString();
  seed('c1', { threadId: 't', createdAt }); seed('c2', { threadId: 't', createdAt });
  await care.autoTick(fakeSend(sent));
  assert.deepEqual(sent, []);
}));

test('đụng hạn mức thì dừng và giữ tin trong hàng chờ', withStore(async () => {
  seed('a');
  await care.autoTick({ sendReply: async () => { throw Object.assign(new Error('tài khoản đã đủ 6 lượt dm trong 1 giờ'), { limit: true }); } });
  assert.ok(care.listPending().some((x) => x.id === 'ib:a'));
}));

test('trợ lý chỉ được tự trả lời tin đủ điều kiện', withStore(async () => {
  seed('ok');
  seed('bad', { text: 'hàng lỗi' });
  assert.equal(care.canAutoSend('reply_message', { itemId: 'ok', text: 'Dạ 35.000đ ạ' }), true);
  assert.equal(care.canAutoSend('reply_message', { itemId: 'ok', text: 'Dạ 20k ạ' }), false, 'kiểm câu sắp gửi, không phải nháp');
  assert.equal(care.canAutoSend('reply_message', { itemId: 'bad' }), false);
}));

test('một tin chỉ một đường được gửi tại một thời điểm', () => {
  const release = claimSend('x');
  assert.ok(release);
  assert.equal(claimSend('x'), null);
  release();
  assert.ok(claimSend('x'));
});

test('tài liệu chỉ khớp yếu → không tự gửi', () => {
  assert.equal(verdict({ text: 'bảo hành sao', grounded: false }), false);
});

test('khiếu nại chưa xử lý giữ lại tin sau của cùng khách', withStore(async () => {
  const sent: string[] = [];
  seed('kn', { threadId: 't', text: 'hàng bị hỏng', createdAt: new Date(Date.now() - 60_000).toISOString() });
  seed('hoi', { threadId: 't' });
  await care.autoTick(fakeSend(sent));
  assert.deepEqual(sent, []);
}));

test('chủ tài khoản đã trả lời trên điện thoại → bỏ nháp của tin trước đó, giữ tin đến sau', withStore(async () => {
  const now = Date.now();
  const before = seed('jobsAhead', { threadId: 't', createdAt: new Date(now - 60_000).toISOString() });
  const after = seed('sau', { threadId: 't', createdAt: new Date(now + 60_000).toISOString() });
  closeThread('a1', 't', now);
  assert.equal(before.status, 'read');
  assert.equal(after.status, 'new');
}));

test('dòng Messenger: nhận ra tin của mình và tuổi của tin khách', () => {
  assert.equal(parseThreadRow('/messages/t/12', 'An\nBạn: dạ vâng\n5 phút')?.own, true);
  assert.equal(parseThreadRow('/messages/t/12', 'An\nship bao lâu\n5 giờ')?.ageMs, 5 * 3600_000);
  assert.equal(parseThreadRow('/messages/t/12', 'An\nship bao lâu\n12 phút')?.ageMs, 12 * 60_000);
  assert.equal(parseThreadRow('/messages/t/12', 'An\nship bao lâu\nvừa xong')?.ageMs, 0);
});

test('đoạn chat nhóm: bỏ nhãn "Nhóm chat:", tên lặp và dòng chưa đọc', withStore(async () => {
  care.setCareMode('manual');   // không cho AI tự soạn gợi ý trong test
  const row = (body: string) => ({ href: '/messages/t/99', raw: `Nhóm chat: Vịt 🐣\nVịt\n${body}\n5 phút` });
  const m = parseThreadRow('/messages/t/99', row('Tin nhắn chưa đọc:\nAnh: Không 99').raw)!;
  assert.deepEqual([m.name, m.text], ['Vịt 🐣', 'Anh: Không 99']);
  assert.equal(parseThreadRow('/messages/t/99', row('Bạn: ok').raw)?.own, true);
  // Cùng một tin, lúc chưa đọc và lúc đã đọc: chỉ ghi một lần.
  assert.equal(addMessengerRow('a1', row('Tin nhắn chưa đọc:\nAnh: Không 99')), true);
  assert.equal(addMessengerRow('a1', row('Anh: Không 99')), false);
}));

test('tin nhóm đã lưu kèm nhãn được dọn, quét lại không thêm trùng', withStore(async () => {
  care.setCareMode('manual');   // không cho AI tự soạn gợi ý trong test
  const old = (id: string, text: string) => ({ id, key: id, accountId: 'a1', threadId: '99', platform: 'facebook', kind: 'message', status: 'new', author: 'Nhóm chat: Vịt 🐣', text, createdAt: new Date().toISOString() });
  store.getDb().inbox = [old('a', 'Vịt\nTin nhắn chưa đọc:\nAnh: hi'), old('b', 'Vịt\nAnh: hi'), old('c', 'Vịt\nBạn: ok')];
  repairGroupRows();
  repairGroupRows();
  const items = store.getDb().inbox as Record<string, string>[];
  assert.deepEqual(items.map((x) => [x.author, x.text, x.status]), [['Vịt 🐣', 'Anh: hi', 'new'], ['Vịt 🐣', 'Anh: hi', 'ignored'], ['Vịt 🐣', 'Bạn: ok', 'read']]);
  assert.equal(addMessengerRow('a1', { href: '/messages/t/99', raw: 'Nhóm chat: Vịt 🐣\nVịt\nAnh: hi\n1 phút' }), false);
}));

test('xóa trắng nội dung rồi duyệt → báo lỗi, không gửi bản nháp cũ', withStore(async () => {
  const sent: string[] = [];
  seed('a');
  await assert.rejects(care.approvePending('ib:a', { text: '   ' }, fakeSend(sent)), /trống/);
  assert.deepEqual(sent, []);
}));

test('đang dừng khẩn cấp thì autoTick không gửi gì', withStore(async () => {
  const sent: string[] = [];
  seed('a');
  const settings = store.getDb().settings;
  settings.automationPaused = true;
  try { await care.autoTick(fakeSend(sent)); } finally { settings.automationPaused = false; }
  assert.deepEqual(sent, []);
}));

test('khách nhắn lại đúng câu cũ sau đó → là tin mới; quét lại cùng một tin → không thêm', withStore(async () => {
  care.setCareMode('manual');
  const T = Date.parse('2026-12-24T01:00:00Z'), MIN = 60_000;
  const scan = (label: string, minutesLater: number, text = 'Còn không shop') => addMessengerRow('a1', { href: '/messages/t/12', raw: `Lan\n${text}\n${label}` }, T + minutesLater * MIN);
  assert.equal(scan('5 phút', 0), true);
  // Cùng một tin, nhãn giờ trôi và làm tròn xuống theo giờ.
  assert.deepEqual([scan('15 phút', 10), scan('1 giờ', 60), scan('1 giờ', 114), scan('2 giờ', 120)], [false, false, false, false]);
  // Hôm sau hỏi lại y hệt, rồi quét lại tin đó.
  assert.equal(scan('3 phút', 24 * 60), true);
  assert.deepEqual([scan('13 phút', 24 * 60 + 10), scan('1 giờ', 24 * 60 + 70)], [false, false]);
  assert.equal(scan('vừa xong', 24 * 60 + 90), true);
  assert.equal(store.getDb().inbox.filter((x: { threadId: string }) => x.threadId === '12').length, 3);
}));
