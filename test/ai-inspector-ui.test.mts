import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PromptSegment, TimelineSpan } from '../shared/ai-inspector.ts';
import { UNKNOWN, fmtBytes, fmtMs, fmtNumber, fmtPercent, fmtVnd, sourceLabel, usageLabel } from '../frontend/src/features/ai-inspector/format.ts';
import { filterSegments, includedText, sumKnown, tokensByCategory, tokenShare } from '../frontend/src/features/ai-inspector/prompt.ts';
import { layoutTimeline } from '../frontend/src/features/ai-inspector/timeline.ts';
import { jsonMatches, providerBlocks, requestText } from '../frontend/src/features/ai-inspector/request.ts';
import { dayRange, defaultCall, profileRecord, traceQuery } from '../frontend/src/features/ai-inspector/query.ts';

const segment = (over: Partial<PromptSegment>): PromptSegment => ({
  id: 's', callId: 'c', sequence: 0, role: 'system', category: 'persona', sourceType: 'chat-hub.config.persona',
  sourceReference: null, promptVersionId: null, content: 'Em là Mai', tokenCount: 10, tokenCountSource: 'estimated',
  included: true, exclusionReason: null, truncated: false, originalLength: 9, finalLength: 9, metadata: {}, ...over,
});

test('cột việc AI hiện tên dễ hiểu, mã lạ giữ nguyên', () => {
  assert.deepEqual(sourceLabel('social.media'), ['Tạo ảnh', 'Mạng xã hội']);
  assert.deepEqual(sourceLabel('social.reply-suggest'), ['Gợi ý trả lời khách', 'Mạng xã hội']);
  assert.deepEqual(sourceLabel('x.y'), ['x.y', '']);
});

test('thiếu số liệu hiện Unknown, không hiện 0', () => {
  for (const format of [fmtNumber, fmtMs, fmtVnd, fmtBytes, fmtPercent]) assert.equal(format(null), UNKNOWN);
  assert.equal(fmtNumber(0), '0');
  assert.equal(fmtMs(250), '250 ms');
  assert.equal(fmtMs(2500), '2,5 s');
  assert.equal(fmtBytes(2048), '2 KB');
  assert.equal(fmtPercent(0.125), '12,5%');
  assert.deepEqual(['provider', 'estimated', 'unknown'].map((s) => usageLabel(s as 'provider')), ['Actual', 'Estimated', 'Unknown']);
});

test('cộng token bỏ phần thiếu và báo số mục thiếu', () => {
  assert.deepEqual(sumKnown([1, null, 2]), { total: 3, missing: 1 });
  assert.deepEqual(sumKnown([null, null]), { total: null, missing: 2 });
  assert.deepEqual(sumKnown([]), { total: null, missing: 0 });
});

test('lọc đoạn prompt theo chữ, nguồn, role; tỷ lệ chỉ tính đoạn được gửi', () => {
  const list = [
    segment({ id: 'b', sequence: 2, role: 'user', category: 'user_message', sourceType: 'chat.message', content: 'Giá cây?' , tokenCount: 30 }),
    segment({ id: 'a', sequence: 1 }),
    segment({ id: 'x', sequence: 3, category: 'rag', sourceType: 'chat-hub.rag', content: 'bảng giá', included: false, tokenCount: 99 }),
  ];
  const all = { query: '', source: '', role: '' };
  assert.deepEqual(filterSegments(list, all).map((s) => s.id), ['a', 'b', 'x']);
  assert.deepEqual(filterSegments(list, { ...all, query: 'GIÁ' }).map((s) => s.id), ['b', 'x']);
  assert.deepEqual(filterSegments(list, { ...all, source: 'chat-hub.rag' }).map((s) => s.id), ['x']);
  assert.deepEqual(filterSegments(list, { ...all, role: 'user' }).map((s) => s.id), ['b']);
  assert.equal(tokenShare(list[0], 40), 0.75);
  assert.equal(tokenShare(list[2], 40), null);
  assert.equal(tokenShare(segment({ tokenCount: null }), 40), null);
  assert.equal(includedText(list), 'Em là Mai\n\nGiá cây?');
  assert.deepEqual(tokensByCategory(list).map((r) => [r.category, r.tokens, r.share]), [['user_message', 30, 0.75], ['persona', 10, 0.25]]);
  assert.deepEqual(tokensByCategory([segment({ tokenCount: null })]), [{ category: 'persona', tokens: null, share: null, missing: 1 }]);
});

