// Lọc, gộp và tính token cho các đoạn prompt. Thuần.
import type { PromptSegment, SegmentCategory } from "@shared/ai-inspector";

export interface SegmentFilter { query: string; source: string; role: string }

export const bySequence = (a: PromptSegment, b: PromptSegment) => a.sequence - b.sequence;

export function filterSegments(segments: PromptSegment[], { query, source, role }: SegmentFilter) {
  const needle = query.trim().toLocaleLowerCase("vi");
  return segments.filter((s) =>
    (!source || s.sourceType === source) && (!role || s.role === role)
    && (!needle || [s.content, s.sourceType, s.sourceReference].some((text) => text?.toLocaleLowerCase("vi").includes(needle))),
  ).sort(bySequence);
}

/** Tổng các số đã biết; `missing` = số mục không có số liệu. Không có số nào thì total = null. */
export function sumKnown(values: (number | null)[]) {
  const known = values.filter((v): v is number => v != null);
  return { total: known.length ? known.reduce((a, b) => a + b, 0) : null, missing: values.length - known.length };
}

export const includedTokens = (segments: PromptSegment[]) => sumKnown(segments.filter((s) => s.included).map((s) => s.tokenCount));

export const tokenShare = (segment: PromptSegment, total: number | null) =>
  segment.included && segment.tokenCount != null && total ? segment.tokenCount / total : null;

export interface CategoryTokens { category: SegmentCategory; tokens: number | null; share: number | null; missing: number }

export function tokensByCategory(segments: PromptSegment[]): CategoryTokens[] {
  const total = includedTokens(segments).total;
  const groups = new Map<SegmentCategory, (number | null)[]>();
  for (const s of segments) if (s.included) groups.set(s.category, [...(groups.get(s.category) ?? []), s.tokenCount]);
  return [...groups].map(([category, values]) => {
    const { total: tokens, missing } = sumKnown(values);
    return { category, tokens, share: tokens != null && total ? tokens / total : null, missing };
  }).sort((a, b) => (b.tokens ?? -1) - (a.tokens ?? -1));
}

/** Nội dung (đã làm sạch) của các đoạn thật sự được gửi, theo thứ tự, để sao chép. */
export const includedText = (segments: PromptSegment[]) =>
  [...segments].sort(bySequence).filter((s) => s.included && s.content).map((s) => s.content).join("\n\n");
