// Mỗi luật PROMPT_001..024 có một trường hợp phải báo và một trường hợp không được báo.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diagnose, RULES, type DiagnosisCall, type DiagnosisInput } from '../dist/backend/infrastructure/ai-trace/diagnostics.js';
import type { PromptSegment, RetrievalChunk, SegmentCategory } from '../shared/ai-inspector.ts';

let n = 0;
const seg = (category: SegmentCategory, content: string | null, extra: Partial<PromptSegment> = {}): PromptSegment => ({
  id: `seg_${++n}`, callId: 'call_1', sequence: n, role: null, category, sourceType: `test.${category}`, sourceReference: null, promptVersionId: null,
  content, tokenCount: content ? Math.ceil(content.length / 3) : null, tokenCountSource: 'estimated', included: true, exclusionReason: null,
  truncated: false, originalLength: content?.length ?? 0, finalLength: content?.length ?? 0, metadata: {}, ...extra,
});
const call = (segments: PromptSegment[] = [], extra: Partial<DiagnosisCall> = {}): DiagnosisCall =>
  ({ id: 'call_1', purpose: 'reply', attemptNumber: 1, status: 'ok', error: null, inputTokens: 100, usageSource: 'estimated', segments, ...extra });
const input = (extra: Partial<DiagnosisInput> = {}): DiagnosisInput => ({
  botId: 'chat-hub', status: 'completed', outcome: 'ai', promptVersionId: null, tokenBudget: 0, externalStaleMinutes: 0,
  calls: [], retrieval: [], external: [], memory: null, tools: [], timeline: [], ...extra,
});
const withSegments = (...segments: PromptSegment[]) => input({ calls: [call(segments)] });
const chunk = (content: string, extra: Partial<RetrievalChunk> = {}): RetrievalChunk =>
  ({ source: 'gia.txt', chunkId: null, content, score: null, scoreType: null, rank: 1, strong: true, included: true, exclusionReason: null, tokenCount: 1, truncated: false, ...extra });
const retrieval = (chunks: RetrievalChunk[], error: string | null = null) =>
  [{ originalQuery: 'q', searchQuery: 'q', rewrittenKeywords: [], method: 'fts', topK: 4, durationMs: 1, error, chunks }];
const external = (status: 'ok' | 'empty' | 'timeout', mode: 'live' | 'synced' = 'live', lastSyncedAt: number | null = null) =>
  [{ source: 'Kho hàng', operation: 'findProducts', at: 3_600_000, mode, lastSyncedAt, recordCount: 0, records: null, fields: [], includedText: null, durationMs: 1, status, error: null, tokenCount: null }];
const tool = (status: 'ok' | 'failed') =>
  [{ id: 't', name: 'tao_don', description: null, arguments: null, parentCallId: null, nextCallId: null, requested: true, accepted: true, executed: true, status, validation: null, durationMs: null, result: null, error: null, retryCount: 0 }];

const RULE_LINE = 'Luôn trả lời ngắn gọn và lịch sự với khách hàng.';
const PASSAGE = 'Áo thun cotton giá 199.000đ, giao hàng trong hai ngày làm việc.';

