import { asError } from "../../../infrastructure/errors.js";
import { shotPath } from "../../../infrastructure/media.js";
import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { nowIso } from "../../../infrastructure/util.js";
import { startActivity } from "../../../infrastructure/activity.js";
import * as tasks from "../queue/tasks.js";
import { createPost as browserPost, createReel, createStory, createComment, jitter } from "./browser.js";
import { automationBlock, checkAccount, recordAction, noteFailure } from "../accounts/guard.js";
import { rewritePost } from "./post-rewrite.js";
import { postText } from "./post-text.js";
import { firstCommentTask } from "./first-comment.js";
import { assertImagesReady } from "./posts.js";
import { fieldIdOf, runInField } from "../../../infrastructure/fields.js";
import { targetsProblem } from "./page-fields.js";
import type { QueueItem } from "../../../../shared/publish-queue.js";

/** Phần chạm trình duyệt, tách ra để test thay bằng hàm giả (không bao giờ mở Facebook thật). */
export const io = { createPost: browserPost, createReel, createStory, createComment, jitter };

/**
 * Publishes due posts. One browser job at a time (FB dislikes parallel sessions
 * on one account), random gap between targets. Each target keeps its own result
 * so a failed group can be retried without re-posting to the others.
 *
 * results[tKey] = { status: "ok"|"pending"|"failed"|"running", at, error?, url?, shot? }
 * post.status: scheduled → publishing → published | partial | failed
 */
const TICK_MS = 30_000;
const DEFAULT_MAX_CONCURRENT_BROWSERS = 4;
const GROUP_JITTER_MIN_MS = 30_000;
const GROUP_JITTER_MAX_MS = 60_000;

function safeDb() {
  try { return getDb(); } catch { return null; }
}

export function maxConcurrentBrowsers() {
  const n = Number(safeDb()?.settings?.maxConcurrentBrowsers);
  return Number.isFinite(n) && n >= 1 ? Math.min(10, Math.floor(n)) : DEFAULT_MAX_CONCURRENT_BROWSERS;
}

type PostTarget = { accountId: string; type: string; targetId: string; targetName?: string; actAs?: string };
type TargetResult = {
  status: "running" | "ok" | "pending" | "failed" | "skipped";
  at: string;
  url?: string;
  error?: string;
  shot?: string;
  /** Bị ngắt hoặc lỗi sau khi đã bấm Đăng, chưa rõ đã lên chưa: chỉ đăng lại khi người dùng bấm. */
  unsure?: boolean;
  firstComment?: { status: string; at: string; error?: string };
};
type ScheduledPost = {
  rewriteNote?: string;
  id: string;
  kind: string;
  status: string;
  format: string;
  content: string;
  media: { type?: string; name?: string; dataUrl?: string; url?: string }[];
  background?: number;
  postUrl: string;
  link?: string;
  targets: PostTarget[];
  results?: Record<string, TargetResult>;
  aiRewrite?: boolean;
  rewrites?: Record<string, Parameters<typeof postText>[0]>;
  recycledFrom?: string;
  firstComment?: { text: string; delaySec: number } | null;
  retryOnly?: boolean;
  retryAfter?: string;
  note?: string;
  scheduledAt?: string;
  publishedAt?: string;
  /** Dòng tổng kết đã ghi vào nhật ký lần trước. */
  loggedSummary?: string;
  fieldId?: string;
};

function findPost(postId: string | null): ScheduledPost | undefined {
  return safeDb()?.posts?.find((post: ScheduledPost) => post.id === postId);
}

const tKey = (t: PostTarget) => `${t.accountId}:${t.type}:${t.targetId}`;

function headless() {
  return getDb().settings.browserHeadless !== false;
}

