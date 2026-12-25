import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PlaygroundDraft, PlaygroundResult, PromptSegment, TestRun, TraceDetail } from '../shared/ai-inspector.ts';
import { delta, diffLines, diffSegments, differentConditions, fmtDelta, resultSnapshot, stableJson, textSnapshot, traceSnapshot } from '../frontend/src/features/ai-inspector/compare.ts';
import { canEditScope, compareRuns, formatPairs, parseList, parseObject, parsePairs, runDraft } from '../frontend/src/features/ai-inspector/playground-draft.ts';

const segment = (over: Partial<PromptSegment>): PromptSegment => ({
  id: 's', callId: 'c', sequence: 0, role: 'system', category: 'persona', sourceType: 'chat-hub.config.persona',
  sourceReference: null, promptVersionId: null, content: 'Em là Mai', tokenCount: 10, tokenCountSource: 'estimated',
  included: true, exclusionReason: null, truncated: false, originalLength: 9, finalLength: 9, metadata: {}, ...over,
});
const draft: PlaygroundDraft = {
  scope: 'chat-hub.persona', message: 'Giá?', persona: 'Mai', businessProfile: { name: 'Vườn' }, history: [{ role: 'user', content: 'chào' }], historyLimit: 6,
  passages: [{ source: 'a.txt', text: 'x', enabled: true }], memory: { ghiChu: 'giả' }, senderName: 'Khách Giả', channel: 'zalo', model: 'm', maxTokens: 800, temperature: null, toolResults: { a: 1 },
};
const kinds = (a: string, b: string) => diffLines(a, b).map((r) => `${r.type}:${r.a ?? ''}>${r.b ?? ''}`);

test('diff theo dòng: giống, thêm, bớt, đổi', () => {
  assert.deepEqual(kinds('a\nb\nc', 'a\nB\nc'), ['same:a>a', 'change:b>B', 'same:c>c']);
  assert.deepEqual(kinds('a\nc', 'a\nb\nc'), ['same:a>a', 'add:>b', 'same:c>c']);
  assert.deepEqual(kinds('a\nb\nc', 'a\nc'), ['same:a>a', 'del:b>', 'same:c>c']);
  assert.deepEqual(kinds('', 'x'), ['add:>x']);
  assert.deepEqual(kinds('x', ''), ['del:x>']);
  assert.deepEqual(kinds('', ''), []);
  assert.deepEqual(kinds('k\na\nb\nz', 'k\nb\na\nz').map((r) => r.split(':')[0]), ['same', 'del', 'same', 'add', 'same']);
});

test('diff hai văn bản rất dài không treo và không mất dòng', () => {
  const a = Array.from({ length: 3000 }, (_, i) => `a${i}`).join('\n');
  const b = Array.from({ length: 3000 }, (_, i) => `b${i}`).join('\n');
  const rows = diffLines(a, b);
  assert.equal(rows.length, 3000);
  assert.ok(rows.every((r) => r.type === 'change'));
});

test('diff theo đoạn ghép theo nguồn, không theo id', () => {
  const rows = diffSegments(
    [segment({ id: '1' }), segment({ id: '2', sequence: 1, category: 'rag', content: 'cũ' }), segment({ id: '3', sequence: 2, category: 'memory' })],
    [segment({ id: '9' }), segment({ id: '8', sequence: 1, category: 'rag', content: 'mới' }), segment({ id: '7', sequence: 2, category: 'history' })],
  );
  assert.deepEqual(rows.map((r) => [(r.a ?? r.b)!.category, r.type]), [['persona', 'same'], ['rag', 'change'], ['memory', 'del'], ['history', 'add']]);
});

test('JSON xếp khoá nhưng giữ thứ tự mảng', () => {
  assert.equal(stableJson({ b: 1, a: [2, 1] }), stableJson({ a: [2, 1], b: 1 }));
  assert.notEqual(stableJson({ a: [1, 2] }), stableJson({ a: [2, 1] }));
  assert.equal(stableJson(null), '');
});

