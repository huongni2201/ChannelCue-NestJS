// Waterfall: mỗi bước một hàng, vị trí theo % thời gian của cả lượt nên bước song song chồng nhau. Thuần.
import type { TimelineSpan } from "@shared/ai-inspector";

export function layoutTimeline(spans: TimelineSpan[], traceDurationMs: number | null) {
  const totalMs = Math.max(1, traceDurationMs ?? 0, ...spans.map((s) => s.startMs + s.durationMs));
  const longest = Math.max(0, ...spans.map((s) => s.durationMs));
  const slowestId = longest > 0 ? spans.find((s) => s.durationMs === longest)?.id : undefined;
  const rows = [...spans].sort((a, b) => a.startMs - b.startMs).map((span) => ({
    span, left: (span.startMs / totalMs) * 100, width: (span.durationMs / totalMs) * 100, slowest: span.id === slowestId,
  }));
  return { totalMs, rows };
}