async function publishTarget(post: ScheduledPost, t: PostTarget): Promise<{pending?: boolean; url?: string}> {
  // Chốt cuối: Page có thể đã chuyển lĩnh vực, hoặc bài được ghi bằng đường không qua `clean`.
  const wrongPage = targetsProblem([t], fieldIdOf(post));
  if (wrongPage) throw new Error(wrongPage);
  const account = getDb().accounts.find((a) => a.id === t.accountId);
  if (!account) throw new Error("tài khoản đã bị xoá");
  if (account.platform !== "facebook") throw new Error(`chưa hỗ trợ đăng lên ${account.platform}`);
  // Hạn mức an toàn dùng chung với chiến dịch / chăm khách / trợ lý AI.
  // Kiểm tra TRƯỚC khi mở trình duyệt để không tốn một phiên vô ích.
  checkAccount(account.id);
  const kind = post.kind === "comment" ? "comment" : "post";
  let r: {pending?: boolean; url?: string; ok?: boolean};
  try {
    if (post.kind === "comment") {
      r = await io.createComment(account, post.postUrl, { text: post.content, actAs: t.type === "page" ? t.targetId : t.actAs || "", headless: headless() });
    } else {
      if (t.type === "instagram") throw new Error("chưa hỗ trợ Instagram");
      const where = { type: t.type, targetId: t.targetId };
      if (post.format === "reel") r = await io.createReel(account, where, { text: post.content, media: post.media, headless: headless() });
      else if (post.format === "story") r = await io.createStory(account, where, { text: post.content, media: post.media, headless: headless() });
      else r = await io.createPost(account, { type: t.type, targetId: t.targetId, ...(t.actAs ? { actAs: t.actAs } : {}) },{ text: postText(post.aiRewrite ? post.rewrites?.[tKey(t)] : undefined, post.content, post.format), media: post.media, link: post.link, background: post.format === "background" ? post.background || 1 : 0, headless: headless() });
    }
  } catch (err) {
    // Facebook vừa chặn/checkpoint → cho tài khoản nghỉ 24 giờ.
    noteFailure(account.id, err, { url: post.postUrl || `${t.type}:${t.targetId}`, comment: post.kind === "comment", kind });
    throw err;
  }
  // Ghi nhận lượt đã dùng (bài chờ duyệt thì chưa tính — chưa thực sự đăng).
  if (!r?.pending) {
    recordAction(account.id, r?.url || post.postUrl || `${t.type}:${t.targetId}`, { comment: post.kind === "comment", kind });
  }
  return r;
}

function markInterrupted(post: ScheduledPost) {
  for (const [k, r] of Object.entries(post.results ?? {})) {
    if (r.status !== "running") continue;
    post.results![k] = { status: "failed", at: nowIso(), unsure: true, error: "App tắt giữa lúc đăng, chưa rõ đã lên chưa. Kiểm tra trên Facebook rồi bấm đăng lại." };
    const t = post.targets.find((x) => tKey(x) === k);
    const comment = post.kind === "comment";
    if (t) recordAction(t.accountId, post.postUrl || `${t.type}:${t.targetId}`, { comment, kind: comment ? "comment" : "post" });
  }
}

/** Nơi một lượt đăng sẽ đi qua: mỗi nơi một lần, bỏ nơi chưa rõ kết quả và (khi đăng nốt) nơi đã xong. */
function pendingTargets(post: ScheduledPost, onlyFailed: boolean) {
  const results = post.results ?? {};
  // post.retryOnly: bài bị ngắt giữa chừng, việc cũ trong hàng đợi vẫn mang onlyFailed=false.
  const skipDone = onlyFailed || post.retryOnly;
  // Bài lưu từ trước có thể lặp đích: mỗi nơi chỉ đăng một lần.
  return [...new Map(post.targets.map((t) => [tKey(t), t])).values()].filter((t) => !results[tKey(t)]?.unsure && (!skipDone || !["ok", "pending"].includes(results[tKey(t)]?.status)));
}

/** Nơi chưa tới lượt của bài đang đăng (không tính nơi đang đăng). Tắt app thì lượt sau tính lại từ results. */
const remaining = new Map<string, PostTarget[]>();

/** Tên ngắn của bài, để dòng nhật ký nào cũng biết đang nói về bài nào. */
function logName(post: ScheduledPost) {
  const text = (post.content || "").replace(/\s+/g, " ").trim();
  const name = text.length > 30 ? `${text.slice(0, 30).trimEnd()}…` : text || "(bài chỉ có ảnh)";
  return `${post.kind === "comment" ? "Bình luận " : ""}«${name}»`;
}

function canAct(accountId: string) {
  if (automationBlock(accountId)) return false;
  try { checkAccount(accountId); return true; } catch { return false; }
}

