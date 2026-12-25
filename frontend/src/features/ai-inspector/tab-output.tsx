// Tab Response (các lớp tách riêng, chỉ hiện lớp có thật) và Token.
import { useCallback } from "react";
import type { ModelCallSummary, TraceDetail } from "@shared/ai-inspector";
import { Table, Td, Th } from "@/shared/ui/table";
import { HBars } from "@/features/analytics/charts";
import { inspectorApi } from "./api";
import { CATEGORY_LABELS, fmtNumber, fmtPercent, fmtVnd, usageLabel } from "./format";
import { JsonView } from "./json-view";
import { Code, Empty, Facts, Remote, Section } from "./parts";
import { tokensByCategory } from "./prompt";

export function ResponseTab({ call }: { call: ModelCallSummary }) {
  const load = useCallback((signal: AbortSignal) => inspectorApi.response(call.id, signal), [call.id]);
  return (
    <Remote load={load}>{({ response, postProcessed, finalMessage }) => (
      <>
        {call.error && <Code className="mb-3 border-destructive-border bg-destructive-soft text-destructive">{call.error}</Code>}
        {!response && postProcessed === null && finalMessage === null && <Empty>Không có nội dung phản hồi được lưu cho lần gọi này.</Empty>}
        {response && (
          <Section title="1. Phản hồi thô của nhà cung cấp">
            <Facts rows={[["Model trả lời", response.model], ["Lý do dừng", response.finishReason]]} />
            {response.raw != null && <div className="mt-2"><JsonView value={response.raw} label="Phản hồi thô" /></div>}
          </Section>
        )}
        {response && response.parsed !== null && <Section title="2. Chữ đã đọc ra"><Code>{response.parsed}</Code></Section>}
        {postProcessed !== null && <Section title="3. Sau xử lý của ứng dụng"><Code>{postProcessed}</Code></Section>}
        {finalMessage !== null && <Section title="4. Tin thật sự ghi vào hội thoại"><Code>{finalMessage}</Code></Section>}
      </>
    )}</Remote>
  );
}

const TOKEN_HEADS = ["Lần gọi", "Vào", "Ra", "Cache", "Tổng", "Nguồn", "Chi phí"];

export function TokensTab({ trace, call }: { trace: TraceDetail; call: ModelCallSummary }) {
  const load = useCallback((signal: AbortSignal) => inspectorApi.segments(call.id, signal), [call.id]);
  const row = (name: string, x: Pick<ModelCallSummary, "inputTokens" | "outputTokens" | "cachedTokens" | "totalTokens" | "usageSource" | "estimatedCost">) =>
    [name, fmtNumber(x.inputTokens), fmtNumber(x.outputTokens), fmtNumber(x.cachedTokens), fmtNumber(x.totalTokens), usageLabel(x.usageSource), fmtVnd(x.estimatedCost)];
  const rows = [...trace.calls.map((c) => row(`${c.sequence}. ${c.purpose}`, c)), row("Cả lượt", trace)];
  return (
    <>
      <Section title="Theo lần gọi">
        <div className="overflow-x-auto">
          <Table>
            <thead><tr>{TOKEN_HEADS.map((h) => <Th key={h}>{h}</Th>)}</tr></thead>
            <tbody>{rows.map((cells, i) => <tr key={i} className={i === rows.length - 1 ? "font-semibold" : undefined}>{cells.map((v, j) => <Td key={j} className="whitespace-nowrap">{v}</Td>)}</tr>)}</tbody>
          </Table>
        </div>
      </Section>
      <Section title={`Token đầu vào theo nguồn — lần gọi ${call.sequence}`}>
        <Remote load={load}>{({ items }) => {
          const groups = tokensByCategory(items);
          if (!groups.length) return <Empty>Không có đoạn prompt để phân tích.</Empty>;
          return (
            <>
              <div className="max-w-xl"><HBars label="Token theo nguồn" format={fmtNumber} rows={groups.flatMap((g) => g.tokens == null ? [] : [{ label: CATEGORY_LABELS[g.category], value: g.tokens }])} /></div>
              <Table className="mt-2">
                <thead><tr><Th>Nguồn</Th><Th>Token</Th><Th>Tỷ lệ</Th></tr></thead>
                <tbody>{groups.map((g) => <tr key={g.category}><Td>{CATEGORY_LABELS[g.category]}</Td><Td>{fmtNumber(g.tokens)}{g.tokens != null && g.missing > 0 && ` (${g.missing} đoạn chưa có số)`}</Td><Td>{fmtPercent(g.share)}</Td></tr>)}</tbody>
              </Table>
              <p className="mt-1.5 text-[12px] text-muted-foreground">Số theo đoạn: {[...new Set(items.map((s) => usageLabel(s.tokenCountSource)))].join(", ")}. Tổng theo đoạn có thể khác số nhà cung cấp báo.</p>
            </>
          );
        }}</Remote>
      </Section>
    </>
  );
}
