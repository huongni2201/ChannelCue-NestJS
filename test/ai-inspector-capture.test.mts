// Ghi nhận, mức thu thập, cách ly, lỗi ghi, retry, giới hạn, retention và migration của AI trace. Không gọi AI thật.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';
import { query, tx } from '../dist/backend/infrastructure/db.js';
import { runMigrations } from '../dist/backend/infrastructure/migrate.js';
import {
  addExternal, addNote, addRetrieval, addTool, captureEnabled, cleanupTraces, flushTraces, linkMessage, recordCall,
  setMemory, setOutcome, span, startAiTrace, stopAiTrace, storageStats, updateSettings, withTrace,
} from '../dist/backend/infrastructure/ai-trace/index.js';
import { buildRecords } from '../dist/backend/infrastructure/ai-trace/record.js';
import { callCost } from '../dist/backend/infrastructure/ai-trace/usage.js';
import { DEFAULT_INSPECTOR_SETTINGS } from '../dist/shared/ai-inspector.js';

const PHONE = '0912 345 678';
const API_KEY = 'sk-test-abcdefgh12345678';
const NAME = 'Nguyễn Thị Lan';

const inspector = (fn: () => Promise<void>, settings: Record<string, unknown> = {}) => withTestDb(async () => {
  await startAiTrace();
  try {
    if (Object.keys(settings).length) await updateSettings(settings);
    await fn();
  } finally {
    await stopAiTrace();
  }
});

const rows = async (sql: string, params: unknown[] = []) => { await flushTraces(); return (await query(sql, params)).rows; };

const body = () => ({
  cau: `Ship cho mình, số ${PHONE}, giá 199.000đ còn không?`, ten_nguoi: NAME, ghi_nho: { dia_chi: '12 ngõ 5 Lê Lợi', size: 'M' },
  vai_tro: 'Bạn là nhân viên bán hàng của shop.', lich_su: [{ role: 'user', content: 'Chào shop' }], api_key: API_KEY, model: 'm1', max_tokens: 600,
});
const segments = (sent: ReturnType<typeof body>) => [
  { category: 'persona' as const, role: 'system', sourceType: 'chat-hub.config.persona', content: sent.vai_tro },
  { category: 'customer_profile' as const, sourceType: 'chat-hub.sender', content: sent.ten_nguoi },
  { category: 'memory' as const, sourceType: 'chat-hub.memory', content: `địa chỉ: ${sent.ghi_nho.dia_chi}\nsize: M` },
  { category: 'user_message' as const, role: 'user', sourceType: 'chat-hub.message', content: sent.cau },
];

async function reply(sent: ReturnType<typeof body>, answer = `Dạ chị ${NAME} ơi, áo còn ạ.`) {
  return withTrace({ botId: 'chat-hub', source: 'chat-hub', executionType: 'reply', channel: 'web', conversationId: 'web:khach-1' }, async () => {
    await span('search', 'Tìm tài liệu', async () => {
      addRetrieval({ originalQuery: sent.cau, searchQuery: sent.cau, rewrittenKeywords: ['áo'], method: 'fts', topK: 4, durationMs: 3, error: null,
        chunks: [{ source: 'bang-gia.txt', chunkId: '1', content: `Áo thun 199.000đ, gọi ${PHONE} để đặt`, score: null, scoreType: null, rank: 1, strong: true, included: true, exclusionReason: null, tokenCount: null, truncated: false }] });
    });
    addExternal({ source: 'Kho hàng', operation: 'findProducts', at: Date.now(), mode: 'synced', lastSyncedAt: null, recordCount: 1, records: [{ name: 'Áo thun', phoneNumber: PHONE }], fields: ['name', 'phoneNumber'], includedText: 'Áo thun: còn 5', durationMs: 1, status: 'ok', error: null, tokenCount: null });
    setMemory({ summary: `Khách ${NAME} hỏi áo`, customerMemory: { size: 'M', phoneNumber: PHONE }, customerProfile: { name: NAME }, messagesBefore: 8, messagesAfter: 6, budget: '6 tin', history: [{ role: 'customer', text: `Số mình ${PHONE}`, sentAt: 1, included: true, exclusionReason: null, truncated: false }] });
    const out = await recordCall({
      purpose: 'tra-loi', provider: 'RevidAPI', model: 'm1', captureBoundary: 'revidapi-kenh-chat-body', request: () => sent, parameters: { max_tokens: 600 },
      segments: () => segments(sent),
      describe: (r: { text: string }) => ({ response: { choices: [r.text] }, parsed: r.text, finishReason: 'stop', usage: { inputTokens: 100, outputTokens: 20 } }),
    }, async () => ({ text: answer }));
    addTool({ name: 'gui_tin', arguments: { phone: PHONE }, status: 'queued', result: `Đã xếp hàng, token ${API_KEY}` });
    addNote('Máy chủ tự ghép prompt hệ thống.');
    setOutcome('ai', out.text);
    linkMessage('incoming', 10);
    linkMessage('outgoing', 11, out.text);
    return out;
  });
}

