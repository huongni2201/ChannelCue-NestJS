import { asError } from "../../../infrastructure/errors.js";
import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { id, nowIso, delay } from "../../../infrastructure/util.js";
import * as tasks from "./tasks.js";
import { getOp } from "../platforms/ops.js";
import { getAccount } from "../accounts/accounts.js";
import { runOp } from "./runner.js";

let schedulerTimer: boolean | null = null;
// Trạng thái "đang chạy" nằm ở job.status (lưu trong DB), không giữ trong RAM.

export function listJobs() {
  return getDb().jobs;
}

function getJob(jobId: string) {
  return getDb().jobs.find((j) => j.id === jobId) || null;
}

export function createJob({ name, platform, opId, accountIds, paramSets, schedule, stopOnError = false }: {
  name?: string;
  platform: string;
  opId: string;
  accountIds?: string[];
  paramSets?: Record<string, unknown>[];
  schedule?: Record<string, any>;
  stopOnError?: boolean;
}) {
  const d = getDb();
  const op = getOp(platform, opId, { customOps: d.customOps });
  if (!op) throw new Error(`không có op "${opId}" cho ${platform}`);
  if (!Array.isArray(accountIds) || !accountIds.length) throw new Error("cần chọn ít nhất 1 account");
  for (const accId of accountIds) {
    const acc = getAccount(accId);
    if (!acc) throw new Error(`account không tồn tại: ${accId}`);
    if (acc.platform !== platform) throw new Error(`account ${acc.label} không thuộc ${platform}`);
  }
  const job = {
    id: id("job"),
    name: String(name || `${op.label || opId} — ${nowIso()}`),
    platform,
    opId,
    accountIds: [...accountIds],
    paramSets: Array.isArray(paramSets) && paramSets.length ? paramSets : [{}],
    schedule: schedule || { type: "manual" },
    stopOnError,
    status: "idle",
    createdAt: nowIso(),
    lastRunAt: null,
    nextRunAt: null,
    runs: [],
  };
  d.jobs.push(job);
  saveDb();
  log("info", `Tạo job "${job.name}" (${platform}/${opId}, ${accountIds.length} account)`, { jobId: job.id });
  return job;
}

export function updateJob(jobId: string, patch: Record<string, unknown> = {}) {
  const job = getJob(jobId);
  if (!job) throw new Error("không tìm thấy job");
  for (const key of ["name", "accountIds", "paramSets", "schedule", "stopOnError"]) {
    if (patch[key] !== undefined) job[key] = patch[key];
  }
  saveDb();
  return job;
}

export function deleteJob(jobId: string) {
  const d = getDb();
  const idx = d.jobs.findIndex((j) => j.id === jobId);
  if (idx === -1) throw new Error("không tìm thấy job");
  const [removed] = d.jobs.splice(idx, 1);
  saveDb();
  return { id: removed.id };
}

