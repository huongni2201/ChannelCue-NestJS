/**
 * Browser bridge: run an operation inside the user's real browser tab
 * through the RevidAPI Social Chrome extension.
 *
 * Facebook / TikTok heavily bind requests to browser TLS fingerprint, IP and
 * page-injected tokens (fb_dtsg, lsd, X-Bogus, ...). Running the request from
 * the same tab that holds the session sidesteps all of that, and the extension
 * only needs a plain `fetch(..., {credentials:'include'})`.
 *
 * Flow:
 *   1. Dashboard renders the request (URL/headers/body) from the op manifest.
 *   2. Task is queued; the extension polls GET /api/bridge/next.
 *   3. Content script executes it in-page, posts POST /api/bridge/result.
 *   4. Dashboard resolves the awaited task.
 */
import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { id, nowIso } from "../../../infrastructure/util.js";

const TASK_TTL_MS = 90_000;
// Gửi tin nhắn cần mở tab, chờ trang tải rồi gõ — lâu hơn một lệnh fetch nhiều.
// Giữ việc lâu hơn để người dùng kịp mở Chrome mà không mất việc đã xếp.
const DM_TTL_MS = 30 * 60_000;
// Việc quét do dashboard giao cho extension (quét nhóm, bình luận, lấy nhóm, úp bài):
// cũng chờ người dùng mở Chrome nên giữ lâu như tin nhắn.
const SCAN_TTL_MS = 30 * 60_000;
export const SCAN_ACTIONS = ["feed", "comments", "groups", "bump"];

function bridgeState() {
  const db = getDb();
  db.bridge ||= { tasks: [] };
  db.bridge.tasks ||= [];
  return db.bridge;
}

// Giữ lại vài chục việc đã xong gần nhất để còn tra được "đã gửi cho ai, lúc
// nào, kết quả gì". Trước đây prune() xoá luôn cả việc đã xong nên mất dấu vết.
const KEEP_DONE = 30;

function prune() {
  const bridge = bridgeState();
  const now = Date.now();
  const live = bridge.tasks.filter((t: { status: string; createdAt: string; kind: string }) => {
    if (t.status !== "pending" && t.status !== "dispatched") return false;
    const ts = Date.parse(t.createdAt) || 0;
    return ts >= now - (t.kind === "dm" ? DM_TTL_MS : t.kind === "scan" ? SCAN_TTL_MS : TASK_TTL_MS);
  });
  const done = bridge.tasks
    .filter((t: { status: string }) => t.status === "done" || t.status === "failed")
    .slice(-KEEP_DONE);
  bridge.tasks = [...done, ...live];
}

export function enqueueBrowserTask({ account, op, params, request, kind = "run" }: {
  account: Record<string, any>;
  op: Record<string, any>;
  params: Record<string, any>;
  request: Record<string, any>;
  kind?: string;
}) {
  const bridge = bridgeState();
  prune();
  const task = {
    id: id("br"),
    kind,
    platform: account.platform,
    accountId: account.id,
    accountLabel: account.label,
    opId: op?.id || null,
    request,
    params,
    status: "pending",
    createdAt: nowIso(),
    dispatchedAt: null,
    result: null,
  };
  bridge.tasks.push(task);
  saveDb("bridge");
  return task;
}

/**
 * Xếp một việc GỬI TIN NHẮN RIÊNG vào hàng đợi bridge.
 *
 * Khác `run`: không có HTTP request để content script tự chạy, mà extension
 * phải tự mở đúng hội thoại Messenger rồi gõ/gửi. Vì vậy payload nằm ở `dm`,
 * còn `ref` giữ id bản ghi nghiệp vụ (outreach) để khi có kết quả trả về thì
 * server cập nhật đúng dòng — không cần extension biết gì về nghiệp vụ.
 */
export function enqueueDmTask({ platform = "facebook", accountId = null as string | null, accountLabel = "", ref = null, userId, threadId, text, author = "" }: {
  platform?: string;
  accountId?: string | null;
  accountLabel?: string;
  ref?: string | null | null;
  userId?: string;
  threadId?: string | null;
  text: string;
  author?: string;
}) {
  const bridge = bridgeState();
  prune();
  const task = {
    id: id("br"),
    kind: "dm",
    platform,
    accountId,
    accountLabel,
    opId: "send_dm",
    request: null,
    params: null,
    dm: {
      userId: userId || threadId || null,
      threadId: threadId || null,
      text: String(text || ""),
      // Tên khách: extension dùng để xác minh đang đúng hội thoại trước khi gõ.
      author: String(author || ""),
      ref,
    },
    status: "pending",
    createdAt: nowIso(),
    dispatchedAt: null,
    result: null,
  };
  bridge.tasks.push(task);
  saveDb("bridge");
  return task;
}

