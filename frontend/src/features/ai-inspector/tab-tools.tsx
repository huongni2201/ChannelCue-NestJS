// Vòng đời công cụ. Chỉ xem: không có nút chạy lại.
import type { ToolRecord } from "@shared/ai-inspector";
import { Badge } from "@/shared/ui/badge";
import { Icon } from "@/shared/ui/icons";
import { cn } from "@/shared/lib/utils";
import { fmtMs } from "./format";
import { Code, Empty, Facts } from "./parts";

const STATUS: Record<ToolRecord["status"], [string, "ok" | "error" | "warn"]> = {
  ok: ["Thành công", "ok"], failed: ["Thất bại", "error"], rejected: ["Bị từ chối", "error"], queued: ["Đã xếp hàng", "warn"],
};
const Json = ({ value }: { value: unknown }) => value === null || value === undefined
  ? <p className="text-[12.5px] text-muted-foreground">Không lưu.</p>
  : <Code className="max-h-48">{typeof value === "string" ? value : JSON.stringify(value, null, 2)}</Code>;

export function ToolsTab({ tools }: { tools: ToolRecord[] }) {
  if (!tools.length) return <Empty>Model không yêu cầu gọi công cụ nào trong lượt này.</Empty>;
  return (
    <div className="flex flex-col gap-3">
      {tools.map((t) => {
        const steps: [string, boolean][] = [["Model yêu cầu", t.requested], ["Kiểm tra hợp lệ", t.accepted], ["Thực thi", t.executed], ["Có kết quả", t.status === "ok"]];
        const [label, variant] = STATUS[t.status];
        return (
          <article key={t.id} className="rounded-lg border px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2"><b className="break-all font-mono text-[13px]">{t.name}</b><Badge variant={variant}>{label}</Badge></div>
            {t.description && <p className="mt-1 text-[12.5px] text-muted-foreground">{t.description}</p>}
            <ol className="my-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px]" aria-label="Vòng đời">
              {steps.map(([name, done], i) => (
                <li key={name} className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5", done ? "border-primary/30 bg-primary-soft text-accent" : "text-muted-foreground")}>
                  <Icon name={done ? "check" : "close"} size={11} />{name}<span className="sr-only">{done ? ": đạt" : ": không"}</span>
                  {i < steps.length - 1 && <span aria-hidden="true" className="sr-only">→</span>}
                </li>
              ))}
            </ol>
            <Facts rows={[["Thời gian", fmtMs(t.durationMs)], ["Thử lại", t.retryCount], ["Kiểm tra", t.validation]]} />
            {t.error && <Code className="mt-2 border-destructive-border bg-destructive-soft text-destructive">{t.error}</Code>}
            <p className="mb-1 mt-2 text-[12px] font-semibold">Tham số</p><Json value={t.arguments} />
            <p className="mb-1 mt-2 text-[12px] font-semibold">Kết quả</p><Json value={t.result} />
          </article>
        );
      })}
    </div>
  );
}
