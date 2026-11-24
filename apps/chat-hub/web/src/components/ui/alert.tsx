import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const alert = cva("my-2 rounded-lg px-3 py-2 text-[13px]", {
  variants: {
    variant: {
      error: "border border-destructive-border bg-destructive-soft text-destructive",
      warning: "rounded-l-sm border-l-[3px] border-warning bg-warning-soft",
    },
  },
  defaultVariants: { variant: "warning" },
});

export const Alert = ({ className, variant, ...props }: HTMLAttributes<HTMLDivElement> & VariantProps<typeof alert>) =>
  <div role={variant === "error" ? "alert" : undefined} className={cn(alert({ variant }), className)} {...props} />;
