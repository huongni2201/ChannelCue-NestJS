import { useState, type ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";

/** Button for a slow async action: disabled with "Đang chạy…" while it runs; errors become a toast. */
export function ActionButton({ onAction, children, ...props }: Omit<ComponentProps<typeof Button>, "onClick"> & { onAction: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button {...props} disabled={busy || props.disabled} onClick={async () => {
      setBusy(true);
      try { await onAction(); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
    }}>{busy ? "Đang chạy…" : children}</Button>
  );
}

/** Two-step destructive button: first click arms it (label changes), second click runs it. */
export function ConfirmButton({ onConfirm, label = "Xoá", armedLabel = "Bấm lần nữa để xoá", ...props }: Omit<ComponentProps<typeof Button>, "onClick"> & { onConfirm: () => Promise<unknown> | void; label?: string; armedLabel?: string }) {
  const [armed, setArmed] = useState(false);
  return <Button {...props} onClick={async () => { if (!armed) return setArmed(true); try { await onConfirm(); } catch (e) { toast((e as Error).message); } }}>{armed ? armedLabel : label}</Button>;
}