export function enqueueScanTask({ action, options = {}, accountId = null as string | null, accountLabel = "" }: { action: string; options?: Record<string, any>; accountId?: string | null; accountLabel?: string }) {
  if (!SCAN_ACTIONS.includes(action)) throw new Error("việc quét không hợp lệ");
  const bridge = bridgeState();
  prune();
  const task = {
    id: id("br"), kind: "scan", platform: "facebook", accountId, accountLabel,
    opId: `scan_${action}`, action, options, request: null, params: null,
    status: "pending", createdAt: nowIso(), dispatchedAt: null, result: null,
  };
  bridge.tasks.push(task);
  saveDb("bridge");
  return task;
}

export function listScanTasks(limit = 20) {
  prune();
  return bridgeState().tasks.filter((t: { kind: string }) => t.kind === "scan").slice(-limit).reverse().map((t: Record<string, any>) => ({
    id: t.id, action: t.action, accountId: t.accountId, options: t.options, status: t.status,
    createdAt: t.createdAt, finishedAt: t.finishedAt || null, result: t.result,
  }));
}

export function takeNextTask(platform: string | undefined, kind: string | null = null) {
  const bridge = bridgeState();
  prune();
  const task = bridge.tasks.find(
    (t: { status: string; platform: string; kind: string }) =>
      t.status === "pending" &&
      (!platform || t.platform === platform) &&
      // Extension đời cũ hỏi theo platform, không có kind: không giao việc quét cho nó.
      (kind ? t.kind === kind : t.kind !== "scan"),
  );
  if (!task) return null;
  task.status = "dispatched";
  task.dispatchedAt = nowIso();
  saveDb("bridge");
  return task;
}

export function completeTask(taskId: string, result: Record<string, any>) {
  const bridge = bridgeState();
  const task = bridge.tasks.find((t: { id: string }) => t.id === taskId);
  if (!task) return null;
  task.status = "done";
  task.result = result;
  task.finishedAt = nowIso();
  saveDb("bridge");
  log(result?.ok === false ? "warn" : "info", `Browser bridge xong ${task.platform}/${task.opId || task.kind}`, {
    taskId,
    status: result?.status ?? null,
  });
  return task;
}

export function getTask(taskId: string) {
  return bridgeState().tasks.find((t: { id: string }) => t.id === taskId) || null;
}

/** Wait for a task to be completed, polling in-process state. */
export async function waitForTask(taskId: string, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  let task: Record<string, any> | null = null;
  while (Date.now() < deadline) {
    task = getTask(taskId);
    if (task && task.status === "done") return task;
    await new Promise((r) => setTimeout(r, 250));
  }
  // Mark timed out so it is not executed later on a stale page.
  task = getTask(taskId);
  if (task) {
    task.status = "done";
    task.result = {
      ok: false,
      error: `Không có phản hồi từ extension sau ${Math.round(timeoutMs / 1000)}s. Mở trình duyệt có đăng nhập ${task.platform} và bật extension.`,
    };
    saveDb("bridge");
  }
  return task;
}

export function bridgeStats() {
  const bridge = bridgeState();
  prune();
  return {
    pending: bridge.tasks.filter((t: { status: string }) => t.status === "pending").length,
    dispatched: bridge.tasks.filter((t: { status: string }) => t.status === "dispatched").length,
    queued: bridge.tasks.filter((t: { status: string }) => t.status === "pending" || t.status === "dispatched").length,
    lastSeenAt: bridge.lastSeenAt || null,
  };
}

/* --------------------------- extension còn sống? --------------------------- */

// Extension hỏi việc mỗi vài giây. Nếu quá STALE_MS không thấy hỏi thì coi như
// đã tắt — nhờ vậy UI biết được "extension chưa kết nối" mà không cần thêm API.
const STALE_MS = 25_000;

/**
 * Ghi nhận extension vừa gọi `GET /api/bridge/next`.
 * `platform` có thể là "facebook"/"tiktok"/"zalo" hoặc null khi chỉ hỏi việc DM.
 */
export function touch(platform: string | null = null) {
  const bridge = bridgeState();
  bridge.lastSeenAt = nowIso();
  if (platform) {
    bridge.seen ??= {};
    bridge.seen[platform] = bridge.lastSeenAt;
  }
  saveDb("bridge");
  return bridge.lastSeenAt;
}

/** Trạng thái kết nối để UI/API trả về. */
export function connection(platform = null) {
  const bridge = bridgeState();
  const at = platform ? bridge.seen?.[platform] || null : bridge.lastSeenAt || null;
  const ageMs = at ? Date.now() - Date.parse(at) : Infinity;
  return {
    connected: ageMs <= STALE_MS,
    lastSeenAt: at || null,
    ageSec: Number.isFinite(ageMs) ? Math.round(ageMs / 1000) : null,
    staleAfterSec: Math.round(STALE_MS / 1000),
    platforms: bridge.seen || {},
  };
}