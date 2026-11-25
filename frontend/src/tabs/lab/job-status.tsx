import { useEffect } from "react";
import { Badge } from "@/components/ui/badge";

export const time = (t?: string) => (t ? new Date(t).toLocaleString("vi-VN") : "—");

export function JobBadge({ status }: { status: string }) {
  return <Badge variant={status === "done" ? "ok" : status === "error" ? "error" : "default"}>{status === "done" ? "xong" : status === "error" ? "lỗi" : "đang chạy"}</Badge>;
}

/** While `active`, call `reload` every `ms`; stops when inactive or unmounted. */
export function usePollWhile(active: boolean, reload: () => void, ms = 5000) {
  useEffect(() => {
    if (!active) return;
    const t = setInterval(reload, ms);
    return () => clearInterval(t);
  }, [active, reload, ms]);
}
