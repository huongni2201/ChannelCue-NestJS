import { useEffect, useRef, useState } from "react";
import { cn } from "@/shared/lib/utils";

let show: (message: string) => void = () => {};
/** Call from anywhere: toast("Đã lưu"). Needs <Toaster /> mounted once. */
export const toast = (message: string) => show(message);

export function Toaster() {
  const [message, setMessage] = useState("");
  const [visible, setVisible] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    show = (text) => {
      setMessage(text); setVisible(true); clearTimeout(timer);
      // Mở lại popover để nằm trên hộp thoại đang mở (top layer xếp theo thứ tự mở).
      try { box.current?.hidePopover(); box.current?.showPopover(); } catch { /* trình duyệt cũ: vẫn hiện như thường */ }
      timer = setTimeout(() => setVisible(false), Math.min(8000, Math.max(2600, text.length * 80))); // câu dài (thường là lỗi) giữ lâu hơn
    };
    return () => clearTimeout(timer);
  }, []);
  return (
    <div
      ref={box}
      popover="manual"
      role="status"
      className={cn(
        "pointer-events-none fixed inset-auto bottom-5 left-1/2 z-50 m-0 -translate-x-1/2 rounded-xl border border-foreground/10 bg-foreground px-4 py-2.5 text-[13px] font-medium text-card shadow-lg transition-opacity duration-200 motion-reduce:transition-none",
        visible ? "opacity-100" : "opacity-0",
      )}
    >
      {message}
    </div>
  );
}