/** Dòng cuối mỗi lượt. Lượt thử lại không nơi nào chạy được, số liệu y như lần trước thì không ghi nữa. */
function logSummary(post: ScheduledPost, keys: string[], label: string, started: boolean) {
  const all = keys.map((k) => post.results?.[k]);
  const count = (status?: string) => all.filter((r) => r?.status === status).length;
  const why = [...new Set(all.filter((r) => r?.status === "skipped").map((r) => r!.error))].join("; ");
  const parts = ([["ok", "đã đăng"], ["pending", "chờ duyệt"], ["failed", "lỗi"], ["skipped", why ? `hoãn (${why})` : "hoãn"], [undefined, "chưa đăng"]] as const)
    .filter(([status]) => count(status)).map(([status, text]) => `${count(status)} ${text}`);
  const line = `■ ${logName(post)} ${label}: ${parts.join(", ")}`;
  if (!started && line === post.loggedSummary) return;
  post.loggedSummary = line;
  log(count("failed") || count("skipped") ? "warn" : "info", line, { ref: post.id });
}

/** Run one post. `onlyFailed` = retry targets that didn't succeed. */
export async function publishPost(postId: string, { onlyFailed = false } = {}) {
  const post = findPost(postId);
  if (!post) throw new Error("không tìm thấy bài viết");
  // Hàng đợi có thể thừa hưởng lĩnh vực của request đã đánh thức nó: viết lại bằng AI phải theo lĩnh vực của bài.
  return runInField(fieldIdOf(post), () => publishInField(post, onlyFailed));
}

