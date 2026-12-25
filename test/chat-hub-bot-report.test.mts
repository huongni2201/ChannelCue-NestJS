import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { withTestDb, withSchema } from './helpers/db.mts';

const { botReport } = await import('../dist/backend/modules/chat-hub/domain/bot-report.mjs');
const { ReportsController } = await import('../dist/backend/modules/chat-hub/http/controllers/reports.controller.mjs');
const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');

test('botReport: tỉ lệ bot tự xử lý và thời gian phản hồi đầu', () => {
  const rows = [
    { conversation_key: 'a', role: 'customer', sent_at: 0 },
    { conversation_key: 'a', role: 'bot', sent_at: 4000 },
    { conversation_key: 'b', role: 'customer', sent_at: 0 },
    { conversation_key: 'b', role: 'staff', sent_at: 60_000 },
    { conversation_key: 'c', role: 'bot', sent_at: 0 },
  ];
  const r = botReport(rows);
  assert.deepEqual([r.conversations, r.botOnly, r.botOnlyRate, r.avgFirstReplySec], [2, 1, 0.5, 32]);
  assert.deepEqual(r.byStaff, [
    { role: 'bot', replies: 2 },
    { role: 'staff', replies: 1 },
  ]);
});

test('botReport: không có dữ liệu → avgFirstReplySec null, rate 0', () => {
  const r = botReport([]);
  assert.deepEqual([r.conversations, r.botOnly, r.avgFirstReplySec, r.botOnlyRate], [0, 0, null, 0]);
  assert.deepEqual(r.byStaff, []);
});

test('botReport: bỏ qua ghi chú/lỗi, tin bot chủ động trước tin khách, và cuộc chưa trả lời', () => {
  const rows = [
    // Bot chủ động gửi trước rồi khách mới nhắn, sau đó bot mới trả lời
    { conversation_key: 'a', role: 'bot', sent_at: 1000 },
    { conversation_key: 'a', role: 'customer', sent_at: 10_000 },
    { conversation_key: 'a', role: 'note', sent_at: 11_000 },
    { conversation_key: 'a', role: 'error', sent_at: 12_000 },
    { conversation_key: 'a', role: 'bot', sent_at: 20_000 },
    // Cuộc khách nhắn chưa ai trả lời → không tính botOnly, không tính avgFirstReplySec
    { conversation_key: 'b', role: 'customer', sent_at: 5000 },
    // Cuộc chỉ có bot (chủ động nhắn) → không tính vào conversations hay thời gian phản hồi
    { conversation_key: 'c', role: 'bot', sent_at: 5000 },
  ];
  const r = botReport(rows);
  assert.deepEqual([r.conversations, r.botOnly, r.botOnlyRate, r.avgFirstReplySec], [2, 1, 0.5, 10]);
});

test('ReportsController: GET api/reports/bot lọc theo days và bỏ kênh thử bot (sandbox:)', withTestDb(async (schema) => {
    await withSchema(schema, async () => {
      const db = await openDatabase();
      try {
        const now = Date.now();
        const old = now - 20 * 86400e3;
        await db.exec(
          "INSERT INTO messages (conversation_key, role, text, sent_at) VALUES ($1, $2, $3, $4)",
          ['zalo:1', 'customer', 'hi', now - 10_000],
        );
        await db.exec(
          "INSERT INTO messages (conversation_key, role, text, sent_at) VALUES ($1, $2, $3, $4)",
          ['zalo:1', 'bot', 'chào', now - 4000],
        );
        // Tin quá hạn (> 7 ngày) không tính khi days=7
        await db.exec(
          "INSERT INTO messages (conversation_key, role, text, sent_at) VALUES ($1, $2, $3, $4)",
          ['zalo:old', 'customer', 'cũ', old],
        );
        await db.exec(
          "INSERT INTO messages (conversation_key, role, text, sent_at) VALUES ($1, $2, $3, $4)",
          ['zalo:old', 'staff', 'trả lời cũ', old + 20_000],
        );
        // Kênh thử bot không tính vào báo cáo thật
        await db.exec(
          "INSERT INTO messages (conversation_key, role, text, sent_at) VALUES ($1, $2, $3, $4)",
          ['sandbox:1', 'customer', 'test', now - 5000],
        );
        await db.exec(
          "INSERT INTO messages (conversation_key, role, text, sent_at) VALUES ($1, $2, $3, $4)",
          ['sandbox:1', 'bot', 'ok', now - 4000],
        );

        const req = Object.assign(Readable.from([]), {
          method: 'GET',
          url: '/chat-hub/api/reports/bot?days=7',
          headers: {},
          socket: { remoteAddress: '127.0.0.1' },
        });
        const res = {
          status: 0,
          headers: {} as Record<string, string>,
          body: '',
          writeHead(code: number, h: Record<string, string> = {}) {
            this.status = code;
            this.headers = h;
          },
          end(b = '') {
            this.body = String(b);
          },
        };
        const ctrl = new ReportsController({ db } as never);
        await (ctrl.getApiReportsBot as unknown as (q: unknown, r: unknown) => Promise<void>)(req, res);
        assert.equal(res.status, 200);
        const body = JSON.parse(res.body);
        assert.deepEqual(
          [body.conversations, body.botOnly, body.botOnlyRate, body.avgFirstReplySec],
          [1, 1, 1, 6],
        );
      } finally {
        await db.close();
      }
    });
  }));
