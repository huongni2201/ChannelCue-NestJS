import { Code, Empty } from "./parts";
import type { DiffRow, DiffType } from "./compare";
import { cn } from "@/shared/lib/utils";

export const DIFF_MARKS: Record<DiffType, [mark: string, label: string]> = { same: [" ", "Giống"], add: ["+", "Thêm"], del: ["−", "Bớt"], change: ["~", "Đổi"] };
const TINT: Record<DiffType, string> = { same: "", add: "bg-primary-soft", del: "bg-destructive-soft", change: "bg-warning-soft" };

function Cell({ row, side }: { row: DiffRow; side: "a" | "b" }) {
  const text = row[side];
  return (
    <div className={cn("flex min-w-0 gap-1.5 px-2", text !== null && TINT[row.type], row.type === "same" && side === "b" && "max-sm:hidden", text === null && "max-sm:hidden")}>
      <span aria-hidden="true" className="w-3 flex-none font-bold">{text === null ? "" : DIFF_MARKS[row.type][0]}</span>
      {row.type !== "same" && <span className="sr-only">{DIFF_MARKS[row.type][1]} ({side.toUpperCase()}):</span>}
      <span className="flex-none text-muted-foreground sm:hidden">{row.type === "same" ? "" : side.toUpperCase()}</span>
      <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</span>
    </div>
  );
}

/** Hai cột trong một khung cuộn nên luôn cuộn đồng bộ và thẳng hàng; màn hẹp xếp A trên B. */
export function DiffView({ rows, label }: { rows: DiffRow[]; label: string }) {
  if (!rows.length) return <Empty>Cả hai bên đều không có nội dung.</Empty>;
  const count = (type: DiffType) => rows.filter((r) => r.type === type).length;
  return (
    <div className="min-w-0">
      <p className="mb-1.5 text-[12px] text-muted-foreground">+ {count("add")} dòng thêm · − {count("del")} dòng bớt · ~ {count("change")} dòng đổi</p>
      {count("same") === rows.length && <Code>Hai bên giống hệt nhau.</Code>}
      {count("same") !== rows.length && (
        <div role="group" aria-label={label} tabIndex={0} className="max-h-[60vh] overflow-auto rounded-lg border bg-card py-1 font-mono text-[12px] leading-relaxed">
          {rows.map((row, i) => <div key={i} className="grid sm:grid-cols-2 sm:divide-x"><Cell row={row} side="a" /><Cell row={row} side="b" /></div>)}
        </div>
      )}
    </div>
  );
}
