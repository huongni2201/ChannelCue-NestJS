import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/shared/lib/utils";

/** Nút chọn dạng viên thuốc (bộ lọc, chọn một trong nhiều). Trạng thái chọn thể hiện bằng `aria-pressed`. */
export function Chip({ active, className, type = "button", ...p }: ComponentProps<"button"> & { active?: boolean }) {
  return (
    <button type={type} aria-pressed={active} className={cn(
      "inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-full border bg-card px-3 py-1 text-[13px] transition-colors hover:bg-muted",
      active && "border-primary bg-primary-soft font-semibold text-accent", className)} {...p} />
  );
}

/** Thanh chuyển chế độ xem: khay xám, mục đang chọn nổi lên nền trắng. */
export function Segmented<T extends string>({ options, value, onChange, label, className }: { options: readonly (readonly [T, ReactNode])[]; value: T; onChange: (v: T) => void; label?: string; className?: string }) {
  return (
    <div role="tablist" aria-label={label} className={cn("inline-flex flex-wrap gap-0.5 rounded-[10px] bg-muted p-[3px]", className)}>
      {options.map(([k, text]) => (
        <button key={k} type="button" role="tab" aria-selected={k === value} onClick={() => onChange(k)}
          className={cn("rounded-lg px-3 py-1 text-[13px] font-medium text-muted-foreground transition-colors", k === value && "bg-card text-foreground shadow-sm")}>{text}</button>
      ))}
    </div>
  );
}
