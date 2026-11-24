import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { isChannelRunning } from "@/lib/channels";
import { cn } from "@/lib/utils";

const badge = cva("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs", {
  variants: {
    variant: {
      default: "bg-background",
      ok: "border-transparent bg-primary-soft text-primary before:size-1.5 before:rounded-full before:bg-current before:content-['']",
      error: "border-destructive-border bg-destructive-soft text-destructive",
      beta: "border-transparent bg-accent-soft text-accent",
    },
  },
  defaultVariants: { variant: "default" },
});

export const Badge = ({ className, variant, ...props }: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badge>) =>
  <span className={cn(badge({ variant }), className)} {...props} />;

// Channel status text from the server: running → green, mentions "lỗi" (error) → red, anything else → grey.
export const ChannelStatusBadge = ({ status, className }: { status?: string; className?: string }) =>
  <Badge variant={isChannelRunning(status) ? "ok" : /lỗi/.test(status ?? "") ? "error" : "default"} className={className}>{status}</Badge>;
