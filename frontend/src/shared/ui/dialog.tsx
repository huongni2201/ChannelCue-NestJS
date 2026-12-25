import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/shared/lib/utils";

/** Modal on the native <dialog>: focus trap, Esc and the backdrop come from the browser. Children render only while open. */
export function Dialog({ open, onClose, busy, className, children }: { open: boolean; onClose: () => void; /** Esc and the backdrop do nothing while true. */ busy?: boolean; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const edited = useRef(false);
  // Esc hay bấm nền không được xoá âm thầm thứ người dùng vừa nhập.
  const mayClose = () => !busy && (!edited.current || confirm("Đóng và bỏ nội dung đang nhập?"));
  useEffect(() => {
    const d = ref.current!;
    if (open && !d.open) { edited.current = false; d.showModal(); }
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onInput={(e) => { if ((e.target as HTMLInputElement).type !== "search") edited.current = true; }}
      onCancel={(e) => { if (!mayClose()) e.preventDefault(); }}
      onMouseDown={(e) => {
        if (e.target !== ref.current) return;
        // Thanh cuộn cũng thuộc <dialog>: chỉ điểm nằm ngoài khung mới là bấm nền.
        const box = ref.current.getBoundingClientRect();
        if (e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom) return;
        if (mayClose()) onClose();
      }}
      className={cn("m-auto max-h-[92vh] w-[min(94vw,720px)] rounded-2xl border border-border/90 bg-card p-0 text-card-foreground shadow-lg backdrop:bg-foreground/35 backdrop:backdrop-blur-xs", className)}
    >
      {open && <div className="p-5 md:p-6">{children}</div>}
    </dialog>
  );
}
