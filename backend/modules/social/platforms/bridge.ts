/**
 * Sổ việc chạy trong trình duyệt của app (gửi tin, quét, úp bài): ai giao, đang chạy, kết quả.
 * Phần chạy nằm ở social/browser-tasks.ts.
 */
import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { id, nowIso } from "../../../infrastructure/util.js";

const SCAN_ACTIONS = ["feed", "comments", "groups", "bump"];
// Giữ vài chục việc đã xong để còn tra "đã gửi cho ai, lúc nào, kết quả gì".
const KEEP_DONE = 30;

function bridgeState() {
  const db = getDb();
  db.bridge ||= { tasks: [] };
  db.bridge.tasks ||= [];
  return db.bridge;
}

const isLive = (t: { status: string }) => t.status === "pending" || t.status === "dispatched";

function add(task: Record<string, any>): Record<string, any> & { id: string } {
  const bridge = bridgeState();
  const full = { ...task, id: id("br"), status: "pending", createdAt: nowIso(), dispatchedAt: null, result: null };
  bridge.tasks = [...bridge.tasks.filter((t: { status: string }) => !isLive(t)).slice(-KEEP_DONE), ...bridge.tasks.filter(isLive), full];
  saveDb("bridge");
  return full;
}

/** Việc gửi tin: `ref` giữ id bản ghi outreach để cập nhật đúng dòng khi có kết quả. */
export function enqueueDmTask({ accountId = null as string | null, ref = null as string | null, userId, text, author = "" }: {
  accountId?: string | null;
  ref?: string | null;
  userId: string;
  text: string;
  author?: string;
}) {
  // `author` để đối chiếu tiêu đề hội thoại trước khi gõ.
  return add({ kind: "dm", platform: "facebook", accountId, opId: "send_dm", dm: { userId, text: String(text || ""), author: String(author || ""), ref } });
}

export function enqueueScanTask({ action, options = {}, accountId = null as string | null }: { action: string; options?: Record<string, any>; accountId?: string | null }) {
  if (!SCAN_ACTIONS.includes(action)) throw new Error("việc quét không hợp lệ");
  return add({ kind: "scan", platform: "facebook", accountId, opId: `scan_${action}`, action, options });
}

export function listScanTasks(limit = 20): Record<string, any>[] {
  return bridgeState().tasks.filter((t: { kind: string }) => t.kind === "scan").slice(-limit).reverse().map((t: Record<string, any>) => ({
    id: t.id, action: t.action, accountId: t.accountId, options: t.options, status: t.status,
    createdAt: t.createdAt, finishedAt: t.finishedAt || null, result: t.result,
  }));
}

export function liveTasks(): Record<string, any>[] {
  return bridgeState().tasks.filter(isLive).map((t: Record<string, any>) => ({ ...t }));
}

/** Đánh dấu đang chạy; trả null nếu việc không còn chờ (đã chạy hoặc đã huỷ). */
export function startTask(taskId: string) {
  const task = getTask(taskId);
  if (!task || task.status !== "pending") return null;
  task.status = "dispatched";
  task.dispatchedAt = nowIso();
  saveDb("bridge");
  return task;
}

export function completeTask(taskId: string, result: Record<string, any>) {
  const task = getTask(taskId);
  if (!task) return null;
  task.status = "done";
  task.result = result;
  task.finishedAt = nowIso();
  saveDb("bridge");
  log(result?.ok === false ? "warn" : "info", `Việc trình duyệt xong ${task.platform}/${task.opId || task.kind}`, { taskId, error: task.kind === "dm" ? null : result?.error ?? null });
  return task;
}

export function getTask(taskId: string) {
  return bridgeState().tasks.find((t: { id: string }) => t.id === taskId) || null;
}

export function bridgeStats() {
  const tasks = bridgeState().tasks;
  const pending = tasks.filter((t: { status: string }) => t.status === "pending").length;
  const dispatched = tasks.filter((t: { status: string }) => t.status === "dispatched").length;
  return { pending, dispatched, queued: pending + dispatched };
}
