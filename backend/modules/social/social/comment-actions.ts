import { claimSend } from "./send-lock.js";
import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { nowIso } from "../../../infrastructure/util.js";
import { checkAccount, recordAction, noteFailure, isBlockError } from "../accounts/guard.js";
import { enqueue, registerHandler, type Task } from "../queue/task-queue.js";
import { hideComment, privateReplyComment, replyToComment } from "./browser.js";
import { listRules, matchRule, type CommentAction, type CommentItem } from "./comment-rules.js";
import { ingestLeads } from "./leads.js";
import { underOtherFieldPost } from "./customer-care.js";

const LOG_KEEP_MS = 3 * 86400_000;
const DELAY_MIN_MS = 20_000;
const DELAY_SPAN_MS = 70_000;

type StepResult = {
  step: "hide" | "reply" | "dm";
  status: "ok" | "dry" | "skipped" | "failed";
  error?: string;
  shot?: string;
};

interface ActionDeps {
  hide: typeof hideComment;
  reply: typeof replyToComment;
  dm: typeof privateReplyComment;
}

type CommentActionPayload = {
  itemId: string;
  ruleId: string;
  accountId: string;
  actAs: string;
} & CommentAction;

const defaultDeps: ActionDeps = {
  hide: hideComment,
  reply: replyToComment,
  dm: privateReplyComment,
};

/** So khớp một bình luận mới với luật đang bật và xếp việc `comment.auto` vào hàng đợi. */
export async function planCommentAction(item: CommentItem): Promise<Task | null> {
  const d = getDb();
  const rules = listRules();
  const recent = Array.isArray(d.commentAutoLog) ? d.commentAutoLog : [];
  const action = matchRule(rules, item, recent);
  if (!action) return null;

  const rule = rules.find((r) => r.id === action.ruleId);
  const itemId =
    (item as CommentItem & { id?: string }).id ||
    (d.inbox || []).find((x: { key?: string; id?: string }) => x.key === item.key)?.id ||
    item.key;
  const notBefore = new Date(Date.now() + DELAY_MIN_MS + Math.random() * DELAY_SPAN_MS).toISOString();

  const task = await enqueue({
    kind: "comment.auto",
    what: `Tự xử lý bình luận của ${item.author || "khách"}`,
    createdBy: "schedule",
    accountId: item.accountId,
    platform: "facebook",
    payload: {
      itemId,
      accountId: item.accountId,
      actAs: rule?.actAs || "",
      ...action,
    },
    dedupeKey: `comment.auto:${item.key}`,
    notBefore,
    maxAttempts: 1,
  });
  const entry = (d.inbox || []).find((x: { id?: string; key?: string }) => x.id === itemId || x.key === item.key);
  if (entry) { entry.autoTaskAt = nowIso(); saveDb(); }
  return task;
}

