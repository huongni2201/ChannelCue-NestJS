import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badge = cva("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs", {
  variants: {
    variant: {
      default: "bg-background",
      ok: "border-transparent bg-primary-soft text-primary before:size-1.5 before:rounded-full before:bg-current before:content-['']",
      loi: "border-destructive-border bg-destructive-soft text-destructive",
      beta: "border-transparent bg-accent-soft text-accent",
    },
  },
  defaultVariants: { variant: "default" },
});

export const Badge = ({ className, variant, ...p }: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badge>) =>
  <span className={cn(badge({ variant }), className)} {...p} />;

// Trạng thái kênh trả về từ server: "đang chạy" xanh, có chữ "lỗi" đỏ, còn lại xám.
export const TrangThaiKenh = ({ tt, className }: { tt?: string; className?: string }) =>
  <Badge variant={tt === "đang chạy" ? "ok" : /lỗi/.test(tt ?? "") ? "loi" : "default"} className={className}>{tt}</Badge>;
