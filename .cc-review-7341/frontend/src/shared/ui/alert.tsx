import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/shared/lib/utils";

const alert = cva("my-2 rounded-lg border px-3.5 py-2.5 text-[13px] leading-relaxed", {
  variants: {
    variant: {
      error: "border-destructive-border bg-destructive-soft text-destructive",
      warning: "border-warning-border border-l-[3px] border-l-warning bg-warning-soft text-foreground",
      info: "border-border bg-muted-soft text-foreground",
      success: "border-primary/25 bg-primary-soft text-accent",
    },
  },
  defaultVariants: { variant: "warning" },
});

export const Alert = ({ className, variant, ...props }: HTMLAttributes<HTMLDivElement> & VariantProps<typeof alert>) =>
  <div role={variant === "error" ? "alert" : undefined} className={cn(alert({ variant }), className)} {...props} />;
