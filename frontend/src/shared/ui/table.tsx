import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from "react";
import { cn } from "@/shared/lib/utils";

export const Table = ({ className, ...p }: HTMLAttributes<HTMLTableElement>) => <table className={cn("w-full border-collapse text-sm", className)} {...p} />;
export const Th = ({ className, ...p }: ThHTMLAttributes<HTMLTableCellElement>) => <th className={cn("border-b bg-muted/50 px-2.5 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground", className)} {...p} />;
export const Td = ({ className, ...p }: TdHTMLAttributes<HTMLTableCellElement>) => <td className={cn("border-b px-2.5 py-2.5 text-left align-middle", className)} {...p} />;
