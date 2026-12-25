import type { TraceStats } from "@shared/ai-inspector";
import { Card } from "@/shared/ui/card";
import { HBars } from "@/features/analytics/charts";
import { CATEGORY_LABELS, fmtBytes, fmtMs, fmtNumber, fmtPercent, fmtVnd } from "./format";

/** Số liệu trên toàn phạm vi lọc (máy chủ tính), không chỉ trang đang hiện. */
export function StatsPanel({ stats }: { stats: TraceStats }) {
  const tiles: [string, string][] = [
    ["Lượt", fmtNumber(stats.traces)], ["Lần gọi model", fmtNumber(stats.calls)], ["Token", fmtNumber(stats.totalTokens)],
    ["Chi phí ước tính", fmtVnd(stats.estimatedCost)], ["Thời gian trung bình", fmtMs(stats.averageLatencyMs)],
    ["p95", stats.p95LatencyMs == null ? "Chưa đủ 20 mẫu" : fmtMs(stats.p95LatencyMs)],
    ["Tỷ lệ lỗi", fmtPercent(stats.errorRate)], ["Tỷ lệ thử lại", fmtPercent(stats.retryRate)],
    ["Lượt có cảnh báo", fmtNumber(stats.tracesWithWarnings)], ["Dung lượng lưu", fmtBytes(stats.storageBytes)],
  ];
  return (
    <>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
        {tiles.map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-xl border bg-card px-3 py-2.5">
            <dt className="text-[11.5px] text-muted-foreground">{label}</dt>
            <dd className="break-words text-[17px] font-bold tracking-tight">{value}</dd>
          </div>
        ))}
      </dl>
      {stats.tokensByCategory.length > 0 && (
        <Card className="mt-3">
          <h2 className="mb-2 text-[13px] font-semibold">Token đầu vào theo nguồn prompt</h2>
          <div className="max-w-xl"><HBars label="Token theo nguồn" format={fmtNumber} rows={stats.tokensByCategory.map((r) => ({ label: CATEGORY_LABELS[r.category], value: r.tokens }))} /></div>
        </Card>
      )}
    </>
  );
}
