import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/shared/lib/utils";

const badge = cva("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11.5px] font-semibold tracking-[-0.005em]", {
  variants: {
    variant: {
      default: "border-border bg-muted-soft text-muted-foreground",
      ok: "border-primary/20 bg-primary-soft text-accent before:size-1.5 before:rounded-full before:bg-primary before:content-['']",
      error: "border-destructive-border bg-destructive-soft text-destructive",
      beta: "border-primary/20 bg-accent-soft text-accent",
      info: "border-info/20 bg-info-soft text-info",
      warn: "border-warning-border bg-warning-soft text-warning",
    },
  },
  defaultVariants: { variant: "default" },
});

export type BadgeProps = HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badge>;

export const Badge = ({ className, variant, ...props }: BadgeProps) =>
  <span className={cn(badge({ variant }), className)} {...props} />;
