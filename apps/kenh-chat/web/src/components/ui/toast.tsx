import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

let phat: (s: string) => void = () => {};
// Gọi từ bất kỳ đâu: bao("Đã lưu").
export const bao = (s: string) => phat(s);

export function Toaster() {
  const [s, setS] = useState("");
  const [hien, setHien] = useState(false);
  useEffect(() => {
    let h: ReturnType<typeof setTimeout>;
    phat = (t) => { setS(t); setHien(true); clearTimeout(h); h = setTimeout(() => setHien(false), 2400); };
    return () => clearTimeout(h);
  }, []);
  return (
    <div role="status" className={cn("pointer-events-none fixed bottom-[18px] left-1/2 z-50 -translate-x-1/2 rounded-lg bg-foreground px-4 py-2 text-sm text-card transition-opacity motion-reduce:transition-none", hien ? "opacity-100" : "opacity-0")}>{s}</div>
  );
}
