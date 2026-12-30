import type { HTMLAttributes } from "react";
import { cn } from "@/shared/lib/utils";

// grid-cols-1: thẻ dạng grid không bị nội dung dài đẩy tràn trên màn hẹp.
export const cardClass = "min-w-0 grid-cols-1 rounded-xl border border-border bg-card p-4 text-card-foreground";

export const Card = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => <div className={cn(cardClass, className)} {...p} />;
