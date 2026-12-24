import { route, readJson } from "../router.js";
import { getSummary } from "../../analytics/store.js";
import { bestTime } from "../../analytics/best-time.js";
import { requestFacebookSync, requestSync, FACEBOOK_SYNC_KIND, TIKTOK_SYNC_KIND } from "../../analytics/index.js";
import { listFacebookPages, publicPages } from "../../analytics/facebook-pages.js";
import { listTasks } from "../../queue/task-queue.js";

// Routes /api/analytics: số liệu phân tích theo nền tảng (TikTok, Facebook).
const params = (req: import("node:http").IncomingMessage) => new URL(req.url || "/", "http://x").searchParams;
const need = (account: string | null) => { if (!account) throw new Error("Thiếu account"); return account; };

route("GET", /^\/api\/analytics\/tiktok$/, async (req) => {
  const q = params(req);
  const days = q.get("days") === null ? 60 : Number(q.get("days"));
  return getSummary("tiktok", need(q.get("account")), days);
});
route("POST", /^\/api\/analytics\/tiktok\/sync$/, async (req) => {
  const task = await requestSync(need(String((await readJson(req)).account || "")));
  return { taskId: task.id, status: task.status };
});
const slim = (task: Record<string, any>) => (task ? { id: task.id, status: task.status, error: task.error, attempts: task.attempts, queuedAt: task.queuedAt, finishedAt: task.finishedAt } : null);
route("GET", /^\/api\/analytics\/tiktok\/status$/, async (req) => {
  const [task] = await listTasks({ kind: TIKTOK_SYNC_KIND, accountId: need(params(req).get("account")), limit: 1 });
  return { task: slim(task) };
});

// Facebook: danh sách Page lấy từ Kênh Chat; token không bao giờ ra khỏi máy chủ.
route("GET", /^\/api\/analytics\/facebook\/pages$/, async () => publicPages(listFacebookPages()));
route("GET", /^\/api\/analytics\/facebook$/, async (req) => {
  const q = params(req);
  const days = q.get("days") === null ? 60 : Number(q.get("days"));
  return getSummary("facebook", need(q.get("page")), days);
});
route("POST", /^\/api\/analytics\/facebook\/sync$/, async (req) => {
  const task = await requestFacebookSync(need(String((await readJson(req)).page || "")));
  return { taskId: task.id, status: task.status };
});
route("GET", /^\/api\/analytics\/facebook\/status$/, async (req) => {
  const [task] = await listTasks({ kind: FACEBOOK_SYNC_KIND, accountId: need(params(req).get("page")), limit: 1 });
  return { task: slim(task) };
});

route("GET", /^\/api\/analytics\/best-time$/, async (req) => {
  const q = params(req);
  return bestTime(q.get("platform") || "", q.get("account") || "");
});
