import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const o = "w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm placeholder:text-muted-foreground";

export const Input = ({ className, ...p }: ComponentProps<"input">) => <input className={cn(o, className)} {...p} />;
export const Textarea = ({ className, ...p }: ComponentProps<"textarea">) => <textarea className={cn(o, "min-h-[90px] resize-y", className)} {...p} />;
export const Select = ({ className, ...p }: ComponentProps<"select">) => <select className={cn(o, className)} {...p} />;

export function Checkbox({ className, children, ...p }: ComponentProps<"input">) {
  return (
    <label className={cn("flex items-center gap-2 text-sm", className)}>
      <input type="checkbox" className="size-4 accent-primary" {...p} />{children}
    </label>
  );
}

// Nhãn + ô nhập xếp dọc, dùng trong các form dài.
export function Field({ label, children, className }: { label: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("mt-3 block text-[13px] text-muted-foreground", className)}>
      {label}
      <div className="mt-1 text-foreground">{children}</div>
    </label>
  );
}
