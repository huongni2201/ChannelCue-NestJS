import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { withTestDb, withSchema } from './helpers/db.mts';

// Nhân viên AI: duyệt trước khi lưu, ngữ cảnh có giới hạn (audit AI prompt, PROMPT-009, 010, 031, 032).
const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { Erp } = await import('../dist/backend/modules/chat-hub/domain/erp.mjs');
const { AiStaff, AI_STAFF } = await import('../dist/backend/modules/chat-hub/domain/ai-staff.mjs');
const { http } = await import('../dist/backend/modules/chat-hub/lib/http.mjs');

const OPS = 'revidapi-operations';
const marketing = AI_STAFF.find((a) => a.id === 'ai-marketing')!;
const sales = AI_STAFF.find((a) => a.id === 'ai-sales')!;
const work = { report: 'completed', create: [{ store: 'documents', folder: 'Thị trường', name: 'Báo cáo đối thủ', content: 'số liệu' }] };

type Reply = Record<string, unknown> | Error;
async function withStaff(replies: Reply[], fn: (ctx: { staff: InstanceType<typeof AiStaff>; erp: InstanceType<typeof Erp>; sent: string[]; task: () => Promise<Record<string, any>>; docs: () => Promise<Record<string, any>[]> }) => Promise<void>) {
  await withTestDb(async (schema) => {
    await withSchema(schema, async () => {
      const db = await openDatabase(), post = http.post, sent: string[] = [];
      try {
        const erp = new Erp(db);
        await erp.writeMany([{ db: OPS, store: 'tasks', id: 'v1', v: { id: 'v1', name: 'Làm báo cáo', assigneeId: 'ai-marketing', status: 'todo' } }]);
        const staff = new AiStaff({ erp, getConfig: () => ({ apiKey: 'k', apiBaseUrl: 'http://api.test', model: 'm' }), logEvent: () => {}, reportError: () => {} });
        staff.runRound = async () => {};
        http.post = (async (_url: string, body: { messages: { content: string }[] }) => {
          sent.push(body.messages[1].content);
          const reply = replies.shift()!;
          if (reply instanceof Error) throw reply;
          return { status: 200, data: { choices: [{ message: { content: JSON.stringify(reply) } }] } };
        }) as never;
        await fn({ staff, erp, sent, task: () => erp.readOne(OPS, 'tasks', 'v1'), docs: () => erp.readAll(OPS, 'documents') });
      } finally { http.post = post; await db.close(); }
    });
  })();
}

test('kết quả bị AI Điều hành bác thì không được lưu', async () => {
  const no = { passed: false, reason: 'sai số' };
  await withStaff([work, no, work, no], async ({ staff, task, docs }) => {
    await staff.runTask(marketing, await task());
    assert.equal((await docs()).length, 0);
    assert.equal((await task()).status, 'todo');
    await staff.runTask(marketing, await task());
    assert.equal((await docs()).length, 0);
    assert.equal((await task()).status, 'awaiting-approval');
    assert.match((await task()).description, /chưa đạt[\s\S]*KHÔNG được lưu/);
  });
});

test('duyệt thiếu "passed" hoặc lỗi thì ghi chưa kiểm được, không ghi đã duyệt', async () => {
  for (const review of [{ result: 'khong dat' }, { passed: 'false' }, new Error('mất mạng')] as Reply[]) {
    await withStaff([work, review], async ({ staff, task, docs }) => {
      await staff.runTask(marketing, await task());
      assert.equal((await docs()).length, 1);
      assert.match((await task()).description, /Chưa kiểm được/);
      assert.doesNotMatch((await task()).description, /đã duyệt/);
    });
  }
});

test('duyệt đạt thì lưu và ghi đã duyệt', async () => {
  await withStaff([work, { passed: true, reason: 'đúng' }], async ({ staff, task, docs }) => {
    await staff.runTask(marketing, await task());
    assert.equal((await docs()).length, 1);
    assert.match((await task()).description, /✓ AI Điều hành đã duyệt/);
  });
});

test('"Hôm nay" theo giờ Việt Nam, kể cả trước 7 giờ sáng', async () => {
  await withStaff([{ report: 'x' }, { passed: true }], async ({ staff, task, sent }) => {
    mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-24T23:00:00Z') });
    try { await staff.runTask(marketing, await task()); } finally { mock.timers.reset(); }
    assert.match(sent[0], /^Hôm nay 2026-12-25\./);
  });
});

test('ngữ cảnh bán hàng có giới hạn và không gửi số điện thoại khách', async () => {
  await withStaff([{ report: 'x' }, { passed: true }], async ({ staff, erp, task, sent }) => {
    const messages = Array.from({ length: 200 }, (_, i) => ({ from: 'customer', text: `tin ${i} số 0901234567 ${'dài '.repeat(100)}` }));
    await erp.writeMany(Array.from({ length: 100 }, (_, i) => ({ db: OPS, store: 'conversations', id: 'h' + i, v: { id: 'h' + i, name: 'Khách ' + i, channel: 'web', status: 'moi', updatedAt: i, messages } })));
    await erp.writeMany([{ db: 'revidapi-erp', store: 'orders', id: 'd1', v: { id: 'd1', count: 'CHO-1', status: 'pending', customerName: 'A', phoneNumber: '0912345678', lines: [] } }]);
    await staff.runTask(sales, await task());
    assert.ok(sent[0].length < 40_000, String(sent[0].length));
    assert.doesNotMatch(sent[0], /0901234567|0912345678/);
    assert.match(sent[0], /Hội thoại khách chưa xong \(100, chỉ liệt kê 30 cuộc mới nhất\)/);
  });
});
