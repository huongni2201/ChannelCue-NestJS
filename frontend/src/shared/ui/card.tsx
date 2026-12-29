import type { HTMLAttributes } from "react";
import { cn } from "@/shared/lib/utils";

export const cardClass = "min-w-0 rounded-xl border border-border bg-card p-4 text-card-foreground";

export const Card = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => <div className={cn(cardClass, className)} {...p} />;
