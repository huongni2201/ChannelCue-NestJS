import { useCallback, useMemo, useState } from "react";
import type { TraceFilter, TraceStatus, TraceSummary } from "@shared/ai-inspector";
import { ConfirmButton } from "@/shared/ui/action-button";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Checkbox, Field, Input, Select } from "@/shared/ui/input";
import { Table, Td, Th } from "@/shared/ui/table";
import { navigateTo } from "@/dashboard/navigation";
import { selectChatConversation } from "@/features/chat-hub/context";
import { inspectorApi } from "./api";
import { InspectorDrawer } from "./drawer";
import { fmtMs, fmtNumber, fmtTime, fmtVnd, OUTCOME_LABELS, sourceLabel, STATUS_LABELS, usageLabel } from "./format";
import { seedPlayground } from "./store";
import { Empty, Remote } from "./parts";
import { dayRange } from "./query";
import { StatsPanel } from "./stats";

const PAGE_SIZE = 20;
const NO_FILTER = { botId: "", model: "", provider: "", status: "", from: "", to: "", search: "", hasWarnings: false, hasRetry: false };
type Form = typeof NO_FILTER;

const toFilter = ({ from, to, status, ...form }: Form): TraceFilter => ({ ...form, ...dayRange(from, to), status: (status || undefined) as TraceStatus | undefined });

