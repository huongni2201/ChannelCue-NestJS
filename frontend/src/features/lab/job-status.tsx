import { Badge } from "@/shared/ui/badge";

export { dateTime as time } from "@/shared/lib/time";

export function JobBadge({ status }: { status: string }) {
  return <Badge variant={status === "done" ? "ok" : status === "error" ? "error" : "default"}>{status === "done" ? "xong" : status === "error" ? "lỗi" : "đang chạy"}</Badge>;
}
