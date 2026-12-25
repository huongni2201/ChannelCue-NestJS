import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb, withSchema } from './helpers/db.mts';

const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { Inbox } = await import('../dist/backend/modules/chat-hub/domain/inbox.mjs');
const { runDrip } = await import('../dist/backend/modules/chat-hub/domain/drip.mjs');
const { OpsAdvisor } = await import('../dist/backend/modules/chat-hub/domain/ops-advisor.mjs');
const { normalizeBusinessProfile } = await import('../dist/backend/modules/chat-hub/domain/business-profile.mjs');
const { runMarketResearch } = await import('../dist/backend/modules/chat-hub/domain/market.mjs');

type Row = Record<string, any>;
// Erp giả trong bộ nhớ: đủ readAll/writeMany cho OpsAdvisor và runMarketResearch.
function fakeErp(seed: Record<string, Row[]> = {}) {
  const store: Record<string, Map<string, Row>> = {};
  const bucket = (db: string, storeName: string) => (store[`${db}/${storeName}`] ||= new Map());
  for (const [k, rows] of Object.entries(seed)) for (const r of rows) bucket(k, '').set(r.id, r);
  return {
    store,
    async readAll(db: string, store: string) { return [...bucket(db, store).values()]; },
    async writeMany(changes: { db: string; store: string; id: string; v: Row }[]) { for (const c of changes) bucket(c.db, c.store).set(c.id, c.v); },
  };
}
const all = (erp: ReturnType<typeof fakeErp>, key: string) => [...(erp.store[key]?.values() ?? [])];

test('OpsAdvisor khởi động và chạy lại không tạo dữ liệu bán hàng hoặc nhân viên', async () => {
  const erp = fakeErp() as any;
  const advisor = new OpsAdvisor({ erp, reportError: () => {}, getConfig: () => ({ apiKey: '' }) });
  const timer = await advisor.run();
  clearInterval(timer);
  await advisor.tick();
  for (const k of ['revidapi-erp/products', 'revidapi-erp/orders', 'revidapi-erp/inventoryMovements', 'revidapi-erp/transactions', 'revidapi-operations/conversations', 'revidapi-hr/staff'])
    assert.equal(all(erp, k).length, 0, k);
});

test('duyệt nhiều báo cáo cùng lúc: mỗi báo cáo một việc chia riêng, chạy lại không nhân đôi', async () => {
  const erp = fakeErp() as any;
  erp.store['revidapi-operations/tasks'] = new Map();
  for (const id of ['tt-a', 'tt-b']) erp.store['revidapi-operations/tasks'].set(id, { id, marketResearch: true, status: 'completed', description: id, createdAt: 1 });
  await runMarketResearch({ erp, apiKey: '', intervalMinutes: 60 });
  const ids = all(erp, 'revidapi-operations/tasks').map((v) => v.id).sort();
  assert.deepEqual(ids, ['tt-a', 'tt-b', 'tt-chia-tt-a', 'tt-chia-tt-b']);
  await runMarketResearch({ erp, apiKey: '', intervalMinutes: 60 });
  assert.equal(all(erp, 'revidapi-operations/tasks').length, 4);
});

test('drip: khách trả lời trong lúc chờ → không gửi nhắc', async () => {
  await withTestDb(async (schema: string) => {
    await withSchema(schema, async () => {
      const db = await openDatabase();
      const inbox = new Inbox(db);
      try {
        const now = Date.parse('2026-12-19T12:00:00Z'), min = 60_000;
        for (const key of ['zalo:A', 'zalo:B']) {
          await db.exec(`INSERT INTO conversations (key, channel, contact_id, tags, resolved, human_takeover_until, updated_at) VALUES ($1, 'zalo', $2, '["t"]', 0, 0, $3)`, [key, key.slice(5), now - 150 * min]);
          await db.exec(`INSERT INTO messages (conversation_key, role, text, sent_at) VALUES ($1, 'customer', 'hỏi', $2)`, [key, now - 200 * min]);
          await db.exec(`INSERT INTO messages (conversation_key, role, text, sent_at) VALUES ($1, 'bot', 'giá', $2)`, [key, now - 150 * min]);
        }
        const sent: string[] = [];
        const channels = { require: () => ({ send: async (c: string) => { sent.push(c); } }) };
        // Khách chưa được nhắc nào thì trả lời trong lúc chờ (không giả định thứ tự xử lý).
        const pause = async () => { const waiting = ['A', 'B'].find((c) => !sent.includes(c))!; await db.exec(`INSERT INTO messages (conversation_key, role, text, sent_at) VALUES ($1, 'customer', 'ok em', $2)`, ['zalo:' + waiting, now + 1]); };
        const cfg = () => ({ drip: [{ id: 'r1', tagId: 't', afterMinutes: 120, text: 'Nhắc', active: true }] });
        const res = await runDrip({ db, inbox, channels, getConfig: cfg, now, pause });
        assert.equal(sent.length, 1);
        assert.deepEqual(res, { sent: 1, failed: 0 });
      } finally { await db.close(); }
    });
  })();
});

