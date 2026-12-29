import type { FbScope, Media, PostFormat, Target } from "../post-model";

export type SaveMode = "draft" | "now" | "sched";
interface Draft {
  scope: FbScope;
  format: PostFormat;
  aiRewrite: boolean;
  link: string;
  background: number;
  content: string;
  media: Media[];
  postUrl: string;
  firstCommentText: string;
  firstCommentDelay: string;
  targets: Target[];
  category: string;
  evergreen: boolean;
  at: string;
}

export function postRequest(draft: Draft, mode: SaveMode, now = new Date()) {
  const { scope, format, aiRewrite, link, background, content, media, postUrl,
    firstCommentText, firstCommentDelay, targets, category, evergreen, at } = draft;
  const comment = scope === "comment";
  const scheduled = mode === "now" ? now : at ? new Date(at) : null;
  if (scheduled && !Number.isFinite(scheduled.getTime())) throw new Error("Thời gian đăng không hợp lệ");
  if (mode === "sched") {
    if (!scheduled) throw new Error("Chọn thời gian đăng trước");
    if (scheduled <= now) throw new Error("Thời gian đăng đã qua");
  }
  const text = firstCommentText.trim();
  return {
    kind: comment ? "comment" : "post",
    aiRewrite: scope === "group" && aiRewrite,
    format: comment ? "status" : format,
    link, content, postUrl, targets,
    background: !comment && format === "background" ? background : 0,
    media: comment || ["status", "link", "background"].includes(format) ? [] : media,
    firstComment: comment || !text ? null : { text, delaySec: Number(firstCommentDelay) || 60 },
    category: comment ? "" : category,
    evergreen: !comment && evergreen,
    scheduledAt: scheduled?.toISOString() ?? null,
    status: mode === "draft" ? "draft" : "scheduled",
  };
}

type Published = { content: string; format: string; link?: string; background?: number; postUrl?: string; media?: Media[] };
const published = (p: Published) => JSON.stringify([p.content.trim(), p.format, p.format === "link" ? p.link : "", p.background || 0, p.postUrl || "", (p.media ?? []).map((m) => m.url || m.dataUrl)]);
/** Thứ hiện trên Facebook có đổi không: backend đăng lại bài từ đầu khi có. */
export const publishedChanged = (before: Published, after: Published) => published(before) !== published(after);

type Retried = Published & { aiRewrite?: boolean; targets?: Record<string, any>[]; firstComment?: { text?: string; delaySec?: number } | null };
const firstComment = (p: Retried) => (p.firstComment?.text ? `${p.firstComment.delaySec || 60} ${p.firstComment.text}` : "");
const destinations = (p: Retried) => JSON.stringify((p.targets ?? []).map((t) => [t.accountId, t.type, t.targetId, t.actAs || ""].join(":")).sort());
/** "Thử lại" đăng bản đã lưu trên máy chủ: form đang khác bản đó thì phải lưu trước. */
export const unsavedForRetry = (saved: Retried, form: Retried) => publishedChanged(saved, form)
  || !!saved.aiRewrite !== !!form.aiRewrite
  || destinations(saved) !== destinations(form) || firstComment(saved) !== firstComment(form);

const minute = (at?: string | null) => (at ? Math.floor(Date.parse(at) / 60_000) : 0);
/** Form khác bản trên máy chủ thì phải giữ nháp, kể cả khi chỉ đổi giờ, nơi đăng, màu nền hay chủ đề. */
export function unsavedDraft(saved: Retried & { scheduledAt?: string | null; category?: string; evergreen?: boolean }, form: Draft) {
  let body: ReturnType<typeof postRequest>;
  try { body = postRequest(form, "draft"); } catch { return true; }   // giờ đang gõ dở
  return unsavedForRetry(saved, body)
    || form.link !== (saved.link || "") || form.media.length !== (saved.media ?? []).length
    || minute(saved.scheduledAt) !== minute(body.scheduledAt)
    || (saved.category || "") !== body.category || !!saved.evergreen !== body.evergreen;
}

export const DEFAULT_BEST_HOURS = [11, 19, 21];

export function nextBestSlot(hours: number[], now: Date): Date {
  const sorted = [...new Set(hours.filter((h) => Number.isInteger(h) && h >= 0 && h <= 23))].sort((a, b) => a - b);
  const list = sorted.length ? sorted : DEFAULT_BEST_HOURS;
  const minMs = now.getTime() + 15 * 60_000;
  for (let dayOffset = 0; dayOffset <= 2; dayOffset++) {
    for (const h of list) {
      const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, h, 0, 0, 0);
      if (candidate.getTime() >= minMs) return candidate;
    }
  }
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, list[0], 0, 0, 0);
}
