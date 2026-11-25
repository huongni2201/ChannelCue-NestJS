import { route } from "../router.js";
import * as orchestrator from "../../social/orchestrator.js";

// Routes /api: orchestrator. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
// Gom việc từ MỌI nguồn (người bấm, trợ lý AI, lịch hẹn giờ) về một danh sách
// để người vận hành thấy ngay "lúc này hệ thống định làm gì". Chỉ đọc.
route("GET", /^\/api\/orchestrator$/, async (_req, _p, url) => {
  const q = url.searchParams;
  return orchestrator.board({
    who: q.get("who") || "",
    kind: q.get("kind") || "",
    limit: Math.min(500, Math.max(1, Number(q.get("limit")) || 200)),
  });
});

route("GET", /^\/api\/orchestrator\/next$/, async () => ({ ok: true, next: orchestrator.nextUp() }));

route("GET", /^\/api\/orchestrator\/badges$/, async () => orchestrator.badges());