function Filters({ onApply }: { onApply: (form: Form) => void }) {
  const [form, setForm] = useState(NO_FILTER);
  const facets = useCallback((signal: AbortSignal) => inspectorApi.facets(signal), []);
  // Ô chọn áp dụng ngay; ô tìm kiếm áp dụng khi nhấn Enter hoặc "Tìm".
  const apply = (patch: Partial<Form>) => { const next = { ...form, ...patch }; setForm(next); onApply(next); };
  return (
    <Card>
      <form onSubmit={(e) => { e.preventDefault(); onApply(form); }}>
        <Remote load={facets}>{(options) => (
          <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-3 xl:grid-cols-6">
            {([["botId", "Bot", options.bots], ["model", "Model", options.models], ["provider", "Nhà cung cấp", options.providers]] as const).map(([key, label, list]) => (
              <Field key={key} label={label} className="mt-0 mb-2"><Select value={form[key]} onChange={(e) => apply({ [key]: e.target.value })}><option value="">Tất cả</option>{list.map((v) => <option key={v}>{v}</option>)}</Select></Field>
            ))}
            <Field label="Trạng thái" className="mt-0 mb-2"><Select value={form.status} onChange={(e) => apply({ status: e.target.value })}><option value="">Tất cả</option>{Object.entries(STATUS_LABELS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</Select></Field>
            <Field label="Từ ngày" className="mt-0 mb-2"><Input type="date" value={form.from} onChange={(e) => apply({ from: e.target.value })} /></Field>
            <Field label="Đến ngày" className="mt-0 mb-2"><Input type="date" value={form.to} onChange={(e) => apply({ to: e.target.value })} /></Field>
          </div>
        )}</Remote>
        <div className="flex flex-wrap items-center gap-3">
          <Input type="search" aria-label="Tìm trace" placeholder="Tìm trace" maxLength={200} className="w-auto min-w-[200px] flex-1" value={form.search} onChange={(e) => setForm({ ...form, search: e.target.value })} />
          <Checkbox checked={form.hasWarnings} onChange={(e) => apply({ hasWarnings: e.target.checked })}>Có cảnh báo</Checkbox>
          <Checkbox checked={form.hasRetry} onChange={(e) => apply({ hasRetry: e.target.checked })}>Có thử lại</Checkbox>
          <Button type="submit" variant="default">Tìm</Button>
          <Button onClick={() => apply(NO_FILTER)}>Xoá bộ lọc</Button>
        </div>
      </form>
    </Card>
  );
}

const openConversation = (key: string) => { selectChatConversation(key); navigateTo("chat-hub"); };
const tryInPlayground = (traceId: string) => { seedPlayground({ traceId }); navigateTo("ai-inspector:playground"); };

function Rows({ items, onOpen, reload }: { items: TraceSummary[]; onOpen: (traceId: string) => void; reload: () => Promise<void> }) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <Table className="min-w-[860px]">
        <thead><tr>{["", "Thời gian", "Việc AI làm", "Kết cục", "Model", "Token", "Chi phí", "Thời lượng", "Gọi", "Cảnh báo"].map((h, i) => <Th key={i}>{h || <span className="sr-only">Thao tác</span>}</Th>)}</tr></thead>
        <tbody>
          {items.map((t) => (
            <tr key={t.id}>
              <Td className="whitespace-nowrap">
                <Button size="sm" onClick={() => onOpen(t.id)} aria-label={`Kiểm tra lượt ${fmtTime(t.startedAt)}`}>Xem</Button>
                <Button size="sm" variant="ghost" aria-label={`Thử lượt ${fmtTime(t.startedAt)} trong Playground`} onClick={() => tryInPlayground(t.id)}>Thử</Button>
                {t.botId === "chat-hub" && t.conversationId && <Button size="sm" variant="ghost" onClick={() => openConversation(t.conversationId ?? "")}>Hội thoại</Button>}
                <ConfirmButton size="sm" variant="ghost" label="Xoá" armedLabel="Bấm lần nữa: xoá trace" aria-label={`Xoá trace ${fmtTime(t.startedAt)}`} onConfirm={async () => { await inspectorApi.deleteTrace(t.id); await reload(); }} />
              </Td>
              <Td className="whitespace-nowrap">{fmtTime(t.startedAt)}</Td>
              <Td title={t.source}>{sourceLabel(t.source)[0]}<div className="text-[12px] text-muted-foreground">{sourceLabel(t.source)[1]}</div></Td>
              <Td><Badge variant={t.status === "failed" || t.outcome === "error" ? "error" : t.status === "completed" ? "ok" : "warn"}>{OUTCOME_LABELS[t.outcome]}</Badge>
                {t.status !== "completed" && <div className="text-[12px] text-muted-foreground">{STATUS_LABELS[t.status]}</div>}</Td>
              <Td className="max-w-[180px] break-all">{t.model ?? "Unknown"}<div className="text-[12px] text-muted-foreground">{t.provider}</div></Td>
              <Td className="whitespace-nowrap">{fmtNumber(t.totalTokens)}<div className="text-[12px] text-muted-foreground">{usageLabel(t.usageSource)}</div></Td>
              <Td className="whitespace-nowrap">{fmtVnd(t.estimatedCost)}</Td>
              <Td className="whitespace-nowrap">{fmtMs(t.durationMs)}</Td>
              <Td className="whitespace-nowrap">{t.callCount}{t.retryCount > 0 && <div className="text-[12px] text-warning">{t.retryCount} thử lại</div>}</Td>
              <Td className="whitespace-nowrap">{t.warningCount + t.errorCount === 0 ? "0" : <Badge variant={t.errorCount ? "error" : "warn"}>{t.errorCount} lỗi · {t.warningCount} cảnh báo</Badge>}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

export function InspectorHistoryPage() {
  const [filter, setFilter] = useState<TraceFilter>({});
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const paged = useMemo(() => ({ ...filter, page, pageSize: PAGE_SIZE }), [filter, page]);
  const loadStats = useCallback((signal: AbortSignal) => inspectorApi.stats(filter, signal), [filter]);
  const loadPage = useCallback((signal: AbortSignal) => inspectorApi.traces(paged, signal), [paged]);

  return (
    <div className="flex flex-col gap-3">
      <Filters onApply={(form) => { setFilter(toFilter(form)); setPage(1); }} />
      <Remote load={loadStats}>{(stats) => <div><StatsPanel stats={stats} /></div>}</Remote>
      <Remote load={loadPage}>{({ items, total, pageSize }, reload) => {
        const pages = Math.max(1, Math.ceil(total / (pageSize || PAGE_SIZE)));
        return (
          <div>
            {items.length ? <Rows items={items} onOpen={setOpen} reload={reload} />
              : <Empty>Chưa có trace nào khớp. Trace xuất hiện sau khi bot trả lời một tin mới; tin cũ không được ghi lại.</Empty>}
            <nav aria-label="Phân trang" className="mt-2 flex flex-wrap items-center gap-2">
              <Button size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Trang trước</Button>
              <span className="text-[13px] text-muted-foreground">Trang {page}/{pages} · {fmtNumber(total)} trace</span>
              <Button size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Trang sau</Button>
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => void reload()}>Tải lại danh sách</Button>
            </nav>
          </div>
        );
      }}</Remote>
      <InspectorDrawer target={open === null ? null : { traceId: open }} onClose={() => setOpen(null)} />
    </div>
  );
}
