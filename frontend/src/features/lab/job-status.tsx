import { Badge } from "@/shared/ui/badge";

export const time = (t?: string) => (t ? new Date(t).toLocaleString("vi-VN") : "—");

export function JobBadge({ status }: { status: string }) {
  return <Badge variant={status === "done" ? "ok" : status === "error" ? "error" : "default"}>{status === "done" ? "xong" : status === "error" ? "lỗi" : "đang chạy"}</Badge>;
}