async function publishInField(post: ScheduledPost, onlyFailed: boolean) {
  markInterrupted(post);
  const results = post.results ??= {};
  post.status = "publishing";
  saveDb();
  const todo = pendingTargets(post, onlyFailed);
  remaining.set(post.id, todo);
  const exhausted = new Map<string, string>();   // tài khoản đã chạm trần trong lượt này
  const name = logName(post);
  const keys = [...new Set(post.targets.map(tKey))];
  const started = todo.some((t) => canAct(t.accountId));
  const run = started ? startActivity("publish", { ref: post.id, title: name, total: keys.length }) : null;
  const meta = run?.meta ?? { ref: post.id };
  try {
    // Mỗi nhóm một bản viết lại bằng AI, xong hết mới bắt đầu đăng (chạy trong hàng đợi trình duyệt này).
    if (post.aiRewrite && post.kind !== "comment") {
      const rewriteKeys = (post.recycledFrom ? todo : todo.filter((t) => t.type === "group")).map(tKey);
      // Bước viết lại đếm theo số bản, không theo số nơi đăng.
      await rewritePost(post, rewriteKeys, (done, total) => run?.step(`Đang viết lại bằng AI ${done}/${total} bản, đã đăng`, 0));
    }
    if (started) log("info", `▶ ${name} bắt đầu đăng ${todo.length} nơi`, meta);
    for (const [i, t] of todo.entries()) {
      // Bị huỷ hoặc rút lại giữa chừng: dừng trước nơi kế tiếp.
      if (post.status !== "publishing") break;
      remaining.set(post.id, todo.slice(i + 1));
      const k = tKey(t);
      const where = `${name} ${keys.indexOf(k) + 1}/${keys.length} ${t.targetName || t.type}`;
      const full = exhausted.get(t.accountId);
      if (full) { results[k] = { status: "skipped", at: nowIso(), error: full }; continue; }
      results[k] = { status: "running", at: nowIso() };
      saveDb();
      run?.step(`Đang đăng: ${t.targetName || t.type}`, keys.indexOf(k) + 1);
      try {
        const r = await publishTarget(post, t);
        results[k] = { status: r.pending ? "pending" : "ok", at: nowIso(), url: r.url || "" };
        const fc = firstCommentTask(post, t, results[k]);
        if (!fc && !r.pending && post.kind !== "comment" && post.firstComment?.text) {
          results[k].firstComment = { status: "failed", at: nowIso(), error: "Không lấy được link bài vừa đăng nên chưa bình luận đầu. Mở bài rồi bình luận tay." };
        }
        if (fc) {
          await tasks.enqueue(fc).catch((e) => log("error", `Xếp bình luận đầu ${post.id}: ${e.message}`, meta));
        }
        log("info", r.pending ? `⏳ ${where}: chờ duyệt` : `✓ ${where}: đã đăng`, meta);
      } catch (caught) {
        const err = asError(caught);
        const skip = err.limit === true;
        if (skip) exhausted.set(t.accountId, err.message);
        results[k] = {
          status: skip ? "skipped" : "failed",
          at: nowIso(),
          error: err.unsure ? `${err.message}. Bài có thể đã lên: kiểm tra trên Facebook rồi bấm đăng lại.` : err.message,
          ...(err.unsure ? { unsure: true } : {}),
          shot: shotPath(err.shot),
        };
        // Nơi bị hoãn chỉ gộp vào dòng tổng kết.
        if (!skip) log("error", `✗ ${where}: ${err.message}${err.unsure ? " (có thể đã lên, kiểm tra trước khi đăng lại)" : ""}`, meta);
      }
      saveDb();
      // Nơi bị hoãn không mở trình duyệt nên không cần nghỉ.
      if (i < todo.length - 1 && results[k].status !== "skipped") {
        run?.step(`Nghỉ ${GROUP_JITTER_MIN_MS / 1000}–${GROUP_JITTER_MAX_MS / 1000} giây trước nơi kế tiếp`);
        await io.jitter(GROUP_JITTER_MIN_MS, GROUP_JITTER_MAX_MS);
      }
    }
  } finally {
    run?.end();
  }
  if (post.status !== "publishing") {
    if (Object.values(results).some((r) => r.status === "ok" || r.status === "pending")) post.retryOnly = true;
    logSummary(post, keys, "bị dừng", started);
    saveDb();
    return post;
  }
  const rs = post.targets.map((t) => results[tKey(t)]?.status);
  const good = rs.filter((s) => s === "ok" || s === "pending").length;
  const skipped = rs.filter((s) => s === "skipped").length;
  if (skipped > 0) {
    // Còn nơi bị hoãn vì hạn mức an toàn → đưa bài quay lại hàng chờ (chỉ đăng nốt phần chưa xong)
    // để tự động đăng tiếp khi tài khoản có lượt trở lại.
    post.status = "scheduled";
    post.retryOnly = true;
    post.scheduledAt ||= nowIso();
    post.note = good > 0
      ? `Đã đăng ${good}/${rs.length} nơi, tạm hoãn ${skipped} nơi do chạm hạn mức an toàn. Bài sẽ tự đăng tiếp khi có lượt.`
      : "Tạm hoãn: tài khoản đã chạm hạn mức an toàn trong giờ/ngày. Bài sẽ tự đăng lại khi có lượt.";
    post.retryAfter = new Date(Date.now() + 10 * 60_000).toISOString();
    logSummary(post, keys, "dừng lượt", started);
    saveDb();
    return post;
  }
  post.status = good === rs.length ? "published" : good ? "partial" : "failed";
  post.note = post.rewriteNote || "";
  delete post.retryAfter;
  delete post.retryOnly;
  post.publishedAt = nowIso();
  logSummary(post, keys, "xong", started);
  saveDb();
  return post;
}

type BrowserJob = { keys: string[]; locks: string[]; run: () => Promise<unknown>; blocked?: boolean };
const LOCK_RETRY_MS = 2000;
const waiting: BrowserJob[] = [];
const runningAccounts = new Set<string>();
let activeJobs = 0;

/** `held`: việc bền đã giữ khoá tài khoản từ lúc được nhận, không khoá lần nữa. */
function enqueue(run: BrowserJob["run"], accounts: string | string[] = [], held = false) {
  const ids = [accounts].flat();
  waiting.push({ run, keys: ids.length ? ids : ["__global__"], locks: held ? [] : ids });
  drain();
}

/** Giữ cùng khoá trong DB với hàng đợi bền trong lúc chạy. Đang bận thì trả việc về đầu hàng, thử lại sau. */
async function runLocked(job: BrowserJob) {
  if (!job.locks.length) return job.run();
  const got = await tasks.withAccountLock(job.locks, "việc chạy trong trình duyệt", job.run);
  if (got.ok) return;
  job.blocked = true;
  waiting.unshift(job);
  setTimeout(() => { job.blocked = false; drain(); }, LOCK_RETRY_MS);
}

