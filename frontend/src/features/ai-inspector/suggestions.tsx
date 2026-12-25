// Gợi ý tối ưu của một trace: chỉ hiển thị, không tự sửa gì.
import { useCallback } from "react";
import type { ModelCallSummary } from "@shared/ai-inspector";
import { Button } from "@/shared/ui/button";
import { inspectorApi } from "./api";
import { CATEGORY_LABELS, fmtNumber } from "./format";
import { Empty, Remote, Section } from "./parts";

export function Suggestions({ traceId, calls, onSegment }: { traceId: string; calls: ModelCallSummary[]; onSegment: (segmentId: string, callId: string | null) => void }) {
  const load = useCallback(async (signal: AbortSignal) => {
    const [suggestions, lists] = await Promise.all([inspectorApi.suggestions(traceId, signal), Promise.all(calls.map((c) => inspectorApi.segments(c.id, signal)))]);
    return { items: suggestions.items, segments: new Map(lists.flatMap((l) => l.items).map((s) => [s.id, s])) };
  }, [traceId, calls]);
  return (
    <Section title="Gợi ý tối ưu" className="mt-5">
      <Remote load={load}>{({ items, segments }) => !items.length ? <Empty>Chưa có gợi ý nào cho lượt này.</Empty> : (
        <ul className="flex flex-col gap-2.5">
          {items.map((s) => (
            <li key={s.id} className="rounded-lg border px-3 py-2.5 text-[13px]">
              <b>{s.title}</b>
              <p className="mt-1 break-words"><b>Bằng chứng:</b> {s.evidence}</p>
              <p className="mt-1 break-words"><b>Token hiện tại:</b> {fmtNumber(s.currentTokens)} · <b>Có thể tiết kiệm:</b> {fmtNumber(s.savingTokens)}</p>
              <p className="mt-1 break-words"><b>Ảnh hưởng:</b> {s.impact}</p>
              <p className="mt-1 break-words"><b>Cách kiểm thử:</b> {s.testRecommendation}</p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <b>Thành phần:</b>
                {!s.relatedSegmentIds.length && <span>Unknown</span>}
                {s.relatedSegmentIds.map((id) => {
                  const segment = segments.get(id);
                  return segment
                    ? <Button key={id} size="sm" onClick={() => onSegment(id, segment.callId)}>{CATEGORY_LABELS[segment.category]} · {segment.sourceReference ?? segment.sourceType}</Button>
                    : <span key={id} className="break-all">{id}</span>;
                })}
              </div>
            </li>
          ))}
        </ul>
      )}</Remote>
    </Section>
  );
}