const dumpDatabase = async () => {
  await flushTraces();
  const tables = ['ai_traces', 'ai_model_calls', 'ai_prompt_segments', 'ai_diagnostics'];
  return JSON.stringify(await Promise.all(tables.map(async (t) => (await query(`SELECT * FROM ${t}`)).rows)));
};

test('redacted: lưu trace đầy đủ, không còn khoá, SĐT, tên, địa chỉ; giá giữ nguyên; đối tượng gốc không đổi', inspector(async () => {
  const sent = body();
  const before = structuredClone(sent);
  await reply(sent);
  assert.deepEqual(sent, before);
  const dump = await dumpDatabase();
  for (const secret of [PHONE, API_KEY, NAME, '12 ngõ 5 Lê Lợi']) assert.ok(!dump.includes(secret), secret);
  assert.ok(dump.includes('199.000đ'));
  const [trace] = await rows('SELECT * FROM ai_traces');
  assert.equal(trace.status, 'completed');
  assert.equal(trace.outcome, 'ai');
  assert.equal(trace.outgoing_message_id, 11);
  assert.equal(trace.incoming_message_id, 10);
  assert.equal(trace.capture_level, 'redacted');
  assert.equal(trace.redacted, 1);
  assert.equal(trace.total_tokens, 120);
  assert.equal(trace.usage_source, 'provider');
  assert.equal(trace.estimated_cost, null);
  assert.equal(trace.tool_count, 1);
  assert.equal((await rows('SELECT count(*) AS n FROM ai_prompt_segments'))[0].n, 4);
  assert.equal(JSON.parse(trace.timeline)[0].name, 'search');
}, { captureLevel: 'redacted' }));

test('metadata (mặc định): có số liệu và nguồn, không có nội dung nào', inspector(async () => {
  await reply(body());
  const dump = await dumpDatabase();
  for (const text of [PHONE, API_KEY, NAME, '199.000', 'nhân viên bán hàng', 'Chào shop', 'Áo thun', 'còn ạ']) assert.ok(!dump.includes(text), text);
  const [trace] = await rows('SELECT * FROM ai_traces');
  assert.equal(trace.capture_level, 'metadata');
  assert.equal(trace.final_message, null);
  assert.equal(trace.total_tokens, 120);
  const found = await rows('SELECT content, source_type, original_length FROM ai_prompt_segments ORDER BY sequence');
  assert.equal(found[0].content, null);
  assert.equal(found[0].source_type, 'chat-hub.config.persona');
  assert.ok(found[0].original_length > 0);
}));

test('off và AI_INSPECTOR=off: không gọi thunk, không ghi gì, kết quả đi qua nguyên vẹn', inspector(async () => {
  let thunks = 0;
  const run = () => withTrace({ botId: 'b', source: 's', executionType: 'e' }, () => recordCall({
    purpose: 'p', provider: 'x', model: 'm', captureBoundary: 'openai-chat-body',
    request: () => { thunks++; return {}; }, segments: () => { thunks++; return []; },
  }, async () => 'ok'));
  await updateSettings({ captureLevel: 'off' });
  assert.equal(await run(), 'ok');
  assert.equal(captureEnabled(), false);
  await updateSettings({ captureLevel: 'redacted' });
  process.env.AI_INSPECTOR = 'off';
  try {
    assert.equal(await run(), 'ok');
    assert.equal(captureEnabled(), false);
  } finally {
    delete process.env.AI_INSPECTOR;
  }
  assert.equal(thunks, 0);
  assert.equal((await rows('SELECT count(*) AS n FROM ai_traces'))[0].n, 0);
}));

