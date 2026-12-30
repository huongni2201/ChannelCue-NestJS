import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from "react";
import { cn } from "@/shared/lib/utils";

/** Tự cuộn ngang khi hẹp; bảng nhiều cột đặt thêm `min-w-[…]` để cột không bị bóp. */
export const Table = ({ className, ...p }: HTMLAttributes<HTMLTableElement>) => (
  <div className="overflow-x-auto">
    <table className={cn("w-full border-collapse text-sm [&_tbody_tr]:transition-colors [&_tbody_tr]:duration-150 [&_tbody_tr:hover]:bg-muted-soft", className)} {...p} />
  </div>
);
export const Th = ({ className, ...p }: ThHTMLAttributes<HTMLTableCellElement>) => (
  <th className={cn("border-b border-border bg-muted-soft px-3 py-2.5 text-left text-xs font-medium text-muted-foreground", className)} {...p} />
);
export const Td = ({ className, ...p }: TdHTMLAttributes<HTMLTableCellElement>) => (
  <td className={cn("border-b border-border/80 px-3 py-2.5 text-left align-middle", className)} {...p} />
);
