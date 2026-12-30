import { useId, type ComponentProps } from "react";
import { cn } from "@/shared/lib/utils";

const o = "min-h-9 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm font-normal text-foreground transition-colors duration-150 placeholder:text-muted-foreground/75 hover:border-muted-foreground/45 disabled:bg-muted disabled:opacity-70";

export const Input = ({ className, ...p }: ComponentProps<"input">) => <input className={cn(o, className)} {...p} />;
export const Textarea = ({ className, ...p }: ComponentProps<"textarea">) => <textarea className={cn(o, "min-h-[90px] resize-y", className)} {...p} />;
export const Select = ({ className, ...p }: ComponentProps<"select">) => <select className={cn(o, "max-w-full", className)} {...p} />;

export function Checkbox({ className, children, ...p }: ComponentProps<"input">) {
  return (
    <label className={cn("inline-flex cursor-pointer items-center gap-2 text-sm text-foreground", className)}>
      <input type="checkbox" className="size-4 cursor-pointer accent-primary" {...p} />{children}
    </label>
  );
}

/** Công tắc bật/tắt; bấm cả dòng nhãn cũng đổi trạng thái. */
export function Switch({ checked, onChange, children, className, disabled }: { checked: boolean; onChange: (on: boolean) => void; children: React.ReactNode; className?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <label className={cn("flex cursor-pointer items-center justify-between gap-3 text-sm", disabled && "cursor-not-allowed opacity-60", className)}>
      <span id={id}>{children}</span>
      <button type="button" role="switch" aria-labelledby={id} aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={cn("relative h-5 w-9 flex-none rounded-full transition-colors duration-150 motion-reduce:transition-none", checked ? "bg-primary" : "bg-muted-foreground/35")}>
        <span className={cn("absolute left-0.5 top-0.5 size-4 rounded-full bg-card shadow-xs transition-transform duration-150 motion-reduce:transition-none", checked && "translate-x-4")} />
      </button>
    </label>
  );
}

// Nhãn + ô nhập xếp dọc, dùng trong các form dài.
export function Field({ label, children, className }: { label: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("mt-3 block text-[13px] font-medium text-muted-foreground", className)}>
      {label}
      <div className="mt-1.5 text-foreground">{children}</div>
    </label>
  );
}