function drain() {
  while (activeJobs < maxConcurrentBrowsers()) {
    const i = waiting.findIndex(job => !job.blocked && job.keys.every(key => !runningAccounts.has(key)));
    if (i < 0) return;
    const [job] = waiting.splice(i, 1);
    job.keys.forEach(key => runningAccounts.add(key));
    activeJobs++;
    Promise.resolve().then(() => runLocked(job))
      .catch(e => log("error", "Hàng chờ: " + e.message))
      .finally(() => {
        job.keys.forEach(key => runningAccounts.delete(key));
        activeJobs--;
        drain();
      });
  }
}

/**
 * Hàng đợi trình duyệt theo từng tài khoản (RAM, khoá tài khoản trong cc_account_locks):
 * - Cùng 1 tài khoản chạy tuần tự (tránh mở 2 phiên song song trên cùng 1 nick).
 * - Các tài khoản khác nhau chạy song song tối đa `settings.maxConcurrentBrowsers` (mặc định 4).
 * Ý định đăng bài bền vững nằm trong cc_tasks (loại post.publish).
 */
export const enqueueTask = (run: BrowserJob["run"], accounts?: string | string[]) => enqueue(run, accounts);

/** Xếp bài vào hàng đợi bền. Bài đã có việc đang sống thì không tạo thêm. */
export async function queuePost(postId: string, opts: { accountId?: string; onlyFailed?: boolean } = {}) {
  const post = findPost(postId);
  const accountId = opts?.accountId ?? post?.targets?.[0]?.accountId ?? null;
  await tasks.enqueue({
    kind: "post.publish",
    what: `Đăng bài ${postId}`,
    createdBy: "schedule",
    accountId,
    refOf: postId,
    dedupeKey: `post:${postId}`,
    payload: { onlyFailed: !!opts?.onlyFailed },
  });
  return { queued: true };
}

/** Người dùng đã rút bài lại: về nháp/chờ duyệt, hoặc hẹn sang giờ sau. */
function isHeld(post: ScheduledPost) {
  if (post.status === "draft" || post.status === "review") return true;
  return post.status === "scheduled" && Date.parse(post.scheduledAt ?? "") > Date.now();
}

/** "Đăng ngay" do người bấm: bài đang bị giữ thì thành tới hạn, để việc trong hàng đợi không bỏ qua nó. */
export async function publishNow(postId: string, opts: { onlyFailed?: boolean } = {}) {
  const post = findPost(postId);
  if (post) assertImagesReady(post);
  if (post && !post.targets?.length) throw new Error("bài này chỉ đăng tay, app không tự đăng");
  for (const r of Object.values(post?.results ?? {})) delete r.unsure; // người dùng đã bấm đăng lại
  if (post && isHeld(post)) {
    post.status = "scheduled";
    post.scheduledAt = nowIso();
    delete post.note;
    delete post.retryAfter;
    saveDb();
  }
  return queuePost(postId, opts);
}

function postAccounts(postId: string | null) {
  const post = findPost(postId);
  return (post?.targets ?? []).map((t) => t.accountId).filter(Boolean);
}

tasks.registerTaskAccounts("post.publish", task => postAccounts(task.refOf));

// Ý định đăng còn nằm ở bài: để nguyên "scheduled" thì nhịp sau xếp lại và đăng.
tasks.registerCancelHandler("post.publish", (task) => {
  const post = findPost(task.refOf);
  if (post?.status !== "scheduled" && post?.status !== "publishing") return;
  post.status = "draft";
  post.note = "Đã huỷ đăng, bài về nháp.";
  delete post.retryAfter;
  saveDb();
});

