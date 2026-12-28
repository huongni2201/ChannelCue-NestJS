import { useCallback, useState, type ReactNode } from "react";
import { useRemote } from "@/shared/lib/use-remote";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Dialog } from "@/shared/ui/dialog";
import { cn } from "@/shared/lib/utils";
import { navigateTo } from "@/dashboard/navigation";
import { ALL_KEYS, dashboardKeyAtPath } from "@shared/nav";
import { UNKNOWN } from "./format";

export const Loading = () => <p role="status" className="py-6 text-center text-[13px] text-muted-foreground">Đang tải…</p>;

export const Empty = ({ children }: { children: ReactNode }) =>
  <div className="rounded-xl border border-dashed bg-muted-soft px-4 py-6 text-center text-[13px] text-muted-foreground">{children}</div>;

export const Failure = ({ message, onRetry }: { message: string; onRetry?: () => void }) => (
  <Alert variant="error" className="flex flex-wrap items-center justify-between gap-2">
    <span className="min-w-0 break-words">{message}</span>
    {onRetry && <Button size="sm" onClick={onRetry}>Thử lại</Button>}
  </Alert>
);

/** Tải khi được mount (mỗi tab chỉ mount khi mở). `load` phải ổn định (useCallback). */
export function Remote<T>({ load, children }: { load: (signal: AbortSignal) => Promise<T>; children: (data: T, reload: () => Promise<void>) => ReactNode }) {
  const { data, error, reload } = useRemote(load);
  if (data === undefined) return error ? <Failure message={error} onRetry={() => void reload()} /> : <Loading />;
  return <>{error && <Failure message={error} onRetry={() => void reload()} />}{children(data, reload)}</>;
}

export const Section = ({ title, children, className }: { title: string; children: ReactNode; className?: string }) => (
  <section className={cn("mt-5 first:mt-0", className)}>
    <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</h3>
    {children}
  </section>
);

/** Danh sách nhãn: giá trị. null/undefined/"" hiện Unknown. */
export const Facts = ({ rows }: { rows: [string, ReactNode][] }) => (
  <dl className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-x-4 gap-y-2.5">
    {rows.map(([label, value]) => (
      <div key={label} className="min-w-0">
        <dt className="text-[11.5px] text-muted-foreground">{label}</dt>
        <dd className="break-words text-[13px] font-medium">{value === null || value === undefined || value === "" ? UNKNOWN : value}</dd>
      </div>
    ))}
  </dl>
);

export const Code = ({ children, wrap = true, className }: { children: ReactNode; wrap?: boolean; className?: string }) => (
  <pre className={cn("max-h-80 overflow-auto rounded-lg border bg-muted-soft px-3 py-2 font-mono text-[12px] leading-relaxed",
    wrap ? "whitespace-pre-wrap break-words [overflow-wrap:anywhere]" : "whitespace-pre", className)}>{children}</pre>
);

export function CopyButton({ text, label = "Sao chép" }: { text: () => string; label?: string }) {
  // Toast nằm dưới hộp thoại modal nên báo kết quả ngay trên nút.
  const [state, setState] = useState("");
  const copy = useCallback(async () => {
    try { await navigator.clipboard.writeText(text()); setState("Đã sao chép"); }
    catch { setState("Không sao chép được"); }
    setTimeout(() => setState(""), 2000);
  }, [text]);
  return <Button size="sm" onClick={() => void copy()}><span aria-live="polite">{state || label}</span></Button>;
}

export function ConfirmDialog({ open, title, confirmLabel, onConfirm, onClose, children }: { open: boolean; title: string; confirmLabel: string; onConfirm: () => void; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog open={open} onClose={onClose} label={title} className="text-left">
      <h2 className="text-base font-semibold">{title}</h2>
      <div className="my-3 text-[13px]">{children}</div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button autoFocus onClick={onClose}>Huỷ</Button>
        <Button variant="default" onClick={() => { onClose(); onConfirm(); }}>{confirmLabel}</Button>
      </div>
    </Dialog>
  );
}

/** Nhận khoá trang hoặc đường dẫn dashboard; trả null nếu không phải trang nào. */
export const pageKeyOf = (target: string) => ALL_KEYS.has(target) ? target : dashboardKeyAtPath(target) ?? null;
export function goToPage(target: string) {
  const key = pageKeyOf(target);
  if (key) navigateTo(key);
}
