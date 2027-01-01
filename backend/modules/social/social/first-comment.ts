import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { nowIso } from "../../../infrastructure/util.js";
import { startActivity } from "../../../infrastructure/activity.js";
import { checkAccount, recordAction, noteFailure } from "../accounts/guard.js";
import { registerHandler, type EnqueueInput } from "../queue/task-queue.js";
import { createComment, isPostLink } from "./browser.js";
import { fieldIdOf, runInField } from "../../../infrastructure/fields.js";

const MIN_DELAY_SEC = 30;
const MAX_DELAY_SEC = 600;
const DEFAULT_DELAY_SEC = 45;
const MAX_TEXT_LEN = 2000;

interface FirstComment {
  text: string;
  delaySec: number;
}

interface FirstCommentPayload {
  postId: string;
  targetKey: string;
  accountId: string;
  actAs: string;
  url: string;
  text: string;
}

interface FirstCommentDeps {
  comment: typeof createComment;
}

const defaultDeps: FirstCommentDeps = {
  comment: createComment,
};

/** Chuẩn hoá dữ liệu bình luận đầu; trả null khi trống. */
export function normalizeFirstComment(v: unknown): FirstComment | null {
  if (!v || typeof v !== "object") return null;
  const src = v as Record<string, unknown>;
  const text = String(src.text ?? "").trim();
  if (!text) return null;
  if (text.length > MAX_TEXT_LEN) {
    throw new Error(`bình luận đầu tối đa ${MAX_TEXT_LEN} ký tự`);
  }
  const rawDelay = src.delaySec;
  const parsed =
    rawDelay === undefined || rawDelay === null || rawDelay === ""
      ? DEFAULT_DELAY_SEC
      : Number(rawDelay);
  const delaySec = Number.isFinite(parsed)
    ? Math.min(MAX_DELAY_SEC, Math.max(MIN_DELAY_SEC, Math.round(parsed)))
    : DEFAULT_DELAY_SEC;
  return { text, delaySec };
}

/** Tạo đầu vào xếp hàng đợi bình luận đầu sau khi đăng bài thành công có URL. */
export function firstCommentTask(
  post: { id: string; kind?: string; firstComment?: FirstComment | null },
  target: { accountId: string; type: string; targetId: string; actAs?: string },
  result: { status: string; url?: string },
  now = Date.now(),
): EnqueueInput | null {
  if (post?.kind === "comment") return null;
  const fc = normalizeFirstComment(post?.firstComment);
  if (!fc) return null;
  if (result?.status !== "ok") return null;
  const url = String(result?.url || "").trim();
  if (!isPostLink(url)) return null;

  const targetKey = `${target.accountId}:${target.type}:${target.targetId}`;
  const actAs = String((target.type === "page" ? target.targetId : target.actAs) || "");
  const notBefore = new Date(now + fc.delaySec * 1000).toISOString();

  return {
    kind: "post.first-comment",
    what: `Bình luận đầu cho bài ${post.id}`,
    createdBy: "schedule",
    accountId: target.accountId,
    platform: "facebook",
    refOf: post.id,
    dedupeKey: `first:${post.id}:${targetKey}:${url}`,
    notBefore,
    // Bình luận công khai: lỗi giữa chừng có thể đã gửi, thử lại là thành hai bình luận.
    maxAttempts: 1,
    payload: {
      postId: post.id,
      targetKey,
      accountId: target.accountId,
      actAs,
      url,
      text: fc.text,
    },
  };
}

const DEFER_MS = 30 * 60_000, DEFER_FOR_MS = 24 * 3_600_000;

/** Đăng bình luận đầu vào bài vừa đăng, qua hạn mức an toàn và lưu kết quả lên bài. */
export async function runFirstComment(
  payload: FirstCommentPayload,
  deps: FirstCommentDeps = defaultDeps,
  queuedAt = nowIso(),
): Promise<{ ok: boolean }> {
  const d = getDb();
  const account = (d.accounts || []).find((a: { id: string }) => a.id === payload.accountId);
  if (!account) {
    throw Object.assign(new Error("không tìm thấy tài khoản"), { retryable: false });
  }
  // Lần đăng có đúng link này, kể cả bản đã cất khi bài được sửa: bài đó vẫn sống trên Facebook.
  const entry = () => {
    const p = getDb().posts?.find((p: { id: string }) => p.id === payload.postId);
    return [p?.results?.[payload.targetKey], p?.stash?.results?.[payload.targetKey]].find((r) => r?.url === payload.url);
  };
  const saveResult = (status: string, error?: string) => {
    const result = entry();
    if (!result) return;
    result.firstComment = {
      status,
      at: nowIso(),
      ...(error ? { error } : {}),
    };
    saveDb();
  };

  try {
    checkAccount(payload.accountId, Date.now(), { kind: "comment" });
  } catch (err: any) {
    // Hết hạn mức: chưa gửi gì nên lùi lại thay vì bỏ, tối đa một ngày.
    const later = Boolean(err?.limit) && Date.now() - Date.parse(queuedAt) < DEFER_FOR_MS;
    saveResult(err?.limit ? "skipped" : "failed", `${err?.message || String(err)}${later ? " — sẽ tự thử lại sau 30 phút" : ""}`);
    throw later ? Object.assign(err, { deferMs: DEFER_MS }) : err;
  }

  // Bài bị xoá (hoặc không còn giữ link này) thì thôi, không bình luận nữa.
  const wanted = () => !!entry();
  if (!wanted()) {
    log("info", `Bỏ bình luận đầu: bài ${payload.postId} đã xoá hoặc không còn link này`);
    return { ok: true };
  }

  const activity = startActivity("publish", { ref: payload.postId, title: "Bình luận đầu", total: 1 });
  activity.step("Đang bình luận vào bài vừa đăng", 1);
  try {
    // Việc này do hàng đợi gọi, không có request: lấy lĩnh vực từ bài để kiểm đúng Page.
    await runInField(fieldIdOf(getDb().posts?.find((p: { id: string }) => p.id === payload.postId)), () => deps.comment(account, payload.url, {
      text: payload.text,
      actAs: payload.actAs || "",
      headless: d.settings?.browserHeadless !== false,
      // Mở trình duyệt mất hàng chục giây: hỏi lại ngay trước khi gõ.
      beforeSend: () => { if (!wanted()) throw new Error("bài đã xoá hoặc đã đổi nên không bình luận"); },
    }));
  } catch (err: any) {
    noteFailure(payload.accountId, err, { url: payload.url, comment: true, kind: "comment" });   // bị chặn thì vẫn phải cho tài khoản nghỉ, kể cả khi bài đã xoá
    if (!wanted() && !err?.unsure) return { ok: true };
    const message = err?.message || String(err);
    saveResult("failed", err?.unsure ? `${message}. Bình luận có thể đã lên: mở bài kiểm tra.` : message);
    activity.fail(message);
    throw err;
  } finally {
    activity.end();
  }

  recordAction(payload.accountId, payload.url, { comment: true, kind: "comment" });
  saveResult("ok");
  log("info", `Đã bình luận đầu cho bài ${payload.postId}`);
  return { ok: true };
}

registerHandler("post.first-comment", (t) => runFirstComment(t.payload as unknown as FirstCommentPayload, defaultDeps, t.queuedAt));
