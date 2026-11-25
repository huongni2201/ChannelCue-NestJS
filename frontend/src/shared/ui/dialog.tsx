import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/shared/lib/utils";

/** Modal on the native <dialog>: focus trap, Esc and the backdrop come from the browser. Children render only while open. */
export function Dialog({ open, onClose, className, children }: { open: boolean; onClose: () => void; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}
      className={cn("m-auto max-h-[92vh] w-[min(94vw,720px)] rounded-2xl border bg-card p-0 text-card-foreground shadow-2xl backdrop:bg-foreground/40 backdrop:backdrop-blur-[2px]", className)}
    >
      {open && <div className="p-5">{children}</div>}
    </dialog>
  );
}
