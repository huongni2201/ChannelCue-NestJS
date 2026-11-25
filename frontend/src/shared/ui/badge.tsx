import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/shared/lib/utils";

const badge = cva("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium", {
  variants: {
    variant: {
      default: "bg-background",
      ok: "border-transparent bg-primary-soft text-primary before:size-1.5 before:rounded-full before:bg-current before:content-['']",
      error: "border-destructive-border bg-destructive-soft text-destructive",
      beta: "border-transparent bg-accent-soft text-accent",
      info: "border-transparent bg-primary-soft text-accent",
      warn: "border-transparent bg-warning-soft text-warning",
    },
  },
  defaultVariants: { variant: "default" },
});

export type BadgeProps = HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badge>;

export const Badge = ({ className, variant, ...props }: BadgeProps) =>
  <span className={cn(badge({ variant }), className)} {...props} />;
