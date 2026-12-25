// Gợi ý tối ưu từ số liệu đã lưu. Chỉ đọc: không tự sửa prompt hay cấu hình.
import type { PromptSegment, Suggestion, TraceDetail } from '../../../shared/ai-inspector.js';
import * as store from './queries.js';

const sum = (segments: PromptSegment[]) => segments.every((s) => s.tokenCount === null) ? null : segments.reduce((n, s) => n + (s.tokenCount ?? 0), 0);

const ADVICE: Record<string, { title: string; impact: string; test: string; duplicate?: boolean }> = {
  PROMPT_001: { title: 'Bỏ chỉ dẫn hệ thống lặp', impact: 'Ít token hơn, ít mâu thuẫn hơn', test: 'So sánh trước/sau trong Playground, chạy lại bộ test', duplicate: true },
  PROMPT_002: { title: 'Bỏ chỉ dẫn riêng lặp', impact: 'Ít token hơn', test: 'Chạy bộ test cho prompt đã sửa', duplicate: true },
  PROMPT_004: { title: 'Thay biến mẫu còn sót', impact: 'Model không đọc phải chữ mẫu', test: 'Assertion no_unresolved_variables' },
  PROMPT_008: { title: 'Bỏ lịch sử lặp', impact: 'Ít token hơn', test: 'Assertion no_duplicate_message', duplicate: true },
  PROMPT_009: { title: 'Gộp đoạn kiến thức trùng', impact: 'Chừa chỗ cho đoạn khác', test: 'Xem trước Prompt với câu hỏi tương tự', duplicate: true },
  PROMPT_013: { title: 'Giảm ngữ cảnh cho vừa ngân sách token', impact: 'Giảm chi phí, tránh bị cắt', test: 'Assertion max_tokens' },
  PROMPT_021: { title: 'Rút gọn mô tả công cụ', impact: 'Ít token mỗi bước', test: 'Chạy lại các việc dùng công cụ ở chế độ duyệt' },
};

export async function suggestions(trace: TraceDetail): Promise<Suggestion[]> {
  const byId = new Map<string, PromptSegment>();
  const calls = await Promise.all(trace.calls.map((c) => store.callSegments(c.id)));
  for (const segment of calls.flat()) byId.set(segment.id, segment);
  const out: Suggestion[] = trace.diagnostics.flatMap((d) => {
    const advice = ADVICE[d.ruleId];
    if (!advice) return [];
    const related = d.relatedSegmentIds.map((i) => byId.get(i)).filter((s): s is PromptSegment => Boolean(s));
    return [{
      id: `sug_${d.id}`, title: advice.title, evidence: d.evidence, relatedSegmentIds: d.relatedSegmentIds,
      currentTokens: related.length ? sum(related) : null, savingTokens: advice.duplicate && related.length > 1 ? sum(related.slice(1)) : null,
      impact: advice.impact, testRecommendation: advice.test,
    }];
  });
  for (const [index, segments] of calls.entries()) {
    const sent = segments.filter((s) => s.included);
    const total = sum(sent), history = sent.filter((s) => s.category === 'history'), used = sum(history);
    if (total && used && history.length > 2 && used / total > 0.5) out.push({
      id: `sug_history_${index}`, title: 'Lịch sử chiếm hơn nửa prompt', evidence: `${history.length} tin lịch sử, khoảng ${used}/${total} token`,
      relatedSegmentIds: history.map((s) => s.id), currentTokens: used, savingTokens: null,
      impact: 'Giảm số tin hoặc số ký tự mỗi tin sẽ giảm chi phí; có thể mất ngữ cảnh', testRecommendation: 'So sánh trong Playground với ít tin lịch sử hơn',
    });
  }
  return out;
}
