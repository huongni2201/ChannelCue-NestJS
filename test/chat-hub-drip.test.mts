import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withChatDb, type ChatDb as Db } from './helpers/db.mts';
import {
  dueFollowUps,
  loadConvStates,
  normalizeDripRules,
  runDrip,
  type ConvState,
  type DripRule,
} from '../dist/backend/modules/chat-hub/domain/drip.mjs';

const { flushDb, getDb, initializeStore } = await import('../dist/backend/infrastructure/store.js');
const { addField } = await import('../dist/backend/infrastructure/fields.js');
const { Inbox } = await import('../dist/backend/modules/chat-hub/domain/inbox.mjs');
const { DEFAULT_CONFIG } = await import('../dist/backend/modules/chat-hub/config.mjs');

const withDb = (fn: (db: Db, inbox: InstanceType<typeof Inbox>) => Promise<void>) =>
  withChatDb(db => fn(db, new Inbox(db)));

async function seedConversation(
  db: Db,
  o: {
    key: string;
    tags?: string[];
    customerAgoMin?: number;
    outboundAgoMin?: number;
    updatedAgoMin?: number;
    resolved?: boolean;
    takeoverUntil?: number;
    now?: number;
  },
) {
  const base = o.now ?? Date.now();
  const sep = o.key.indexOf(':');
  const channel = o.key.slice(0, sep);
  const contactId = o.key.slice(sep + 1);
  const updatedAt = base - (o.updatedAgoMin ?? o.outboundAgoMin ?? o.customerAgoMin ?? 0) * 60_000;
  await db.exec(
    `INSERT INTO conversations (key, channel, contact_id, tags, resolved, human_takeover_until, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [o.key, channel, contactId, JSON.stringify(o.tags ?? []), o.resolved ? 1 : 0, o.takeoverUntil ?? 0, updatedAt],
  );
  if (o.customerAgoMin != null) {
    await db.exec(
      `INSERT INTO messages (conversation_key, role, text, sent_at) VALUES ($1, 'customer', 'Xin giá ạ', $2)`,
      [o.key, base - o.customerAgoMin * 60_000],
    );
  }
  if (o.outboundAgoMin != null) {
    await db.exec(
      `INSERT INTO messages (conversation_key, role, text, sent_at) VALUES ($1, 'bot', 'Giá 100k ạ', $2)`,
      [o.key, base - o.outboundAgoMin * 60_000],
    );
  }
}

const now = Date.parse('2026-12-19T12:00:00Z');
const min = 60_000;
const rule: DripRule = { id: 'r1', tagId: 'hoi-gia', afterMinutes: 120, text: 'Shop tặng bạn mã giảm 10% nè', active: true };
const conv = (x: Partial<ConvState> = {}): ConvState => ({
  key: 'zalo:1',
  channel: 'zalo',
  contactId: '1',
  tags: ['hoi-gia'],
  resolved: false,
  takeoverUntil: 0,
  lastCustomerAt: now - 200 * min,
  lastOutboundAt: now - 150 * min,
  ...x,
});

test('đủ điều kiện → nhắc', () => {
  assert.deepEqual(dueFollowUps([conv()], [rule], new Set(), now).map((d) => d.ruleId), ['r1']);
});

test('không nhắc: chưa đủ giờ, tin cuối của khách, đã gửi, resolved, nhân viên đang trả, thiếu thẻ, luật tắt', () => {
  const none = (c: ConvState, r: DripRule = rule, s: Set<string> = new Set()) =>
    assert.deepEqual(dueFollowUps([c], [r], s, now), []);
  none(conv({ lastOutboundAt: now - 60 * min }));
  none(conv({ lastCustomerAt: now - 10 * min }));
  none(conv(), rule, new Set(['zalo:1|r1']));
  none(conv({ resolved: true }));
  none(conv({ takeoverUntil: now + min }));
  none(conv({ tags: [] }));
  none(conv(), { ...rule, active: false });
});

test('fb: khách im quá 24 giờ → không nhắc', () => {
  assert.deepEqual(
    dueFollowUps([conv({ channel: 'fb', lastCustomerAt: now - 25 * 60 * min, lastOutboundAt: now - 24.5 * 60 * min })], [rule], new Set(), now),
    [],
  );
});

test('khớp hai luật → chỉ luật afterMinutes nhỏ nhất', () => {
  const r2: DripRule = { ...rule, id: 'r2', afterMinutes: 60 };
  assert.deepEqual(dueFollowUps([conv()], [rule, r2], new Set(), now).map((d) => d.ruleId), ['r2']);
});

test('normalizeDripRules kẹp và lọc', () => {
  assert.deepEqual(
    normalizeDripRules([
      { id: 'a', tagId: 't', afterMinutes: 5, text: 'x', active: true },
      { id: 'b', tagId: '', text: 'x' },
      { id: 'c', tagId: 't', afterMinutes: 99999, text: 'y', active: false },
    ]).map((r) => [r.id, r.afterMinutes, r.active]),
    [['a', 30, true], ['c', 4320, false]],
  );
});

test('runDrip: gửi, ghi drip_sent và tin bot source=drip; vòng sau không gửi lại', withDb(async (db, inbox) => {
  const sent: [string, string][] = [];
  const channels = { require: () => ({ send: async (c: string, t: string) => { sent.push([c, t]); } }) };
  await seedConversation(db, { key: 'zalo:1', tags: ['hoi-gia'], customerAgoMin: 200, outboundAgoMin: 150, now });
  const cfg = () => ({ drip: [{ id: 'r1', tagId: 'hoi-gia', afterMinutes: 120, text: 'Nhắc', active: true }] });
  assert.deepEqual(await runDrip({ db, inbox, channels, getConfig: cfg, now, pause: async () => {} }), { sent: 1, failed: 0 });
  assert.deepEqual(await runDrip({ db, inbox, channels, getConfig: cfg, now, pause: async () => {} }), { sent: 0, failed: 0 });
  assert.deepEqual(sent, [['1', 'Nhắc']]);

  const row = await db.get('SELECT sent_at, attempts, error FROM drip_sent WHERE conversation_key = $1 AND rule_id = $2', ['zalo:1', 'r1']);
  assert.equal(row.sent_at, now);
  assert.equal(row.error, null);
  const msgs = await inbox.listMessages('zalo:1');
  const dripMsg = msgs.find((m: { source?: string }) => m.source === 'drip');
  assert.ok(dripMsg);
  assert.equal(dripMsg.role, 'bot');
  assert.equal(dripMsg.text, 'Nhắc');
}));

test('kênh lỗi: attempts tăng, sau 3 lần thì thôi', withDb(async (db, inbox) => {
  let calls = 0;
  const channels = {
    require: () => ({
      send: async () => {
        calls++;
        throw new Error('Zalo mất phiên');
      },
    }),
  };
  await seedConversation(db, { key: 'zalo:2', tags: ['hoi-gia'], customerAgoMin: 200, outboundAgoMin: 150, now });
  const cfg = () => ({ drip: [{ id: 'r1', tagId: 'hoi-gia', afterMinutes: 120, text: 'Nhắc', active: true }] });

  assert.deepEqual(await runDrip({ db, inbox, channels, getConfig: cfg, now, pause: async () => {} }), { sent: 0, failed: 1 });
  assert.deepEqual(await runDrip({ db, inbox, channels, getConfig: cfg, now, pause: async () => {} }), { sent: 0, failed: 1 });
  assert.deepEqual(await runDrip({ db, inbox, channels, getConfig: cfg, now, pause: async () => {} }), { sent: 0, failed: 1 });
  assert.deepEqual(await runDrip({ db, inbox, channels, getConfig: cfg, now, pause: async () => {} }), { sent: 0, failed: 0 });
  assert.equal(calls, 3);

  const row = await db.get('SELECT sent_at, attempts, error FROM drip_sent WHERE conversation_key = $1 AND rule_id = $2', ['zalo:2', 'r1']);
  assert.equal(row.sent_at, null);
  assert.equal(row.attempts, 3);
  assert.match(row.error, /Zalo mất phiên/);
}));

test('runDrip: tối đa 20 tin mỗi vòng và loadConvStates bỏ kênh thu / cuộc quá 4 ngày', withDb(async (db, inbox) => {
  const sent: string[] = [];
  let pauses = 0;
  const channels = { require: () => ({ send: async (c: string) => { sent.push(c); } }) };
  for (let i = 1; i <= 22; i++) {
    await seedConversation(db, { key: `zalo:c${i}`, tags: ['hoi-gia'], customerAgoMin: 200, outboundAgoMin: 150, now });
  }
  await seedConversation(db, { key: 'sandbox:demo', tags: ['hoi-gia'], customerAgoMin: 200, outboundAgoMin: 150, now });
  await seedConversation(db, { key: 'zalo:old', tags: ['hoi-gia'], customerAgoMin: 6 * 24 * 60, outboundAgoMin: 5 * 24 * 60, updatedAgoMin: 5 * 24 * 60, now });

  const states = await loadConvStates(db, now - 4 * 86400e3);
  assert.equal(states.length, 22);

  const cfg = () => ({ drip: [{ id: 'r1', tagId: 'hoi-gia', afterMinutes: 120, text: 'Nhắc', active: true }] });
  assert.deepEqual(await runDrip({ db, inbox, channels, getConfig: cfg, now, pause: async () => { pauses++; } }), { sent: 20, failed: 0 });
  assert.equal(pauses, 19);
  assert.deepEqual(await runDrip({ db, inbox, channels, getConfig: cfg, now, pause: async () => { pauses++; } }), { sent: 2, failed: 0 });
  assert.equal(sent.length, 22);
}));

test('runDrip: lỗi lần đầu rồi lần sau gửi được thì ghi sent_at và xóa error; DEFAULT_CONFIG.drip mặc định []', withDb(async (db, inbox) => {
  assert.deepEqual(DEFAULT_CONFIG.drip, []);
  let failOnce = true;
  const channels = {
    require: () => ({
      send: async () => {
        if (failOnce) { failOnce = false; throw new Error('mất mạng tạm'); }
      },
    }),
  };
  await seedConversation(db, { key: 'zalo:3', tags: ['hoi-gia'], customerAgoMin: 200, outboundAgoMin: 150, now });
  const cfg = () => ({ drip: [{ id: 'r1', tagId: 'hoi-gia', afterMinutes: 120, text: 'Nhắc', active: true }] });
  assert.deepEqual(await runDrip({ db, inbox, channels, getConfig: cfg, now, pause: async () => {} }), { sent: 0, failed: 1 });
  assert.deepEqual(await runDrip({ db, inbox, channels, getConfig: cfg, now, pause: async () => {} }), { sent: 1, failed: 0 });
  assert.deepEqual(await runDrip({ db, inbox, channels, getConfig: cfg, now, pause: async () => {} }), { sent: 0, failed: 0 });

  const row = await db.get('SELECT sent_at, attempts, error FROM drip_sent WHERE conversation_key = $1 AND rule_id = $2', ['zalo:3', 'r1']);
  assert.equal(row.sent_at, now);
  assert.equal(row.attempts, 2);
  assert.equal(row.error, null);
}));

test('đã gửi nhưng ghi xác nhận lỗi: lượt sau giữ lại để đối soát', withDb(async (db, inbox) => {
  await seedConversation(db, { key: 'zalo:1', tags: ['t'], customerAgoMin: 200, outboundAgoMin: 150, now });
  let calls = 0;
  const channels = { require: () => ({ send: async () => { calls++; } }) };
  const getConfig = () => ({ drip: [{ id: 'r', tagId: 't', text: 'Nhắc' }] });
  await db.exec("CREATE TRIGGER fail_receipt BEFORE UPDATE OF sent_at ON drip_sent BEGIN SELECT RAISE(ABORT, 'receipt failed'); END;");
  await assert.rejects(runDrip({ db, inbox, channels, getConfig, now }), /receipt failed/);
  await db.exec('DROP TRIGGER fail_receipt');
  await runDrip({ db, inbox, channels, getConfig, now });
  assert.equal(calls, 1);
  assert.equal((await db.get('SELECT sending FROM drip_sent')).sending, 1);
}));

test('hai lượt nhắc song song chỉ một lượt nhận quyền gửi', withDb(async (db, inbox) => {
  await seedConversation(db, { key: 'zalo:1', tags: ['t'], customerAgoMin: 200, outboundAgoMin: 150, now });
  let calls = 0;
  const channels = { require: () => ({ send: async () => { calls++; } }) };
  const getConfig = () => ({ drip: [{ id: 'r', tagId: 't', text: 'Nhắc' }] });
  await Promise.all([1, 2].map(() => runDrip({ db, inbox, channels, getConfig, now })));
  assert.equal(calls, 1);
}));

test("runDrip đọc lại luật trước cả tin đầu tiên", withDb(async (db, inbox) => {
  await seedConversation(db, { key: 'zalo:1', tags: ['hoi-gia'], customerAgoMin: 200, outboundAgoMin: 150, now });
  let reads = 0, sends = 0;
  const channels = { require: () => ({ send: async () => { sends++; } }) };
  const getConfig = () => ({ drip: [{ id: 'r1', tagId: 'hoi-gia', afterMinutes: 120, text: 'Nhắc', active: ++reads === 1 }] });
  assert.deepEqual(await runDrip({ db, inbox, channels, getConfig, now, pause: async () => {} }), { sent: 0, failed: 0 });
  assert.equal(sends, 0);
}));

test('runDrip: đang dừng khẩn cấp thì không nhắc, bật lại mới gửi', withDb(async (db, inbox) => {
  const now = Date.now();
  await seedConversation(db, { key: 'telegram:1', tags: ['t1'], outboundAgoMin: 120, customerAgoMin: 180, now });
  const sent: string[] = [];
  const channels = { require: () => ({ send: async (id: string) => { sent.push(id); } }) };
  const getConfig = () => ({ drip: [{ id: 'r', tagId: 't1', afterMinutes: 60, text: 'hi', active: true }] });
  let paused = true;
  const run = () => runDrip({ db, inbox, channels: channels as never, getConfig, now, pause: async () => {}, isPaused: () => paused });
  assert.deepEqual(await run(), { sent: 0, failed: 0 });
  paused = false;
  assert.deepEqual(await run(), { sent: 1, failed: 0 });
  assert.deepEqual(sent, ['1']);
}));

test('runDrip: cuộc đã giao nhân viên và bật "Bot im" thì không nhắc', withDb(async (db, inbox) => {
  const sent: string[] = [];
  const channels = { require: () => ({ send: async (c: string) => { sent.push(c); } }) };
  await seedConversation(db, { key: 'zalo:1', tags: ['hoi-gia'], customerAgoMin: 200, outboundAgoMin: 150, now });
  await db.exec("UPDATE conversations SET assignee = 'nv1' WHERE key = 'zalo:1'");
  const cfg = () => ({ botSilentWhenAssigned: true, drip: [{ id: 'r1', tagId: 'hoi-gia', afterMinutes: 120, text: 'Nhắc', active: true }] });
  assert.deepEqual(await runDrip({ db, inbox, channels, getConfig: cfg, now, pause: async () => {} }), { sent: 0, failed: 0 });
  assert.deepEqual(sent, []);
}));

test('runDrip: không tự nhắc khách của Page lĩnh vực khác hoặc chưa gán', withDb(async (db, inbox) => {
  await initializeStore();
  getDb().pageFields = { p1: 'default', p2: addField('Thời trang').id };
  const sent: string[] = [];
  const channels = { require: () => ({ send: async (c: string) => { sent.push(c); } }) };
  for (const page of ['p1', 'p2', 'p3']) await seedConversation(db, { key: `fb:${page}:khach`, tags: ['hoi-gia'], customerAgoMin: 200, outboundAgoMin: 150, now });
  const cfg = () => ({ drip: [{ id: 'r1', tagId: 'hoi-gia', afterMinutes: 120, text: 'Nhắc', active: true }] });
  try {
    assert.deepEqual(await runDrip({ db, inbox, channels, getConfig: cfg, now, pause: async () => {} }), { sent: 1, failed: 0 });
    assert.deepEqual(sent, ['p1:khach']);
  } finally { getDb().fields = []; await flushDb(); }
}));

for (const [name, error, sends] of [
  ['mạng đứt sau khi gửi', Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }), 1],
  ['kênh báo chưa rõ', Object.assign(new Error('mất mạng'), { unsure: true }), 1],
  ['fetch đứt giữa chừng', new TypeError('fetch failed', { cause: { code: 'UND_ERR_SOCKET' } }), 1],
  ['không tìm thấy máy chủ', Object.assign(new Error('getaddrinfo'), { code: 'ENOTFOUND' }), 3],
  ['fetch không nối được máy chủ', new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }), 3],
] as const) test(`nhắc khách, ${name}: gọi gửi ${sends} lần`, withDb(async (db, inbox) => {
  let calls = 0;
  const channels = { require: () => ({ send: async () => { calls++; throw error; } }) };
  await seedConversation(db, { key: 'zalo:3', tags: ['hoi-gia'], customerAgoMin: 200, outboundAgoMin: 150, now });
  const cfg = () => ({ drip: [{ id: 'r1', tagId: 'hoi-gia', afterMinutes: 120, text: 'Nhắc', active: true }] });
  for (let i = 0; i < 5; i++) await runDrip({ db, inbox, channels, getConfig: cfg, now, pause: async () => {} });
  assert.equal(calls, sends);
}));