/** Run all account × paramSet combinations sequentially. */
export async function runJob(jobId: string, { source = "manual" } = {}) {
  const job = getJob(jobId);
  if (!job) throw new Error("không tìm thấy job");
  if (job.status === "running") return { skipped: true, reason: "job đang chạy" };

  const d = getDb();
  job.status = "running";
  job.lastRunAt = nowIso();
  const summary: { jobId: string; at: string; total: number; ok: number; fail: number; results: Record<string, unknown>[]; error?: string } = { jobId, at: job.lastRunAt, total: 0, ok: 0, fail: 0, results: [] };
  saveDb();

  try {
    outer: for (const accountId of job.accountIds) {
      for (const params of job.paramSets) {
        summary.total += 1;
        // Lỗi của một tài khoản không được làm hỏng cả job (chạy lại là lặp các tài khoản đã xong).
        const rec: Awaited<ReturnType<typeof runOp>> | { ok: false; error: string; status?: number; statusText?: string; id?: string; accountLabel?: string } =
          await runOp({ accountId, opId: job.opId, params, source, jobId, mode: job.mode || "server" })
            .catch((caught) => ({ ok: false as const, error: asError(caught).message }));
        summary.results.push({
          accountId,
          accountLabel: rec.accountLabel || getAccount(accountId)?.label,
          ok: rec.ok,
          status: rec.status,
          error: rec.error || rec.statusText || null,
          runId: rec.id,
        });
        if (rec.ok) summary.ok += 1;
        else summary.fail += 1;
        if (!rec.ok && job.stopOnError) break outer;
        if (d.settings.runDelayMs > 0) await delay(Number(d.settings.runDelayMs));
      }
    }
  } catch (caught) {
    const err = asError(caught);
    summary.error = err.message;
    log("error", `Job "${job.name}" lỗi: ${err.message}`, { jobId });
  } finally {
    job.status = "idle";
    job.lastResult = { at: summary.at, total: summary.total, ok: summary.ok, fail: summary.fail };
    if (job.schedule?.type === "interval" && job.schedule.everySec >= 30) {
      job.nextRunAt = new Date(Date.now() + job.schedule.everySec * 1000).toISOString();
    }
    saveDb();
    log("info", `Job "${job.name}": ${summary.ok}/${summary.total} OK`, { jobId });
  }
  return summary;
}

/** Chạy tay từ giao diện: giữ khoá mọi tài khoản của job, giống lượt chạy qua hàng đợi. */
export async function runJobNow(jobId: string, opts: { source?: string } = {}) {
  const job = getJob(jobId);
  if (!job) throw new Error("không tìm thấy job");
  const got = await tasks.withAccountLock(job.accountIds, `Chạy job ${job.name}`, () => runJob(jobId, opts));
  return got.ok ? got.value : { skipped: true, reason: got.reason };
}

/** Minimal interval scheduler for jobs with schedule.type === "interval". */
export function startScheduler() {
  if (schedulerTimer) return;
  // Nhịp do src/queue/tasks.js giữ; đăng ký một lần là đủ.
  schedulerTimer = true;
  tasks.registerTicker("jobs", 5000, async () => {
    const d = getDb();
    const now = Date.now();
    for (const job of d.jobs) {
      if (job.schedule?.type !== "interval") continue;
      const everyMs = Math.max(30, Number(job.schedule.everySec || 0)) * 1000;
      const due = !job.nextRunAt || new Date(job.nextRunAt).getTime() <= now;
      if (!due || job.status === "running") continue;
      job.nextRunAt = new Date(now + everyMs).toISOString();
      saveDb();
      await tasks.enqueue({ kind: "job.run", what: `Chạy job ${job.name}`, createdBy: "schedule", refOf: job.id, dedupeKey: `job:${job.id}`, payload: { source: "scheduler" } })
        .catch((err) => log("error", `Scheduler ${job.name}: ${err.message}`));
    }
  });
}

export function stopScheduler() {
  tasks.unregisterTicker("jobs");
  schedulerTimer = null;
}

export function isJobRunning(jobId: string) {
  return getJob(jobId)?.status === "running";
}

/* --------------------- Nối job vào hàng đợi thống nhất --------------------- */

// Job tới hạn do ticker xếp vào hàng đợi bền; handler chạy nó.
tasks.registerTaskAccounts("job.run", (task) => getJob(task.refOf ?? "")?.accountIds ?? []);
tasks.registerHandler("job.run", async (task) => {
  if (!task.refOf) throw new Error("Thiếu jobId");
  // Lần nhận thứ hai nghĩa là lần trước đứt giữa chừng: chạy lại từ đầu sẽ lặp thao tác thật.
  if (task.attempts > 1) return { ok: false, error: "lượt trước bị đứt giữa chừng, không chạy lại — kiểm tra kết quả job", retryable: false };
  const s = await runJob(task.refOf, { source: String(task.payload?.source || "scheduler") });
  if ("skipped" in s) return { ok: true, result: { skipped: true, reason: s.reason } };
  return { ok: !s.error, error: s.error || null, retryable: false, result: { total: s.total, ok: s.ok, fail: s.fail } };
});