/** Chạy lần lượt các bước hide → reply → dm theo hạn mức an toàn và lưu kết quả lên mục hộp thư. */
export async function runCommentAction(
  payload: CommentActionPayload,
  deps: ActionDeps = defaultDeps,
): Promise<StepResult[]> {
  const d = getDb();
  const account = (d.accounts || []).find((a: { id: string }) => a.id === payload.accountId);
  if (!account) throw new Error("không tìm thấy tài khoản");
  const item = (d.inbox || []).find(
    (x: { id?: string; key?: string }) => x.id === payload.itemId || x.key === payload.itemId,
  );
  if (!item) throw new Error("không tìm thấy bình luận trong hộp thư");
  // Việc nằm chờ trong hàng đợi: luật có thể đã bị xoá, tắt hay chuyển về chạy thử.
  const rule = listRules().find((r) => r.id === payload.ruleId);
  if (!rule?.active) {
    log("info", `Bỏ việc tự xử lý bình luận ${item.id}: luật đã xoá hoặc đã tắt`);
    return [];
  }
  const dryRun = Boolean(payload.dryRun) || rule.mode !== "live";

  const commentUrl = item.url || item.postUrl || "";
  const opts = { actAs: payload.actAs || "", dryRun, headless: true };

  type PlannedStep = {
    step: "hide" | "reply" | "dm";
    checkOpts: { kind: string; hourly?: number; daily?: number };
    kind: string;
    run: () => Promise<{ ok: boolean; dryRun?: boolean; shot?: string }>;
  };

  // Luật chạy ở mặc định: dưới bài app đăng cho lĩnh vực khác thì chỉ ẩn, không trả lời hay nhắn riêng.
  const otherField = underOtherFieldPost(item.postUrl || item.url || "");
  const plan: PlannedStep[] = [];
  if (payload.hide) {
    plan.push({
      step: "hide",
      checkOpts: { kind: "hide", hourly: 30, daily: 200 },
      kind: "hide",
      run: () => deps.hide(account, commentUrl, opts),
    });
  }
  if (!otherField && String(payload.reply || "").trim() && item.status !== "replied") {
    plan.push({
      step: "reply",
      checkOpts: { kind: "comment" },
      kind: "comment",
      // Người có thể vừa duyệt trong lúc bước ẩn đang chạy.
      run: async () => {
        const release = item.status === "replied" ? null : claimSend(item.id);
        if (!release) return { ok: false, error: "tin đã được trả lời hoặc đang gửi" };
        try { return await deps.reply(account, commentUrl, payload.reply, opts); }
        finally { release(); }
      },
    });
  }
  if (!otherField && String(payload.dm || "").trim()) {
    plan.push({
      step: "dm",
      checkOpts: { kind: "dm" },
      kind: "dm",
      run: () => deps.dm(account, commentUrl, payload.dm, opts),
    });
  }

  const steps: StepResult[] = [];
  // Lưu sau từng bước: việc không chạy lại, nên đứt giữa chừng thì hộp thư vẫn phải cho thấy bước nào đã xong.
  const keep = () => {
    item.auto = { ruleId: payload.ruleId, steps, at: nowIso() };
    if (steps.some((s) => s.step === "reply" && s.status === "ok")) item.status = "replied";
    saveDb();
  };
  for (const s of plan) {
    if (steps.length) keep();
    try {
      checkAccount(payload.accountId, Date.now(), s.checkOpts);
    } catch (err: any) {
      if (err?.limit) {
        steps.push({ step: s.step, status: "skipped", error: err.message });
        continue;
      }
      throw err;
    }
    try {
      const res = await s.run();
      if (res?.ok === false) {
        steps.push({ step: s.step, status: "failed", error: (res as { error?: string }).error || "chưa gửi được" });
        continue;
      }
      if (!dryRun) recordAction(payload.accountId, commentUrl, { kind: s.kind });
      steps.push({
        step: s.step,
        status: dryRun ? "dry" : "ok",
        ...(res?.shot ? { shot: res.shot } : {}),
      });
    } catch (err: any) {
      noteFailure(payload.accountId, err, { url: commentUrl, kind: s.kind });
      steps.push({
        step: s.step,
        status: "failed",
        error: err?.message || String(err),
        ...(err?.shot ? { shot: err.shot } : {}),
      });
      if (isBlockError(err)) break;
    }
  }

  keep();
  const at = nowIso();
  d.commentAutoLog ||= [];
  const cutoff = Date.now() - LOG_KEEP_MS;
  // Chạy thử không ghi nhật ký chống trùng, để khi bật chạy thật vẫn xử lý các bình luận đó.
  if (!dryRun) {
    d.commentAutoLog.push({
      ruleId: payload.ruleId,
      author: item.author || "",
      postUrl: item.postUrl || item.url || "",
      at,
    });
  }
  d.commentAutoLog = d.commentAutoLog.filter((x: { at?: string }) => {
    const t = Date.parse(x?.at || "");
    return Number.isFinite(t) && t >= cutoff;
  });
  saveDb();

  if (Array.isArray(payload.phones) && payload.phones.length > 0) {
    ingestLeads({
      source: "comment-rule",
      leads: [{
        accountId: payload.accountId,
        author: item.author || "",
        text: item.text || "",
        phones: payload.phones,
        postUrl: item.url || item.postUrl || "",
        inComments: true,
      }],
    });
  }

  log("info", `Tự xử lý bình luận ${item.id}: ${steps.map((s) => `${s.step}=${s.status}`).join(", ")}`);
  return steps;
}

registerHandler("comment.auto", (t) => runCommentAction(t.payload as unknown as CommentActionPayload));
