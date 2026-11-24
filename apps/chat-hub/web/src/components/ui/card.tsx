import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export const Card = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) =>
  <div className={cn("min-w-0 rounded-xl border bg-card p-4 text-card-foreground shadow-sm", className)} {...p} />;