test('request gửi đi giống hệt nhau ở cả ba mức; lỗi trong thunk/describe không làm hỏng lời gọi', inspector(async () => {
  const seen: string[] = [];
  for (const captureLevel of ['off', 'metadata', 'redacted'] as const) {
    await updateSettings({ captureLevel });
    const sent = body();
    await recordCall({ purpose: 'p', provider: 'x', model: 'm', captureBoundary: 'openai-chat-body', request: () => sent, segments: () => segments(sent) },
      async () => { seen.push(JSON.stringify(sent)); });
  }
  assert.equal(new Set(seen).size, 1);
  let runs = 0;
  const value = { id: 1 };
  const out = await recordCall({
    purpose: 'broken', provider: 'x', model: 'm', captureBoundary: 'openai-chat-body',
    request: () => { throw new Error('thunk'); }, segments: () => { throw new Error('thunk'); }, describe: () => { throw new Error('describe'); },
  }, async () => { runs++; return value; });
  assert.equal(out, value);
  assert.equal(runs, 1);
  const failure = new Error('provider down');
  await assert.rejects(recordCall({ purpose: 'broken', provider: 'x', model: 'm', captureBoundary: 'openai-chat-body', request: () => ({}) }, async () => { throw failure; }), (e) => e === failure);
  await flushTraces();
}));

test('hai lượt song song không lẫn dữ liệu của nhau', inspector(async () => {
  let release!: () => void;
  const both = new Promise<void>((resolve) => { release = resolve; });
  let waiting = 0;
  const turn = (who: string) => withTrace({ botId: who, source: who, executionType: 'reply', conversationId: who }, async () => {
    addNote(`note-${who}`);
    if (++waiting === 2) release();
    await both;
    await recordCall({ purpose: 'p', provider: 'x', model: who, captureBoundary: 'openai-chat-body', request: () => ({ who }),
      segments: () => [{ category: 'user_message', sourceType: 's', content: `câu của ${who}` }] }, async () => who);
    addTool({ name: `tool-${who}`, status: 'ok' });
  });
  await Promise.all([turn('alpha'), turn('beta')]);
  const found = await rows('SELECT t.bot_id, t.notes, t.tools, s.content FROM ai_traces t JOIN ai_prompt_segments s ON s.trace_id = t.id ORDER BY t.bot_id');
  assert.equal(found.length, 2);
  for (const row of found) {
    const other = row.bot_id === 'alpha' ? 'beta' : 'alpha';
    assert.ok(row.content.endsWith(row.bot_id));
    assert.ok(!(row.notes + row.tools).includes(other));
  }
}, { captureLevel: 'redacted' }));

test('ghi trace lỗi: lượt trả lời vẫn chạy và trả kết quả', inspector(async () => {
  await query('DROP TABLE ai_prompt_segments');
  assert.deepEqual(await reply(body(), 'completed'), { text: 'completed' });
  await flushTraces();
  // Giao dịch ghi bị huỷ nguyên khối: chỉ còn hàng 'running'.
  assert.deepEqual((await query('SELECT status FROM ai_traces')).rows.map((r) => r.status), ['running']);
  await query('DROP TABLE ai_traces');
  assert.deepEqual(await reply(body(), 'vẫn xong'), { text: 'vẫn xong' });
  await flushTraces();
}));

test('ghi trace không chui vào giao dịch đang mở của luồng nghiệp vụ', inspector(async () => {
  await assert.rejects(tx(async () => {
    await recordCall({ purpose: 'p', provider: 'x', model: 'm', captureBoundary: 'openai-chat-body', request: () => ({}) }, async () => 1);
    await new Promise((resolve) => setTimeout(resolve, 30));
    throw new Error('rollback nghiệp vụ');
  }));
  assert.deepEqual((await rows('SELECT status FROM ai_traces')).map((r) => r.status), ['completed']);
}));

test('gọi lại sau lỗi: attempt tăng, trỏ về lần trước; dự phòng được chẩn đoán', inspector(async () => {
  await withTrace({ botId: 'chat-hub', source: 'chat-hub', executionType: 'reply' }, async () => {
    const call = (model: string, fail: boolean) => recordCall({ purpose: 'tra-loi', provider: 'RevidAPI', model, captureBoundary: 'revidapi-kenh-chat-body', request: () => ({ model }) },
      async () => { if (fail) throw new Error('timeout'); return 'ok'; });
    await assert.rejects(call('a', true));
    await call('b', false);
  });
  const calls = await rows('SELECT id, attempt_number, parent_call_id, status, error FROM ai_model_calls ORDER BY sequence');
  assert.deepEqual(calls.map((c) => [c.attempt_number, c.status]), [[1, 'error'], [2, 'ok']]);
  assert.equal(calls[1].parent_call_id, calls[0].id);
  const [trace] = await rows('SELECT status, retry_count, model, error_summary, warning_count FROM ai_traces');
  assert.deepEqual([trace.status, trace.retry_count, trace.model, trace.error_summary], ['completed', 1, 'b', null]);
  assert.equal(trace.warning_count, 1);
}));

