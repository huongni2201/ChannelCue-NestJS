import { route, readJson } from "../router.js";
import * as tasks from "../../queue/tasks.js";
import { enqueueOp } from "../../queue/jobs.js";
import { id } from "../../../../infrastructure/util.js";

// Routes /api: tasks. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
// Một hàng đợi duy nhất cho MỌI việc: người bấm, AI tự quyết, lịch hẹn. Việc do
// AI tạo mang createdBy="ai" để người vận hành luôn phân biệt được ai đã ra lệnh.
route("GET", /^\/api\/tasks$/, async (_req, _p, url) => {
  const q = url.searchParams;
  const st = q.get("status");
  return {
    ok: true,
    tasks: await tasks.listTasks({
      status: st ? st.split(",").map((x) => x.trim()).filter(Boolean) : undefined,
      createdBy: q.get("createdBy") || undefined,
      kind: q.get("kind") || undefined,
      accountId: q.get("accountId") || undefined,
      live: q.get("live") === "1",
      limit: Math.min(500, Math.max(1, Number(q.get("limit")) || 100)),
    }),
    locks: await tasks.accountLockSnapshot(),
    at: new Date().toISOString(),
  };
});

// Đặt trước /api/tasks/:id để không bị route tham số nuốt mất.
route("GET", /^\/api\/tasks\/stats$/, async () => ({
  ok: true,
  ...(await tasks.stats()),
  loop: tasks.tickerStats().loop,
  tickers: tasks.tickerStats().rows,
  handlers: tasks.handlerNames(),
}));

route("POST", /^\/api\/tasks$/, async (req) => {
  const body = await readJson(req);
  if (!body?.what || !body?.kind) return { status: 400, body: { error: "cần kind và what" } };
  const t = await tasks.enqueue({
    kind: body.kind,
    what: body.what,
    createdBy: body.createdBy,
    priority: body.priority,
    accountId: body.accountId,
    platform: body.platform,
    payload: body.payload,
    notBefore: body.notBefore,
    refOf: body.refOf,
    maxAttempts: body.maxAttempts,
  });
  return { status: 201, body: { ok: true, task: t } };
});

// Xếp một lượt chạy op vào hàng đợi (thay vì gọi thẳng runner) — đây là đường
// đi có khoá kênh và có thử lại, dùng được cả cho người và cho AI.
route("POST", /^\/api\/tasks\/op$/, async (req) => {
  const b = await readJson(req);
  const t = await enqueueOp({
    accountId: b?.accountId,
    platform: b?.platform,
    opId: b?.opId,
    params: b?.params,
    createdBy: b?.createdBy,
    priority: b?.priority,
    what: b?.what,
    notBefore: b?.notBefore,
    refOf: b?.refOf,
  });
  return { status: 201, body: { ok: true, task: t } };
});

route("GET", /^\/api\/tasks\/([A-Za-z0-9_-]+)$/, async (_req, [taskId]) => {
  const t = await tasks.getTask(taskId);
  if (!t) return { status: 404, body: { error: "không tìm thấy việc" } };
  return { ok: true, task: t };
});

route("POST", /^\/api\/tasks\/([A-Za-z0-9_-]+)\/cancel$/, async (req, [taskId]) => {
  const body = await readJson(req).catch(() => ({}));
  const r = await tasks.cancelTask(taskId, { reason: body?.reason || "người dùng huỷ" });
  if (!r.ok) return { status: 409, body: r };
  return { ok: true, task: r.task };
});

// Chạy ngay một lượt bộ thực thi — dùng cho nút "chạy ngay" và cho test.
route("POST", /^\/api\/tasks\/drain$/, async (req) => {
  const body = await readJson(req).catch(() => ({}));
  const max = Math.min(20, Math.max(1, Number(body?.max) || 5));
  return { ok: true, ...(await tasks.drain({ max })) };
});

route("POST", /^\/api\/tasks\/tick$/, async () => ({ ok: true, ...tasks.tickNow() }));
