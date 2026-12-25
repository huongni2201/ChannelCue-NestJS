import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/shared/lib/utils";

/** Nút chọn dạng viên thuốc (bộ lọc, chọn một trong nhiều). Trạng thái chọn thể hiện bằng `aria-pressed`. */
export function Chip({ active, className, type = "button", ...p }: ComponentProps<"button"> & { active?: boolean }) {
  return (
    <button type={type} aria-pressed={active} className={cn(
      "inline-flex min-h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-3 py-1 text-[13px] font-medium text-muted-foreground transition-colors duration-150 hover:border-input hover:bg-muted-soft hover:text-foreground",
      active && "border-primary/60 bg-primary-soft font-semibold text-accent hover:border-primary/70 hover:bg-primary-soft hover:text-accent", className)} {...p} />
  );
}

/** Thanh chuyển chế độ xem: khay xám, mục đang chọn nổi lên nền trắng. */
export function Segmented<T extends string>({ options, value, onChange, label, className }: { options: readonly (readonly [T, ReactNode])[]; value: T; onChange: (v: T) => void; label?: string; className?: string }) {
  return (
    <div role="tablist" aria-label={label} className={cn("inline-flex flex-wrap gap-0.5 rounded-[10px] border border-border/60 bg-muted p-[3px]", className)}>
      {options.map(([k, text], i) => (
        <button key={k} type="button" role="tab" aria-selected={k === value} onClick={() => onChange(k)}
          tabIndex={k === value || (i === 0 && !options.some(([o]) => o === value)) ? 0 : -1}
          onKeyDown={(e) => {
            const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
            if (!step) return;
            e.preventDefault();
            const next = (i + step + options.length) % options.length;
            onChange(options[next][0]);
            (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
          }}
          className={cn("cursor-pointer rounded-lg px-3 py-1 text-[13px] font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground", k === value && "bg-card font-semibold text-foreground shadow-xs")}>{text}</button>
      ))}
    </div>
  );
}