test('lỗi trả về không ném, lỗi ném ra ngoài và lượt không làm gì', inspector(async () => {
  await recordCall({ purpose: 'p', provider: 'x', model: 'm', captureBoundary: 'openai-chat-body', request: () => ({}), describe: () => ({ error: 'HTTP 429' }) }, async () => ({ status: 429 }));
  await assert.rejects(withTrace({ botId: 'b', source: 's', executionType: 'boom' }, async () => { throw new Error('mất DB'); }), /mất DB/);
  await withTrace({ botId: 'b', source: 's', executionType: 'silent' }, async () => { setOutcome('silent'); });
  const found = await rows('SELECT execution_type, status, outcome, error_summary, total_tokens, usage_source FROM ai_traces ORDER BY execution_type');
  assert.deepEqual(found.map((r) => [r.execution_type, r.status]), [['boom', 'failed'], ['p', 'failed']]);
  assert.equal(found[1].error_summary, 'HTTP 429');
  assert.equal(found[0].outcome, 'error');
  assert.equal(found[0].total_tokens, null);
  assert.equal(found[0].usage_source, 'unknown');
}));

test('giới hạn kích thước: cắt trường dài kèm độ dài gốc và giữ dưới trần mỗi trace', inspector(async () => {
  const long = 'câu rất dài. '.repeat(2000);
  await recordCall({ purpose: 'p', provider: 'x', model: 'm', captureBoundary: 'openai-chat-body', request: () => ({ messages: [{ content: long }] }),
    segments: () => Array.from({ length: 30 }, (_, i) => ({ category: 'rag' as const, sourceType: `doc.${i}`, content: long })),
    describe: () => ({ response: { text: long }, parsed: long }) }, async () => 1);
  const [trace] = await rows('SELECT truncated, bytes FROM ai_traces');
  assert.equal(trace.truncated, 1);
  const contents = await rows('SELECT content, original_length FROM ai_prompt_segments');
  assert.equal(contents.length, 30);
  assert.ok(contents.every((c) => c.original_length === long.length && (c.content === null || Buffer.byteLength(c.content) < 1200)));
  const [call] = await rows('SELECT request, response FROM ai_model_calls');
  assert.ok((call.request + call.response).length < 4000);
  const content = await rows(`SELECT (SELECT coalesce(sum(length(content)), 0) FROM ai_prompt_segments)
    + (SELECT sum(length(coalesce(request, '')) + length(coalesce(response, ''))) FROM ai_model_calls) AS n`);
  assert.ok(content[0].n < 8 * 1024);
}, { captureLevel: 'redacted', maxPayloadKB: 1, maxTraceKB: 8 }));

test('retention: xoá hết hạn, xoá cũ nhất khi vượt trần, đổi thời gian lưu áp cho trace cũ', inspector(async () => {
  const one = () => recordCall({ purpose: 'p', provider: 'x', model: 'm', captureBoundary: 'openai-chat-body', request: () => ({}) }, async () => 1);
  for (let i = 0; i < 3; i++) await one();
  await rows('SELECT 1');
  const now = Date.now();
  await query('UPDATE ai_traces SET expires_at = $1 WHERE rowid = 1', [now - 1]);
  assert.equal(await cleanupTraces(now), 1);
  await query('UPDATE ai_traces SET bytes = 700000, started_at = rowid');
  const newest = (await query('SELECT id FROM ai_traces ORDER BY started_at DESC LIMIT 1')).rows[0].id;
  await updateSettings({ maxTotalMB: 1 });
  assert.deepEqual((await query('SELECT id FROM ai_traces')).rows.map((r) => r.id), [newest]);
  assert.equal((await storageStats()).traceCount, 1);
  assert.equal((await query('SELECT count(*) AS n FROM ai_model_calls')).rows[0].n, 1);
  await updateSettings({ retentionDays: 1 });
  assert.equal((await storageStats()).traceCount, 0);
}));

test('khởi động lại: trace running thành interrupted; cài đặt đã lưu được nạp lại; hỏng thì tắt', inspector(async () => {
  let finish!: () => void;
  const hanging = recordCall({ purpose: 'p', provider: 'x', model: 'm', captureBoundary: 'openai-chat-body', request: () => ({}) }, () => new Promise<void>((resolve) => { finish = resolve; }));
  assert.equal((await rows('SELECT status FROM ai_traces'))[0].status, 'running');
  await updateSettings({ captureLevel: 'redacted' });
  await stopAiTrace();
  assert.equal(captureEnabled(), false);
  await startAiTrace();
  assert.equal(captureEnabled(), true);
  assert.equal((await query('SELECT status FROM ai_traces')).rows[0].status, 'interrupted');
  finish();
  await hanging;
  await flushTraces();
  await query(`UPDATE ai_inspector_settings SET data = '{"captureLevel":"all"}'`);
  await stopAiTrace();
  await startAiTrace();
  assert.equal(captureEnabled(), false);
}));

