// Gắn capture vào luồng trả lời khách: request gửi đi không đổi, lỗi ghi trace không mất câu trả lời, không lẫn cuộc.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';
import { makeEngine, mockModel } from './helpers/fake-reply-engine.mts';
import { query } from '../dist/backend/infrastructure/db.js';
import { flushTraces, startAiTrace, stopAiTrace, updateSettings } from '../dist/backend/infrastructure/ai-trace/index.js';
import * as store from '../dist/backend/modules/ai-inspector/queries.js';
import { previewReply } from '../dist/backend/modules/chat-hub/domain/reply-preview.mjs';

const traces = async () => { await flushTraces(); return (await store.listTraces({ page: 1, pageSize: 50 })).items; };
const detail = async (conversationId: string) => {
  const found = (await traces()).find((t) => t.conversationId === conversationId);
  assert.ok(found, `thiếu trace của ${conversationId}`);
  return (await store.traceDetail(found.id))!;
};
const inspected = (fn: () => Promise<void>) => withTestDb(async () => {
  await startAiTrace();
  try { await fn(); } finally { await stopAiTrace(); }
});

test('request gửi nhà cung cấp y hệt khi Inspector OFF / METADATA / REDACTED', inspected(async () => {
  const sent: unknown[] = [];
  for (const captureLevel of ['off', 'metadata', 'redacted'] as const) {
    await updateSettings({ captureLevel });
    const model = mockModel();
    try {
      const { engine } = makeEngine({ fallbackModel: 'model-b' });
      assert.equal(await engine.reply('web', 'u1', 'Cây kim tiền giá bao nhiêu? SĐT 0987654321'), 'Dạ còn ạ');
      await flushTraces();
      sent.push(model.calls);
    } finally { model.restore(); }
  }
  assert.deepStrictEqual(sent[1], sent[0]);
  assert.deepStrictEqual(sent[2], sent[0]);
  assert.equal((await traces()).length, 2, 'OFF không ghi trace');
}));

test('trace REDACTED có persona, tài liệu, lần gọi; không lộ SĐT hay khoá API', inspected(async () => {
  await updateSettings({ captureLevel: 'redacted' });
  const model = mockModel();
  try {
    const { engine, config } = makeEngine();
    await engine.reply('web', 'u2', 'Giá cây kim tiền? gọi mình 0987654321');
    const trace = await detail('web:u2');
    assert.equal(trace.status, 'completed');
    assert.equal(trace.calls.length, 1);
    const segments = await store.callSegments(trace.calls[0].id);
    for (const category of ['system', 'user_message', 'rag', 'persona']) assert.ok(segments.some((s) => s.category === category), category);
    assert.equal(segments.find((s) => s.category === 'system')!.content, '', 'không bịa prompt phía máy chủ');
    assert.deepEqual(trace.retrieval.flatMap((r) => r.chunks).filter((c) => c.included).map((c) => c.source), ['gia.txt'], 'tab Kiến thức có đoạn đã dùng');
    assert.ok(trace.memory, 'tab Bộ nhớ có dữ liệu của lượt thật');
    // Đoạn mô tả khớp body gửi đi: quy tắc dữ liệu có mặt ở cả hai.
    const rules = segments.find((s) => s.sourceType === 'chat-hub.data-rules')!;
    assert.ok(String(model.calls[0].body.vai_tro).includes(rules.content!));
    const stored = JSON.stringify([trace, segments, await store.callDetail(trace.calls[0].id)]);
    assert.ok(!stored.includes('0987654321') && !stored.includes(config.apiKey));
  } finally { model.restore(); }
}));

test('hai cuộc chạy đồng thời không lẫn dữ liệu', inspected(async () => {
  await updateSettings({ captureLevel: 'redacted' });
  const model = mockModel(async (body) => {
    await new Promise((r) => setTimeout(r, String(body.cau).includes('AAA') ? 40 : 5));
    return { content: 'ok' };
  });
  try {
    const { engine } = makeEngine();
    await Promise.all([engine.reply('web', 'a', 'hỏi AAA nhé'), engine.reply('web', 'b', 'hỏi BBB nhé')]);
    for (const [key, own, other] of [['web:a', 'AAA', 'BBB'], ['web:b', 'BBB', 'AAA']]) {
      const trace = await detail(key);
      const content = JSON.stringify(await store.callSegments(trace.calls[0].id));
      assert.ok(content.includes(own) && !content.includes(other), key);
    }
  } finally { model.restore(); }
}));

test('ghi trace lỗi: khách vẫn nhận câu trả lời', inspected(async () => {
  await query('DROP TABLE ai_prompt_segments');
  const model = mockModel();
  try {
    const { engine } = makeEngine();
    assert.equal(await engine.reply('web', 'u3', 'Giá cây kim tiền?'), 'Dạ còn ạ');
    await flushTraces();
  } finally { model.restore(); }
}));

test('model chính lỗi mạng: ghi cả hai lần gọi; máy chủ lỗi 500: kết cục là câu báo lỗi', inspected(async () => {
  await updateSettings({ captureLevel: 'redacted' });
  const fallback = mockModel((_body, n) => n === 1 ? new Error('timeout') : { content: 'dự phòng đây' });
  try {
    const { engine } = makeEngine({ fallbackModel: 'model-b' });
    assert.equal(await engine.reply('web', 'f', 'Giá cây kim tiền?'), 'dự phòng đây');
    const trace = await detail('web:f');
    assert.deepEqual(trace.calls.map((c) => [c.model, c.status]), [['model-a', 'error'], ['model-b', 'ok']]);
  } finally { fallback.restore(); }
  const broken = mockModel(() => ({ status: 500 }));
  try {
    const { engine } = makeEngine({ onErrorReply: 'Shop bận, chờ em chút ạ' });
    assert.equal(await engine.reply('web', 'e', 'Giá cây kim tiền?'), 'Shop bận, chờ em chút ạ');
    assert.equal((await detail('web:e')).outcome, 'fallback_reply');
  } finally { broken.restore(); }
}));

test('Xem trước Prompt: cùng body với lượt thật, không gọi AI, không ghi gì', inspected(async () => {
  const model = mockModel();
  try {
    const { engine, writes, sent } = makeEngine();
    const preview = await previewReply(engine, { message: 'Giá cây kim tiền?' });
    assert.equal(model.calls.length, 0);
    assert.deepEqual([writes, sent], [[], []]);
    assert.deepEqual(await traces(), []);
    await engine.reply('web', 'p', 'Giá cây kim tiền?');
    const real = model.calls[0].body;
    const built = preview.request as Record<string, unknown>;
    assert.deepEqual(Object.keys(built), Object.keys(real));
    for (const key of ['cau', 'doan', 'vai_tro', 'model', 'max_tokens', 'co_tai_lieu']) assert.deepEqual(built[key], real[key], key);
    const off = await previewReply(engine, { message: 'x', passages: [{ source: 's', text: 'tắt', enabled: false }] });
    assert.deepEqual((off.request as { doan: string[] }).doan, []);
  } finally { model.restore(); }
}));
