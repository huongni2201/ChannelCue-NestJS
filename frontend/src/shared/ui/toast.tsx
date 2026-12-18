import { useEffect, useState } from "react";
import { cn } from "@/shared/lib/utils";

let show: (message: string) => void = () => {};
/** Call from anywhere: toast("Đã lưu"). Needs <Toaster /> mounted once. */
export const toast = (message: string) => show(message);

export function Toaster() {
  const [message, setMessage] = useState("");
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    show = (text) => { setMessage(text); setVisible(true); clearTimeout(timer); timer = setTimeout(() => setVisible(false), 2600); };
    return () => clearTimeout(timer);
  }, []);
  return (
    <div
      role="status"
      className={cn(
        "pointer-events-none fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-foreground/10 bg-foreground px-4 py-2.5 text-[13px] font-medium text-card shadow-lg transition-opacity duration-200 motion-reduce:transition-none",
        visible ? "opacity-100" : "opacity-0",
      )}
    >
      {message}
    </div>
  );
}