const CASES: Record<string, [positive: DiagnosisInput, negative: DiagnosisInput]> = {
  PROMPT_001: [withSegments(seg('system', RULE_LINE), seg('business_rule', RULE_LINE)), withSegments(seg('system', RULE_LINE), seg('rag', RULE_LINE))],
  PROMPT_002: [withSegments(seg('persona', `${RULE_LINE}\n${RULE_LINE}`)), withSegments(seg('persona', RULE_LINE), seg('system', 'Trả lời bằng tiếng Việt có dấu đầy đủ.'))],
  PROMPT_003: [withSegments(seg('persona', '  ')), withSegments(seg('persona', 'Thân thiện'))],
  PROMPT_004: [withSegments(seg('persona', 'Chào {{ten_khach}} nhé')), withSegments(seg('user_message', 'mã {{abc}} là gì'), seg('persona', 'JSON {"a": 1}'))],
  PROMPT_005: [withSegments(seg('persona', 'Tên shop: undefined\nHotline: null')), withSegments(seg('output_contract', 'Trả null nếu không có'), seg('persona', 'không có thì bỏ qua null-safe'))],
  PROMPT_006: [withSegments(seg('external_data', 'Sản phẩm: [object Object]')), withSegments(seg('user_message', '[object Object]'))],
  PROMPT_007: [withSegments(seg('history', 'còn áo không', { role: 'user' }), seg('user_message', 'còn áo không', { role: 'user' })),
    withSegments(seg('history', 'còn áo không', { role: 'user' }), seg('history', 'còn ạ', { role: 'assistant' }), seg('history', 'giá bao nhiêu', { role: 'user' }), seg('history', '199k', { role: 'assistant' }), seg('user_message', 'còn áo không'))],
  PROMPT_008: [withSegments(seg('history', 'Áo này còn size M không ạ shop', { role: 'user' }), seg('history', 'Áo này còn size M không ạ shop', { role: 'user' })),
    withSegments(seg('history', 'ok', { role: 'user' }), seg('history', 'ok', { role: 'user' }))],
  PROMPT_009: [input({ retrieval: retrieval([chunk(PASSAGE), chunk(PASSAGE, { rank: 2 })]) }), input({ retrieval: retrieval([chunk(PASSAGE), chunk('Đổi trả trong bảy ngày.', { rank: 2 })]) })],
  PROMPT_010: [input({ retrieval: retrieval([]) }), input({ retrieval: retrieval([chunk(PASSAGE)]) })],
  PROMPT_011: [input({ retrieval: retrieval([chunk(PASSAGE)]), calls: [call([seg('user_message', 'giá?')])] }),
    input({ retrieval: retrieval([chunk(PASSAGE)]), calls: [call([seg('rag', PASSAGE)])] })],
  PROMPT_012: [withSegments(seg('persona', 'Bạn là…', { truncated: true, originalLength: 5000 })), withSegments(seg('history', 'dài…', { truncated: true }))],
  PROMPT_013: [input({ tokenBudget: 50, calls: [call()] }), input({ tokenBudget: 0, calls: [call()] })],
  PROMPT_014: [input({ tools: tool('failed') }), input({ tools: tool('ok') })],
  PROMPT_015: [input({ calls: [call([], { status: 'error', error: 'x' }), call([], { id: 'call_2', attemptNumber: 2 })] }), input({ calls: [call()] })],
  PROMPT_016: [withSegments(seg('persona', 'Thân thiện', { included: false, exclusionReason: 'bỏ' })), withSegments(seg('persona', 'Thân thiện'))],
  PROMPT_017: [input({ external: external('timeout') }), input({ external: external('empty') })],
  PROMPT_018: [input({ externalStaleMinutes: 10, external: external('ok', 'synced', 1) }), input({ external: external('ok', 'synced', 1) })],
  PROMPT_019: [withSegments(seg('persona', 'a', { sourceType: 'p', promptVersionId: 'v1' }), seg('persona', 'b', { sourceType: 'p', promptVersionId: 'v2' })),
    input({ promptVersionId: 'v1', calls: [call([seg('persona', 'a', { sourceType: 'p', promptVersionId: 'v1' })])] })],
  PROMPT_020: [withSegments(seg('system', 'Luôn báo giá sản phẩm cho khách ngay.'), seg('persona', 'Không báo giá sản phẩm cho khách ngay.')),
    withSegments(seg('system', 'Luôn chào khách trước khi tư vấn.'), seg('persona', 'Không hứa giảm giá khi chưa được phép.'))],
  PROMPT_021: [withSegments(seg('tool_definition', 'x'.repeat(9000))), withSegments(seg('tool_definition', 'tìm sản phẩm'))],
  PROMPT_022: [withSegments(seg('user_message', 'hi', { role: 'assistant' })), withSegments(seg('user_message', 'hi', { role: 'user' }), seg('history', 'x', { role: 'assistant' }))],
  PROMPT_023: [input({ retrieval: retrieval([], 'DB lỗi') }), input({ timeline: [{ id: 's', name: 'provider', label: 'Gọi model', startMs: 0, durationMs: 1, status: 'error' }] })],
  PROMPT_024: [withSegments(seg('unknown', 'abc')), withSegments(seg('rag', 'abc'))],
};

const fired = (value: DiagnosisInput, ruleId: string) => diagnose(value, true).filter((d) => d.ruleId === ruleId);

test('đủ 24 luật đều có trường hợp thử', () => {
  const ids = Array.from({ length: 24 }, (_, i) => `PROMPT_${String(i + 1).padStart(3, '0')}`);
  assert.deepEqual(Object.keys(RULES), ids);
  assert.deepEqual(Object.keys(CASES), ids);
});

for (const [ruleId, [positive, negative]] of Object.entries(CASES)) {
  test(`${ruleId} ${RULES[ruleId].title}`, () => {
    const [found] = fired(positive, ruleId);
    assert.ok(found, 'phải báo');
    for (const key of ['title', 'description', 'evidence', 'suggestion', 'severity', 'confidence'] as const) assert.ok(found[key], key);
    assert.ok(found.target?.tab);
    assert.deepEqual(fired(negative, ruleId), []);
  });
}

test('trace trống không sinh cảnh báo nào', () => {
  assert.deepEqual(diagnose(input(), true), []);
});

test('mức metadata: bằng chứng không chứa nội dung prompt', () => {
  const secret = 'NOIDUNGRIENG luôn phải xưng em với khách hàng';
  const value = input({ calls: [call([seg('system', secret), seg('system', secret), seg('persona', `${secret} {{NOIDUNGRIENG}}`)])] });
  const withQuotes = JSON.stringify(diagnose(value, true));
  const without = diagnose(value, false);
  assert.ok(withQuotes.includes('NOIDUNGRIENG'));
  assert.ok(without.length >= 2);
  assert.ok(!JSON.stringify(without).includes('NOIDUNGRIENG'));
});

test('xung đột giới hạn độ dài và cách xưng hô chỉ ghi là có thể, độ tin cậy thấp', () => {
  for (const [a, b] of [['Trả lời tối đa 2 câu.', 'Trả lời tối đa 5 câu.'], ['Hãy xưng em với khách.', 'Hãy xưng mình với khách.']]) {
    const [found] = fired(withSegments(seg('system', a), seg('persona', b)), 'PROMPT_020');
    assert.equal(found.confidence, 'low');
    assert.match(found.title, /Potential Conflict/);
  }
});

test('lỗi giống nhau ở lần gọi lại chỉ báo một lần', () => {
  const s = seg('persona', 'Chào {{ten}}');
  assert.equal(fired(input({ calls: [call([s]), call([s], { id: 'call_2' })] }), 'PROMPT_004').length, 1);
});