tasks.registerHandler("post.publish", (task) =>
  new Promise((resolve, reject) => {
    const accounts = task.accounts;
    enqueue(
      async () => {
        if (postAccounts(task.refOf).some((key: string) => !accounts.includes(key))) {
          reject(new Error("Danh sách tài khoản đã thay đổi, cần nhận lại việc"));
          return;
        }
        // Bị huỷ trong lúc chờ tới lượt (kể cả bài đăng lại đang ở "partial"/"failed").
        if ((await tasks.getTask(task.id))?.status === "cancelled") return resolve({ ok: true, result: { skipped: true } });
        // Kiểm lúc chạy chứ không lúc sửa: việc có thể đã đợi lâu, và bài bị đổi từ nhiều nơi.
        const current = findPost(task.refOf);
        if (current && isHeld(current)) {
          log("info", `Bỏ qua đăng bài ${current.id}: bài đã được sửa về ${current.status} trong lúc chờ`);
          return resolve({ ok: true, result: { status: current.status, skipped: true } });
        }
        return publishPost(task.refOf!, { onlyFailed: !!task.payload?.onlyFailed }).then(
          (post) => resolve({ ok: true, result: { status: post.status } }),
          (err) => {
            if (/không tìm thấy/.test(err.message)) err.retryable = false;
            reject(err);
          },
        );
      },
      accounts,
      true,
    );
  }),
);

export async function queueState() {
  const rows = await tasks.listTasks({ kind: "post.publish", status: ["queued", "blocked", "running"], limit: 500 });
  const ramWaiting = waiting.length;
  return {
    busy: activeJobs > 0 || rows.some((t) => t.status === "running"),
    active: activeJobs,
    maxConcurrent: maxConcurrentBrowsers(),
    waiting: ramWaiting + rows.filter((t) => t.status !== "running").length,
  };
}

/** Từng nơi đang chờ đăng: phần còn lại của bài đang đăng, bài đang xếp hàng và bài hẹn giờ. */
export async function queueItems(): Promise<QueueItem[]> {
  const live = await tasks.listTasks({ kind: "post.publish", status: ["queued", "blocked", "running"], limit: 500 });
  const tasked = new Map(live.map((t) => [t.refOf, !!t.payload?.onlyFailed]));
  const accounts = new Map(getDb().accounts.map((a) => [a.id, a.label || a.id]));
  const now = Date.now();
  const items: QueueItem[] = [];
  for (const post of (getDb().posts || []) as ScheduledPost[]) {
    if (post.status === "draft" || post.status === "review") continue;
    if (post.status !== "publishing" && post.status !== "scheduled" && !tasked.has(post.id)) continue;
    const limited = Date.parse(post.retryAfter ?? "") > now;
    const later = Date.parse(post.scheduledAt ?? "") > now;
    const state = post.status === "publishing" ? "queued" : limited ? "limited" : post.status === "scheduled" && later ? "scheduled" : "queued";
    const at = state === "limited" ? post.retryAfter! : state === "scheduled" ? post.scheduledAt! : "";
    const targets = post.status === "publishing" ? remaining.get(post.id) ?? [] : pendingTargets(post, !!tasked.get(post.id));
    for (const t of targets) {
      items.push({ postId: post.id, content: (post.content || "").slice(0, 120), account: accounts.get(t.accountId) ?? "", target: t.targetName || t.type, state, at });
    }
  }
  return items.sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
}

export async function tick(posts = getDb().posts || []) {
  const now = Date.now();
  for (const p of posts) {
    if (p.status !== "scheduled" || !p.scheduledAt) continue;
    if (Date.parse(p.scheduledAt) > now) continue;
    if (p.retryAfter && Date.parse(p.retryAfter) > now) continue; // đang chờ hạn mức hồi
    try {
      await queuePost(p.id, { onlyFailed: !!p.retryOnly });
    } catch (caught) {
      const err = asError(caught);
      log("error", `Xếp bài ${p.id} vào hàng đợi lỗi: ${err.message}`);
    }
  }
}

export function startPublisher() {
  // Anything stuck mid-publish after a restart goes back to the queue as retry.
  for (const p of getDb().posts || []) if (p.status === "publishing") { p.status = "scheduled"; p.retryOnly = true; markInterrupted(p); }
  saveDb();
  // Nhịp do src/queue/tasks.js giữ (một vòng lặp duy nhất cho cả app).
  tasks.registerTicker("publisher", TICK_MS, tick);
  // Đăng sớm một lượt để bài quá hạn không phải chờ hết nhịp đầu.
  setTimeout(tick, 3000);
}
