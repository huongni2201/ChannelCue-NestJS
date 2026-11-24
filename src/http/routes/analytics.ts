import { route, readJson } from "../router.js";
import { getSummary } from "../../analytics/store.js";
import { requestSync, TIKTOK_SYNC_KIND } from "../../analytics/index.js";
import { listTasks } from "../../queue/task-queue.js";

// Routes /api/analytics: số liệu phân tích theo nền tảng (TikTok trước).
const params = (req) => new URL(req.url, "http://x").searchParams;
const need = (account) => { if (!account) throw new Error("Thiếu account"); return account; };

route("GET", /^\/api\/analytics\/tiktok$/, async (req) => {
  const q = params(req);
  const days = q.get("days") === null ? 60 : Number(q.get("days"));
  return getSummary("tiktok", need(q.get("account")), days);
});
route("POST", /^\/api\/analytics\/tiktok\/sync$/, async (req) => {
  const task = await requestSync(need(String((await readJson(req)).account || "")));
  return { taskId: task.id, status: task.status };
});
route("GET", /^\/api\/analytics\/tiktok\/status$/, async (req) => {
  const [task] = await listTasks({ kind: TIKTOK_SYNC_KIND, accountId: need(params(req).get("account")), limit: 1 });
  return { task: task ? { id: task.id, status: task.status, error: task.error, attempts: task.attempts, queuedAt: task.queuedAt, finishedAt: task.finishedAt } : null };
});
