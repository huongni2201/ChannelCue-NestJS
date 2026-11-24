import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const alert = cva("my-2 rounded-lg px-3 py-2 text-[13px]", {
  variants: {
    variant: {
      loi: "border border-destructive-border bg-destructive-soft text-destructive",
      canh: "rounded-l-sm border-l-[3px] border-warning bg-warning-soft",
    },
  },
  defaultVariants: { variant: "canh" },
});

export const Alert = ({ className, variant, ...p }: HTMLAttributes<HTMLDivElement> & VariantProps<typeof alert>) =>
  <div role={variant === "loi" ? "alert" : undefined} className={cn(alert({ variant }), className)} {...p} />;