test('timeline giữ các bước song song chồng nhau và chỉ ra bước chậm nhất', () => {
  const span = (id: string, startMs: number, durationMs: number): TimelineSpan => ({ id, name: id, label: id, startMs, durationMs, status: 'ok' });
  const { totalMs, rows } = layoutTimeline([span('model', 500, 500), span('rag', 0, 400), span('sheet', 100, 100)], 1000);
  assert.equal(totalMs, 1000);
  assert.deepEqual(rows.map((r) => [r.span.id, r.left, r.width, r.slowest]), [['rag', 0, 40, false], ['sheet', 10, 10, false], ['model', 50, 50, true]]);
  assert.equal(layoutTimeline([span('a', 0, 0)], null).rows[0].left, 0);
});

test('messages giữ nguyên cấu trúc và thứ tự của nhà cung cấp', () => {
  const openai = providerBlocks({ model: 'm', messages: [
    { role: 'system', content: 'S' },
    { role: 'user', content: [{ type: 'text', text: 'preview' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] },
  ] });
  assert.deepEqual(openai.map((b) => [b.field, b.role]), [['model', null], ['messages[0]', 'system'], ['messages[1]', 'user']]);
  assert.deepEqual(openai[2].parts.map((p) => p.kind), ['text', 'media']);
  assert.ok(!openai[2].parts[1].text.includes('AAAA'), 'không hiện dữ liệu ảnh');

  const channel = providerBlocks({ cau: 'hỏi', doan: ['đoạn 1'], vai_tro: 'Mai', lich_su: [{ role: 'user', content: 'chào' }], anh: ['https://example.test/a.jpg'] });
  assert.deepEqual(channel.map((b) => b.field), ['cau', 'doan', 'vai_tro', 'lich_su[0]', 'anh']);
  assert.equal(channel.at(-1)!.parts[0].kind, 'media');

  const gemini = providerBlocks({ contents: [{ role: 'user', parts: [{ text: 'hi' }, { inlineData: { mimeType: 'image/jpeg', data: 'AAAA' } }] }] });
  assert.deepEqual([gemini[0].field, gemini[0].parts.map((p) => p.kind).join()], ['contents[0]', 'text,media']);

  assert.deepEqual(providerBlocks('một chuỗi'), [{ field: 'prompt', role: null, parts: [{ kind: 'text', text: 'một chuỗi' }] }]);
  assert.deepEqual(providerBlocks(null), []);
  assert.equal(requestText('abc'), 'abc');
  assert.equal(requestText({ prompt: 'xyz' }), 'xyz');
  assert.equal(requestText({ messages: [] }), null);
});

test('tìm trong cây JSON trả cả đường dẫn cha', () => {
  const found = jsonMatches({ a: { b: ['không', 'Giá 100'] }, price: 1, z: null }, 'giá');
  assert.deepEqual([...found].sort(), ['$', '$.a', '$.a.b', '$.a.b.1']);
  assert.ok(jsonMatches({ price: 1 }, 'PRICE').has('$.price'));
  assert.equal(jsonMatches({ a: 1 }, '').size, 0);
});

test('bộ lọc thành query, khoảng ngày, hồ sơ cho xem trước và lần gọi mặc định', () => {
  assert.equal(traceQuery({ botId: 'chat-hub', model: '', hasWarnings: true, hasRetry: false, search: ' a b ', page: 2, pageSize: 20 }),
    'botId=chat-hub&hasWarnings=1&search=a+b&page=2&pageSize=20');
  const range = dayRange('2026-12-01', '2026-12-02');
  assert.equal(range.from, new Date(2026, 11, 1).getTime());
  assert.equal(range.to, new Date(2026, 11, 3).getTime() - 1);
  assert.deepEqual(dayRange('', ''), { from: undefined, to: undefined });
  assert.deepEqual(profileRecord({ name: 'Vườn', industry: 'Cây', searchKeywords: ['a', 'b'], competitors: [], tone: '' }), { name: 'Vườn', industry: 'Cây', searchKeywords: 'a|b' });
  assert.equal(profileRecord(null), null);
  const call = (id: string, status: 'ok' | 'error') => ({ id, status });
  assert.equal(defaultCall([call('1', 'ok'), call('2', 'error')])?.id, '1');
  assert.equal(defaultCall([call('1', 'error'), call('2', 'error')])?.id, '2');
  assert.equal(defaultCall([]), undefined);
});
