import { Badge } from "../components/ui";
import type { StoryboardScene } from "../api";

export const statusBadge = (status?: StoryboardScene["status"], readyLabel = "Đã sẵn sàng", idleLabel = "Chờ tạo") => {
  if (status === "ready") return <Badge variant="ok">{readyLabel}</Badge>;
  if (status === "preparing") return <Badge variant="warn">Đang tạo…</Badge>;
  if (status === "error") return <Badge variant="error">Gặp lỗi</Badge>;
  return <Badge variant="default">{idleLabel}</Badge>;
};
