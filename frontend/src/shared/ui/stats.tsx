import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils";

const TONE = { ok: "text-success", info: "text-accent", warn: "text-warning", error: "text-destructive" };
export type Stat = [label: string, value: ReactNode, tone?: keyof typeof TONE | "", onClick?: () => void];

/** Dải số liệu: một khung chia ô, không phải mỗi số một thẻ. Có `onClick` thì ô bấm được. */
export function Stats({ items, className }: { items: Stat[]; className?: string }) {
  return (
    <div className={cn("grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] overflow-hidden rounded-xl border bg-card", className)}>
      {items.map(([label, value, tone, onClick]) => {
        const body = <><span className="block text-xs text-muted-foreground">{label}</span><span className={cn("block text-xl font-semibold", tone && TONE[tone])}>{value}</span></>;
        const cell = "-ml-px -mt-px min-w-0 border-l border-t px-4 py-3 text-left";
        return onClick
          ? <button key={label} type="button" onClick={onClick} className={cn(cell, "transition-colors hover:bg-muted-soft focus-visible:-outline-offset-2")}>{body}</button>
          : <div key={label} className={cell}>{body}</div>;
      })}
    </div>
  );
}
