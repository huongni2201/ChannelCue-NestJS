import { useEffect, useMemo, useRef, useState } from "react";
import type { PromptSegment } from "@shared/ai-inspector";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Input, Select } from "@/shared/ui/input";
import { cn } from "@/shared/lib/utils";
import { CATEGORY_LABELS, fmtNumber, fmtPercent, usageLabel } from "./format";
import { Code, CopyButton, Empty } from "./parts";
import { bySequence, filterSegments, includedText, includedTokens, tokenShare } from "./prompt";

const unique = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => !!v))];

/** Các đoạn prompt theo thứ tự ghép. `focusId`: đoạn cần mở và cuộn tới (từ Chẩn đoán). */
export function SegmentList({ segments, focusId, preview = false }: { segments: PromptSegment[]; focusId?: string | null; preview?: boolean }) {
  const sent = preview ? "Trong prompt" : "Đã gửi";
  const [filter, setFilter] = useState({ query: "", source: "", role: "" });
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(focusId ? [focusId] : []));
  const focused = useRef<HTMLLIElement>(null);
  useEffect(() => { focused.current?.scrollIntoView({ block: "nearest" }); focused.current?.querySelector("button")?.focus(); }, [focusId]);
  const total = useMemo(() => includedTokens(segments), [segments]);
  const shown = filterSegments(segments, filter);
  const order = useMemo(() => new Map([...segments].sort(bySequence).map((s, i) => [s.id, i + 1])), [segments]);
  const toggle = (id: string) => setOpen((prev) => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next; });

  if (!segments.length) return <Empty>Không có đoạn prompt nào được ghi cho lần gọi này.</Empty>;
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap gap-2">
        <Input type="search" className="w-auto min-w-[160px] flex-1" aria-label="Tìm trong prompt" placeholder="Tìm nội dung, nguồn" value={filter.query} onChange={(e) => setFilter({ ...filter, query: e.target.value })} />
        <Select className="w-auto max-w-full" aria-label="Lọc theo nguồn" value={filter.source} onChange={(e) => setFilter({ ...filter, source: e.target.value })}>
          <option value="">Mọi nguồn</option>{unique(segments.map((s) => s.sourceType)).map((s) => <option key={s}>{s}</option>)}
        </Select>
        <Select className="w-auto" aria-label="Lọc theo role" value={filter.role} onChange={(e) => setFilter({ ...filter, role: e.target.value })}>
          <option value="">Mọi role</option>{unique(segments.map((s) => s.role)).map((r) => <option key={r}>{r}</option>)}
        </Select>
      </div>
      <div className="my-2 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => setOpen(new Set(segments.map((s) => s.id)))}>Mở tất cả</Button>
        <Button size="sm" onClick={() => setOpen(new Set())}>Thu gọn</Button>
        <CopyButton text={() => includedText(segments)} label={`Sao chép phần ${sent.toLowerCase()}`} />
        <span className="ml-auto text-[12px] text-muted-foreground">{shown.length}/{segments.length} đoạn · {fmtNumber(total.total)} token {sent.toLowerCase()}{total.missing ? ` (${total.missing} đoạn chưa có số)` : ""}</span>
      </div>
      {!shown.length && <Empty>Không có đoạn nào khớp bộ lọc.</Empty>}
      <ol className="flex flex-col gap-2">
        {shown.map((s) => {
          const isOpen = open.has(s.id);
          const share = tokenShare(s, total.total);
          return (
            <li key={s.id} ref={s.id === focusId ? focused : undefined} data-segment={s.id}
              className={cn("overflow-hidden rounded-lg border", !s.included && "border-dashed bg-muted-soft", s.id === focusId && "border-primary ring-2 ring-primary/25")}>
              <button type="button" aria-expanded={isOpen} onClick={() => toggle(s.id)} className="flex w-full cursor-pointer flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-left hover:bg-muted-soft">
                <span aria-hidden="true" className="text-muted-foreground">{isOpen ? "▾" : "▸"}</span>
                <span className="text-[11px] tabular-nums text-muted-foreground">{order.get(s.id)}</span>
                <b className="text-[13px]">{CATEGORY_LABELS[s.category]}</b>
                {s.role && <Badge variant="info">{s.role}</Badge>}
                <Badge variant={s.included ? "ok" : "default"}>{s.included ? sent : "Bị loại"}</Badge>
                {s.truncated && <Badge variant="warn">Bị cắt</Badge>}
                <span className="ml-auto text-[12px] text-muted-foreground">{fmtNumber(s.tokenCount)} token · {usageLabel(s.tokenCountSource)}{share != null && ` · ${fmtPercent(share)}`}</span>
                <span className="w-full break-all pl-5 font-mono text-[11px] text-muted-foreground">{s.sourceType}{s.sourceReference && ` · ${s.sourceReference}`}</span>
              </button>
              {share != null && <div aria-hidden="true" className="h-0.5 bg-muted"><div className="h-full bg-primary/60" style={{ width: `${share * 100}%` }} /></div>}
              {isOpen && (
                <div className="border-t px-3 py-2">
                  {!s.included && <p className="mb-1.5 text-[12.5px] text-warning">{preview ? "Không đưa vào prompt" : "Không gửi cho model"}: {s.exclusionReason ?? "không ghi lý do"}</p>}
                  {s.truncated && <p className="mb-1.5 text-[12.5px] text-warning">Bị cắt từ {fmtNumber(s.originalLength)} còn {fmtNumber(s.finalLength)} ký tự.</p>}
                  {s.content === null
                    ? <p className="text-[12.5px] text-muted-foreground">Không lưu nội dung ({fmtNumber(s.finalLength)} ký tự).</p>
                    : <Code>{s.content}</Code>}
                  {s.promptVersionId && <p className="mt-1.5 break-all text-[12px] text-muted-foreground">Phiên bản prompt: {s.promptVersionId}</p>}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
