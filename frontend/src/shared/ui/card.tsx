import type { HTMLAttributes } from "react";
import { cn } from "@/shared/lib/utils";

export const cardClass = "min-w-0 rounded-xl border border-border/90 bg-card p-4 text-card-foreground shadow-sm md:p-5";

export const Card = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => <div className={cn(cardClass, className)} {...p} />;

export const CardHeader = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => <div className={cn("mb-3 flex items-start justify-between gap-3", className)} {...p} />;

export const CardTitle = ({ className, ...p }: HTMLAttributes<HTMLHeadingElement>) => <h3 className={cn("m-0 text-[14px] font-semibold tracking-tight text-foreground", className)} {...p} />;

export const CardDescription = ({ className, ...p }: HTMLAttributes<HTMLParagraphElement>) => <p className={cn("m-0 text-xs text-muted-foreground", className)} {...p} />;
