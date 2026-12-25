import { route, readJson } from "../router.js";
import { getDb } from "../../../../infrastructure/store.js";
import { getOp } from "../../platforms/ops.js";
import { runOpLocked } from "../../queue/runner.js";
import { listJobs, createJob, updateJob, deleteJob, runJobNow } from "../../queue/jobs.js";

// Routes /api: jobs. Thứ tự đăng ký trong từng module giữ nguyên như bản cũ (dispatch dừng ở match đầu tiên).
route("POST", /^\/api\/run$/, async (req) => {
  const body = await readJson(req);
  if (!body.accountId) throw new Error("thiếu accountId");
  if (!body.opId) throw new Error("thiếu opId");
  return runOpLocked({ accountId: body.accountId, opId: body.opId, params: body.params || {}, source: "ui", mode: body.mode === "browser" ? "browser" : "server" });
});

route("POST", /^\/api\/run\/bulk$/, async (req) => {
  const body = await readJson(req);
  const { opId, params = {}, accountIds = [], stopOnError = false } = body;
  const results: { accountId: string; ok: boolean; status?: number; error: string | null; runId?: string }[] = [];
  for (const accountId of accountIds) {
    const rec = await runOpLocked({ accountId, opId, params, source: "ui", mode: body.mode === "browser" ? "browser" : "server" });
    results.push({ accountId, ok: rec.ok, status: rec.status, error: rec.error || null, runId: rec.id });
    if (!rec.ok && stopOnError) break;
  }
  return { total: results.length, ok: results.filter((r) => r.ok).length, results };
});

route("GET", /^\/api\/jobs$/, async () => listJobs());

route("POST", /^\/api\/jobs$/, async (req) => {
  const body = await readJson(req);
  return { status: 201, body: {
    ...createJob(body),
    effectiveOp: getOp(body.platform, body.opId, { customOps: getDb().customOps })?.label || body.opId,
  } };
});

route("PATCH", /^\/api\/jobs\/([\w-]+)$/, async (req, [jobId]) => {
  const body = await readJson(req);
  return updateJob(jobId, body);
});

route("DELETE", /^\/api\/jobs\/([\w-]+)$/, async (_req, [jobId]) => deleteJob(jobId));
route("POST", /^\/api\/jobs\/([\w-]+)\/run$/, async (_req, [jobId]) => runJobNow(jobId, { source: "ui" }));