test('chênh lệch thiếu số liệu là Unknown, không phải 0', () => {
  assert.equal(delta(null, 5), null);
  assert.equal(delta(5, null), null);
  assert.equal(fmtDelta(delta(null, 5), String), 'Unknown');
  assert.equal(fmtDelta(delta(5, 8), String), '+3');
  assert.equal(fmtDelta(delta(8, 5), String), '−3');
  assert.equal(fmtDelta(delta(5, 5), String), '0');
});

test('điều kiện khác nhau được liệt kê, khoá một bên thiếu hiện Unknown', () => {
  const result: PlaygroundResult = { mode: 'mock', request: {}, segments: [segment({})], response: 'MOCK', mock: true, inputTokens: null, outputTokens: null, usageSource: 'estimated', durationMs: null, estimatedCost: null, diagnostics: [], notes: [] };
  const a = resultSnapshot('A', result, draft);
  const b = resultSnapshot('B', result, { ...draft, model: 'm2' });
  assert.equal(a.inputTokens, 10, 'thiếu số của backend thì cộng token các đoạn được gửi');
  assert.deepEqual(differentConditions(a, b), [{ key: 'Model', a: 'm', b: 'm2' }]);
  assert.ok(differentConditions(a, textSnapshot('t', 'x')).some((r) => r.key === 'Model' && r.b === 'Unknown'));

  const trace = { id: 't', botId: 'chat-hub', model: null, provider: null, outcome: 'ai', captureLevel: 'metadata', callCount: 0, usageSource: 'unknown', postProcessed: null, inputTokens: null, outputTokens: null, estimatedCost: null, durationMs: null } as TraceDetail;
  const empty = traceSnapshot(trace, null);
  assert.deepEqual([empty.text, empty.inputTokens, empty.conditions.Model], ['', null, 'Unknown']);
});

test('tắt nguồn chỉ đổi bản gửi đi, không đổi bản đang sửa', () => {
  const sent = runDraft(draft, ['history', 'passages', 'businessProfile', 'memory', 'toolResults']);
  assert.deepEqual([sent.history, sent.passages, sent.businessProfile, sent.memory, sent.toolResults], [[], [], null, {}, {}]);
  assert.equal(draft.history.length, 1);
  assert.deepEqual(runDraft(draft, []), draft);
});

test('nhập khoá: giá trị, JSON và danh sách từ form', () => {
  assert.deepEqual(parsePairs('tên: Vườn\n giờ : 8:00-22:00 \n'), { 'tên': 'Vườn', 'giờ': '8:00-22:00' });
  assert.equal(parsePairs('thiếu dấu hai chấm'), null);
  assert.deepEqual(parsePairs(formatPairs({ a: 'b' })), { a: 'b' });
  assert.equal(formatPairs(null), '');
  assert.deepEqual(parseObject(''), {});
  assert.deepEqual(parseObject('{"tao_don":{"ok":false}}'), { tao_don: { ok: false } });
  assert.equal(parseObject('[1]'), null);
  assert.equal(parseObject('{'), null);
  assert.deepEqual(parseList('a, b\n\nc,'), ['a', 'b', 'c']);
});

test('scope chỉ xem và so sánh hai lần chạy test', () => {
  assert.equal(canEditScope({ maxLength: 3000 }), true);
  assert.equal(canEditScope({ maxLength: 0 }), false);
  const run = (results: [string, 'PASS' | 'FAIL'][]) => ({ results: results.map(([caseId, status]) => ({ caseId, caseName: caseId, status, durationMs: 1, checks: [] })) }) as unknown as TestRun;
  assert.deepEqual(compareRuns(run([['1', 'PASS'], ['2', 'PASS']]), run([['1', 'FAIL'], ['3', 'PASS']])).map((r) => [r.caseId, r.a, r.b, r.changed]),
    [['1', 'PASS', 'FAIL', true], ['2', 'PASS', null, true], ['3', null, 'PASS', true]]);
});
