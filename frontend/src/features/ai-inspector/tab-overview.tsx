import type { TraceDetail } from "@shared/ai-inspector";
import { Badge } from "@/shared/ui/badge";
import { Icon } from "@/shared/ui/icons";
import { cn } from "@/shared/lib/utils";
import { fmtMs, fmtNumber, fmtTime, fmtVnd, OUTCOME_LABELS, sourceLabel, STATUS_LABELS, usageLabel } from "./format";
import { Code, Empty, Facts, Section } from "./parts";
import { layoutTimeline } from "./timeline";

function Waterfall({ trace }: { trace: TraceDetail }) {
  if (!trace.timeline.length) return <Empty>Không ghi được các bước thời gian cho lượt này.</Empty>;
  const { totalMs, rows } = layoutTimeline(trace.timeline, trace.durationMs);
  return (
    <>
      <ul className="flex flex-col gap-2" aria-label="Dòng thời gian">
        {rows.map(({ span, left, width, slowest }) => (
          <li key={span.id} className="grid grid-cols-[minmax(0,34%)_minmax(0,1fr)_4.5rem] items-center gap-2 text-[12.5px]">
            <span className="min-w-0 break-words leading-snug">
              {span.label}
              {slowest && <span className="ml-1 whitespace-nowrap font-semibold text-warning"><Icon name="clock" size={11} className="mr-0.5 inline" />chậm nhất</span>}
              {span.status === "error" && <span className="ml-1 whitespace-nowrap font-semibold text-destructive"><Icon name="alert" size={11} className="mr-0.5 inline" />lỗi</span>}
            </span>
            <span className="relative block h-5 rounded bg-muted">
              <span className={cn("absolute inset-y-0 rounded", span.status === "error" ? "bg-destructive" : slowest ? "bg-warning" : "bg-primary/70")}
                style={{ left: `${left}%`, width: `max(3px, ${width}%)` }} />
            </span>
            <span className="whitespace-nowrap text-right font-mono text-[11px]">{fmtMs(span.durationMs)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1.5 text-[12px] text-muted-foreground">Thang {fmtMs(totalMs)}. Các bước chạy song song chồng lên nhau nên không cộng dồn.</p>
    </>
  );
}

export function OverviewTab({ trace }: { trace: TraceDetail }) {
  const calls = trace.calls;
  return (
    <>
      {trace.errorSummary && <Code className="mb-4 border-destructive-border bg-destructive-soft text-destructive">{trace.errorSummary}</Code>}
      <Section title="Kết quả">
        <Facts rows={[
          ["Trạng thái", STATUS_LABELS[trace.status]], ["Kết cục", OUTCOME_LABELS[trace.outcome]], ["Nhà cung cấp", trace.provider], ["Model", trace.model],
          ["Bắt đầu", fmtTime(trace.startedAt)], ["Kết thúc", fmtTime(trace.completedAt)], ["Tổng thời gian", fmtMs(trace.durationMs)],
          ["Phiên bản prompt", trace.promptVersion ? `${trace.promptVersion.scope} v${trace.promptVersion.version}` : "Chưa gắn phiên bản"],
        ]} />
      </Section>
      <Section title="Token và chi phí">
        <Facts rows={[
          ["Token vào", fmtNumber(trace.inputTokens)], ["Token ra", fmtNumber(trace.outputTokens)], ["Token cache", fmtNumber(trace.cachedTokens)],
          ["Tổng token", fmtNumber(trace.totalTokens)], ["Nguồn số liệu", usageLabel(trace.usageSource)], ["Chi phí ước tính", fmtVnd(trace.estimatedCost)],
        ]} />
      </Section>
      <Section title="Đếm">
        <Facts rows={[
          ["Lần gọi model", trace.callCount], ["Thử lại", trace.retryCount], ["Công cụ", trace.toolCount], ["Cảnh báo", trace.warningCount], ["Lỗi chẩn đoán", trace.errorCount],
        ]} />
      </Section>
      <Section title="Dòng thời gian"><Waterfall trace={trace} /></Section>
      {calls.length > 0 && (
        <Section title="Các lần gọi model">
          <ol className="flex flex-col gap-1.5">
            {calls.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-[13px]">
                <b>{c.sequence}. {c.purpose}</b><span className="break-all text-muted-foreground">{c.provider} · {c.model}</span>
                {c.attemptNumber > 1 && <Badge variant="warn">Lần thử {c.attemptNumber}</Badge>}
                <Badge variant={c.status === "ok" ? "ok" : "error"}>{c.status === "ok" ? "Thành công" : "Lỗi"}</Badge>
                <span className="ml-auto text-muted-foreground">{fmtMs(c.durationMs)} · {fmtNumber(c.totalTokens)} token</span>
                {c.error && <span className="w-full break-words text-destructive">{c.error}</span>}
              </li>
            ))}
          </ol>
        </Section>
      )}
      <Section title="Ngữ cảnh ghi nhận">
        <Facts rows={[
          ["Việc AI làm", sourceLabel(trace.source)[0]], ["Bot", trace.botId], ["Nguồn", trace.source], ["Loại thực thi", trace.executionType], ["Kênh", trace.channel], ["Hội thoại", trace.conversationId],
          ["Mã tin đến", trace.incomingMessageId], ["Mã tin đi", trace.outgoingMessageId], ["Mã trace", trace.id], ["Mã liên kết", trace.correlationId],
          ["Mức thu thập", trace.captureLevel.toUpperCase()], ["Đã che thông tin", trace.redacted ? "Có" : "Không"], ["Bị cắt khi lưu", trace.truncated ? "Có" : "Không"],
          ["Hết hạn lưu", fmtTime(trace.expiresAt)],
        ]} />
      </Section>
      {trace.notes.length > 0 && <Section title="Ghi chú"><ul className="list-disc pl-5 text-[13px]">{trace.notes.map((n, i) => <li key={i}>{n}</li>)}</ul></Section>}
    </>
  );
}