test('drip: chủ tắt luật trong lúc worker đang chạy → các tin còn lại không gửi', async () => {
  await withTestDb(async (schema: string) => {
    await withSchema(schema, async () => {
      const db = await openDatabase();
      const inbox = new Inbox(db);
      try {
        const now = Date.parse('2026-12-19T12:00:00Z'), min = 60_000;
        for (const key of ['zalo:A', 'zalo:B']) {
          await db.exec(`INSERT INTO conversations (key, channel, contact_id, tags, resolved, human_takeover_until, updated_at) VALUES ($1, 'zalo', $2, '["t"]', 0, 0, $3)`, [key, key.slice(5), now - 150 * min]);
          await db.exec(`INSERT INTO messages (conversation_key, role, text, sent_at) VALUES ($1, 'bot', 'giá', $2)`, [key, now - 150 * min]);
        }
        const sent: string[] = [];
        const channels = { require: () => ({ send: async (c: string) => { sent.push(c); } }) };
        let active = true;
        const cfg = () => ({ drip: [{ id: 'r1', tagId: 't', afterMinutes: 120, text: 'Nhắc', active }] });
        await runDrip({ db, inbox, channels, getConfig: cfg, now, pause: async () => { active = false; } });
        assert.equal(sent.length, 1);
      } finally { await db.close(); }
    });
  })();
});

test('drip: chủ sửa nội dung luật trong lúc chờ → tin sau gửi nội dung mới', async () => {
  await withTestDb(async (schema: string) => {
    await withSchema(schema, async () => {
      const db = await openDatabase();
      const inbox = new Inbox(db);
      try {
        const now = Date.parse('2026-12-19T12:00:00Z'), min = 60_000;
        for (const key of ['zalo:A', 'zalo:B']) {
          await db.exec(`INSERT INTO conversations (key, channel, contact_id, tags, resolved, human_takeover_until, updated_at) VALUES ($1, 'zalo', $2, '["t"]', 0, 0, $3)`, [key, key.slice(5), now - 150 * min]);
          await db.exec(`INSERT INTO messages (conversation_key, role, text, sent_at) VALUES ($1, 'bot', 'giá', $2)`, [key, now - 150 * min]);
        }
        const texts: string[] = [];
        const channels = { require: () => ({ send: async (_c: string, t: string) => { texts.push(t); } }) };
        let text = 'Cũ';
        const cfg = () => ({ drip: [{ id: 'r1', tagId: 't', afterMinutes: 120, text, active: true }] });
        await runDrip({ db, inbox, channels, getConfig: cfg, now, pause: async () => { text = 'Mới'; } });
        assert.deepEqual(texts, ['Cũ', 'Mới']);
      } finally { await db.close(); }
    });
  })();
});

test('market: chưa khai hồ sơ doanh nghiệp → không gom dữ liệu, không tạo việc', async () => {
  const erp = fakeErp() as any;
  await runMarketResearch({ erp, apiKey: 'k', intervalMinutes: 60, profile: null });
  assert.equal(all(erp, 'revidapi-operations/tasks').length, 0);
  assert.equal(all(erp, 'revidapi-operations/documents').length, 0);
});

test('OpsAdvisor: không hồ sơ → không sinh mục tiêu; có hồ sơ → mục tiêu theo đúng ngành', async () => {
  const run = async (businessProfile?: unknown) => {
    const erp = fakeErp() as any;
    await new OpsAdvisor({ erp, reportError: () => {}, getConfig: () => ({ apiKey: '', businessProfile }) }).tick();
    return all(erp, 'revidapi-operations/tasks');
  };
  assert.equal((await run()).length, 0);
  const tasks = await run({ name: 'Xưởng Gỗ An', industry: 'đồ gỗ nội thất' });
  assert.ok(tasks.length > 0);
  assert.ok(tasks.every((v) => !/bánh/i.test(v.description)));
  assert.ok(tasks.some((v) => v.description.includes('Xưởng Gỗ An')));
});

test('normalizeBusinessProfile: thiếu tên/ngành → null; cắt, lọc rỗng, nhận chuỗi dạng a|b', () => {
  assert.equal(normalizeBusinessProfile({ name: 'A' }), null);
  assert.equal(normalizeBusinessProfile(null), null);
  assert.deepEqual(normalizeBusinessProfile({ name: ' An ', industry: 'gỗ', searchKeywords: 'bàn|  |ghế', competitors: ['x', ''] }),
    { name: 'An', industry: 'gỗ', searchKeywords: ['bàn', 'ghế'], competitors: ['x'] });
});

test('ConfigStore: sửa cấu hình khi đang chạy → getConfig thấy ngay và đã ghi ra file', async () => {
  const { ConfigStore } = await import('../dist/backend/modules/chat-hub/config.mjs');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-'));
  try {
    const file = path.join(dir, 'config.json');
    const store = new ConfigStore(file, {});
    const getConfig = () => store.get();
    assert.equal(getConfig().apiKey, '');
    store.patch({ apiKey: 'k-moi' });
    assert.equal(getConfig().apiKey, 'k-moi');
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /k-moi/);   // trên đĩa đã mã hoá
    assert.equal(new ConfigStore(file, {}).get().apiKey, 'k-moi');
    fs.mkdirSync(file + '.tmp');
    assert.throws(() => store.patch({ apiKey: 'error' }));
    assert.equal(getConfig().apiKey, 'k-moi');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('hồ sơ chỉ xoá khi có yêu cầu rõ ràng và không cắt ngầm danh sách', async () => {
  const { parseProfileChange } = await import('../dist/backend/modules/chat-hub/domain/business-profile.mjs');
  const data = { name: 'Gỗ', industry: 'Nội thất', searchKeywords: ['bàn'], competitors: [] };
  for (const invalid of [null, {}, [], { searchKeywords: [] }, { ...data, name: '' }, { ...data, industry: 1 },
    { ...data, remove: true }, { ...data, competitors: Array(11).fill('a') }]) {
    assert.equal(parseProfileChange(invalid), undefined);
  }
  assert.deepEqual(parseProfileChange(data), data);
  assert.equal(parseProfileChange({ remove: true }), null);
});
