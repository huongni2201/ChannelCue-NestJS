import { useEffect, useState, type ComponentProps, useCallback } from "react";
import { Button } from "@/shared/ui/button";
import { toast } from "@/shared/ui/toast";

/** "Click again to confirm" state: arms on first click and disarms by itself after `ms`. */
export function useArmed(ms = 4000) {
  // Lên nòng trễ một nhịp: nhấp đúp không được vừa hỏi vừa xác nhận luôn.
  const [state, setState] = useState<"off" | "arming" | "armed">("off");
  useEffect(() => {
    if (state === "off") return;
    const t = setTimeout(() => setState(state === "arming" ? "armed" : "off"), state === "arming" ? 350 : ms);
    return () => clearTimeout(t);
  }, [state, ms]);
  const setArmed = useCallback((on: boolean) => setState(on ? "arming" : "off"), []);
  return [state === "armed", setArmed] as const;
}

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
  const [armed, setArmed] = useArmed();
  return <Button {...props} onClick={async () => { if (!armed) return setArmed(true); try { await onConfirm(); } catch (e) { toast((e as Error).message); } }}>{armed ? armedLabel : label}</Button>;
}