test('trace của cuộc trò chuyện bị xoá thì mất theo, kể cả khi đang chạy; tin nhắn giữ nguyên', inspector(async () => {
  await query("INSERT INTO conversations(key, channel, contact_id, updated_at) VALUES('web:khach-1','web','khach-1',1)");
  await query("INSERT INTO messages(conversation_key, role, text, sent_at) VALUES('web:khach-1','bot','chào',1)");
  await reply(body());
  assert.equal((await rows('SELECT count(*) AS n FROM ai_traces'))[0].n, 1);
  await query("DELETE FROM ai_traces");
  assert.equal((await rows('SELECT count(*) AS n FROM messages'))[0].n, 1);
  let finish!: () => void;
  const running = withTrace({ botId: 'chat-hub', source: 'chat-hub', executionType: 'reply', conversationId: 'web:khach-1' },
    () => recordCall({ purpose: 'p', provider: 'x', model: 'm', captureBoundary: 'openai-chat-body', request: () => ({}) }, () => new Promise<void>((resolve) => { finish = resolve; })));
  assert.equal((await rows('SELECT count(*) AS n FROM ai_traces'))[0].n, 1);
  await query("DELETE FROM conversations");
  finish();
  await running;
  assert.equal((await rows('SELECT count(*) AS n FROM ai_traces'))[0].n, 0);
}));

test('làm sạch lỗi: chỉ còn metadata, không có dữ liệu thô', () => {
  const trap = Object.defineProperty({ text: PHONE }, 'boom', { enumerable: true, get: () => { throw new Error('boom'); } });
  const buffer = {
    id: 'trc_1', correlationId: 'c', level: 'redacted', meta: { botId: 'b', source: 's', executionType: 'e' }, startedAt: 1, completedAt: 2,
    failed: false, errorSummary: PHONE, outcome: null, outgoingMessageId: 1, postProcessed: PHONE, finalMessage: PHONE, timeline: [], retrieval: [], external: [],
    memory: null, tools: [], notes: [PHONE], pending: 0, closed: true, persisted: false,
    calls: [{ id: 'call_1', parentCallId: null, sequence: 1, attemptNumber: 1, purpose: 'p', provider: 'x', model: 'm', captureBoundary: 'openai-chat-body', status: 'error', error: PHONE, startedAt: 1, completedAt: 2,
      parameters: trap, request: { note: PHONE }, response: { raw: PHONE, parsed: PHONE, finishReason: null, model: null }, usage: null, segments: [] }],
  };
  const records = buildRecords(buffer as never, DEFAULT_INSPECTOR_SETTINGS, []);
  assert.ok(!JSON.stringify(records).includes(PHONE));
  assert.equal(records.trace.capture_level, 'metadata');
  assert.equal(records.trace.redacted, false);
  assert.equal(records.calls[0].request, null);
});

test('chi phí chỉ tính khi người dùng đặt đơn giá đúng provider và model', () => {
  const rates = [{ provider: 'RevidAPI', model: 'm1', unit: 'tokens' as const, vnd: 50 }, { provider: 'agy', model: 'g', unit: 'api_calls' as const, vnd: 200 }];
  assert.equal(callCost(rates, 'RevidAPI', 'm1', 2000), 100);
  assert.equal(callCost(rates, 'agy', 'g', null), 200);
  assert.equal(callCost(rates, 'RevidAPI', 'm2', 2000), null);
  assert.equal(callCost(rates, 'RevidAPI', 'm1', null), null);
});

test('migration 010 chạy trên DB cũ đang có dữ liệu', async () => {
  const old = mkdtempSync(path.join(tmpdir(), 'cc-ai-mig-'));
  cpSync(path.resolve(import.meta.dirname, '../backend/migrations'), old, { recursive: true, filter: (src) => !path.basename(src).startsWith('010') });
  try {
    await withTestDb(async () => {
      await runMigrations(old);
      await query("INSERT INTO conversations(key, channel, contact_id, updated_at) VALUES('web:cu','web','cu',1)");
      assert.deepEqual(await runMigrations(), ['010-ai-inspector.sql']);
      assert.equal((await query('SELECT count(*) AS n FROM conversations')).rows[0].n, 1);
      assert.equal((await query('SELECT count(*) AS n FROM ai_traces')).rows[0].n, 0);
    }, { migrate: false })();
  } finally {
    rmSync(old, { recursive: true, force: true });
  }
});
