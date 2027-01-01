import fs from "node:fs";
import path from "node:path";
import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { MEDIA_DIR, storeDataUrl } from "../../../infrastructure/media.js";
import { asError } from "../../../infrastructure/errors.js";
import { currentFieldId, fieldIdOf } from "../../../infrastructure/fields.js";
import { id, nowIso } from "../../../infrastructure/util.js";
import { aiProblem } from "../ai/webchat/run.js";
import { normalizeFirstComment } from "./first-comment.js";
import { targetsProblem } from "./page-fields.js";
import { DEFAULT_FIELD_ID } from "../../../../shared/fields.js";
import { CHANNEL_LABELS, isContentType, mediaProblem, type ContentType, type ManualChannel, type ManualPost } from "../../../../shared/post-content.js";

/**
 * Scheduled posts and comments (the calendar's data).
 *
 * kind:    "post" (new post on a profile/group) | "comment" (reply on a post URL)
 * targets: [{ accountId, groupId?, groupName? }] — one entry per place to publish
 * status:  "draft" | "review" (AI soạn, chờ người duyệt) | "scheduled" | "published" | "failed"
 *
 * Publishing is done by publisher.js (real browser), which fills post.results.
 */
export interface Post {
  id: string;
  kind?: string;
  aiRewrite?: boolean;
  format?: string;
  link?: string;
  background?: number;
  content?: string;
  media?: { name: string; type: string; dataUrl: string; url?: string }[];
  targets?: { accountId: string; type?: string; targetId?: string; targetName?: string; picture?: string; groupId?: string; groupName?: string }[];
  /** Loại bài chủ chọn; bài cũ không có. */
  contentType?: ContentType;
  /** Kênh chủ tự đăng tay (TikTok, Instagram); `doneAt` có là đã đăng. */
  manual?: ManualPost[];
  postUrl?: string;
  scheduledAt?: string | null;
  publishedAt?: string;
  status: string;
  source?: string;
  category?: string;
  evergreen?: boolean;
  recycledFrom?: string;
  lastRecycledAt?: string;
  results?: Record<string, any>;
  /** Thiếu = lĩnh vực mặc định. */
  fieldId?: string;
  rewrites?: Record<string, any>;
  createdAt?: string;
  updatedAt?: string;
  [k: string]: any;
}

const KINDS = new Set(["post", "comment"]);
const FORMATS = new Set(["status", "photo", "video", "link", "background", "reel", "story"]);
const STATUSES = new Set(["draft", "review", "scheduled", "publishing", "published", "partial", "failed"]);
const MAX_MEDIA_BYTES = 40 * 1024 * 1024;

/** Bài đang được AI tạo ảnh (post-images.ts). */
export const imagesInProgress = new Set<string>();

function db() {
  const d = getDb();
  d.posts ||= [];
  return d;
}

type Media = NonNullable<Post["media"]>[number];

// Trạng thái chỉ giữ đường dẫn tệp; url chỉ nhận tên phẳng trong MEDIA_DIR, không cho trỏ ra ngoài.
function toStoredMedia(m: Media): Media {
  const name = String(m.name || "anh"), type = String(m.type || ""), dataUrl = String(m.dataUrl || "");
  const url = /^\/media\/[\w-][\w.-]*$/.test(String(m.url || "")) ? String(m.url) : storeDataUrl(dataUrl);
  return url ? { name, type, dataUrl: "", url } : { name, type, dataUrl };
}

/** Xoá tệp do bài đăng tạo ra khi không còn bài nào dùng. */
function dropUnusedMedia(before: Post["media"]) {
  const used = new Set(db().posts.flatMap((p: Post) => (p.media || []).map((m) => m.url)));
  for (const { url } of before || []) if (url?.startsWith("/media/post-") && !used.has(url)) fs.rmSync(path.join(MEDIA_DIR, path.basename(url)), { force: true });
}

/** Bài cũ còn base64: chuyển ra tệp. Chạy lại được; bài nào ghi lỗi thì giữ nguyên, lần sau thử tiếp. */
export function moveMediaToFiles() {
  let moved = 0;
  for (const post of db().posts as Post[]) {
    if (!post.media?.some((m) => String(m.dataUrl || "").startsWith("data:"))) continue;
    try {
      post.media = post.media.map(toStoredMedia);
      moved++;
    } catch (caught) { log("error", `Không chuyển được ảnh/video của bài ${post.id} ra tệp: ${asError(caught).message}`); }
  }
  if (moved) saveDb();
  return moved;
}

function cleanManual(value: unknown): ManualPost[] {
  if (!Array.isArray(value)) return [];
  return value.map((m: { channel?: unknown; doneAt?: unknown }) => {
    if (m?.channel !== "tiktok" && m?.channel !== "instagram") throw new Error("kênh đăng tay không hợp lệ");
    return { channel: m.channel, ...(m.doneAt ? { doneAt: String(m.doneAt) } : {}) };
  });
}

function clean(input: Record<string, any>, prev: Record<string, any> = {}, moveTo?: string) {
  const kind = input.kind ?? prev.kind ?? "post";
  if (!KINDS.has(kind)) throw new Error("kind không hợp lệ");
  const content = String(input.content ?? prev.content ?? "").trim();
  const media = Array.isArray(input.media) ? input.media : prev.media || [];
  if (!content && !media.length && !input.link && !prev.link) throw new Error("bài viết đang trống");
  const size = media.reduce((n: number, m: { dataUrl: string }) => n + String(m.dataUrl || "").length * 0.75, 0);
  if (size > MAX_MEDIA_BYTES) throw new Error("ảnh đính kèm quá lớn (tối đa ~40MB tổng)");

  const TYPES = new Set(["profile", "page", "group", "instagram"]);
  const listed = (Array.isArray(input.targets) ? input.targets : prev.targets || []).map((t: { type: string; groupId: string; accountId: string; targetId: string; targetName: string; groupName: string; picture: string; actAs?: unknown }) => {
    const type = TYPES.has(t.type) ? t.type : t.groupId ? "group" : "profile";
    // actAs = ID Page dùng để đăng vào nhóm; giá trị này được đặt thẳng vào cookie i_user nên chỉ nhận chữ số.
    const actAs = type === "group" ? String(t.actAs || "") : "";
    if (actAs && !/^\d+$/.test(actAs)) throw new Error("Page đăng vào nhóm không hợp lệ");
    return {
      ...(actAs ? { actAs } : {}),
      accountId: String(t.accountId || ""),
      type,
      targetId: String(t.targetId || t.groupId || ""),
      targetName: String(t.targetName || t.groupName || ""),
      picture: String(t.picture || ""),
      // kept for older readers
      groupId: type === "group" ? String(t.targetId || t.groupId || "") : "",
      groupName: type === "group" ? String(t.targetName || t.groupName || "") : "",
    };
  });
  const targets = [...new Map<string, any>(listed.map((t: { accountId: string; type: string; targetId: string }) => [`${t.accountId}:${t.type}:${t.targetId}`, t])).values()];
  const manual = cleanManual(input.manual ?? prev.manual);
  const contentType = input.contentType ?? prev.contentType;
  if (contentType !== undefined && !isContentType(contentType)) throw new Error("loại bài không hợp lệ");
  if ((!targets.length && !manual.length) || targets.some((t: { accountId: string }) => !t.accountId)) throw new Error("chưa chọn kênh để đăng");
  const accounts = new Set(getDb().accounts.map((a) => a.id));
  if (targets.some((t: { accountId: string }) => !accounts.has(t.accountId))) throw new Error("kênh không tồn tại");

  const format = input.format ?? prev.format ?? (media.length ? "photo" : "status");
  if (!FORMATS.has(format)) throw new Error("loại bài không hợp lệ");
  const link = String(input.link ?? prev.link ?? "").trim();
  if (format === "link" && !/^https?:\/\//.test(link)) throw new Error("bài dạng liên kết cần một link http(s)");
  if (["photo", "reel", "story", "video"].includes(format) && !media.length) throw new Error("loại bài này cần ít nhất một ảnh/video");
  const background = format === "background" ? Math.min(8, Math.max(1, parseInt(input.background ?? prev.background ?? 1, 10) || 1)) : 0;
  if (format === "background") {
    if (media.length) throw new Error("bài chữ nền màu không kèm ảnh/video được (Facebook không cho)");
    if (!content.trim()) throw new Error("bài chữ nền màu cần có nội dung");
    if (content.length > 130) throw new Error(`chữ nền màu chỉ nhận tối đa 130 ký tự (đang ${content.length}) — Facebook tự bỏ nền nếu dài hơn`);
  }
  const postUrl = String(input.postUrl ?? prev.postUrl ?? "").trim();
  if (kind === "comment" && !/^https:\/\/(www|m|web)\.facebook\.com\//.test(postUrl)) {
    throw new Error("bình luận cần link bài viết Facebook");
  }

  const scheduledAt = (input.scheduledAt !== undefined ? input.scheduledAt : prev.scheduledAt) ?? null; // null = bỏ giờ hẹn
  if (scheduledAt && Number.isNaN(Date.parse(scheduledAt))) throw new Error("giờ hẹn không hợp lệ");
  let status = input.status ?? prev.status ?? (scheduledAt ? "scheduled" : "draft");
  if (!STATUSES.has(status)) throw new Error("status không hợp lệ");
  if (status === "scheduled" && !scheduledAt) throw new Error("chưa chọn giờ hẹn");
  if (status === "scheduled" && !targets.length) throw new Error("bài này chỉ đăng tay, app không tự đăng");
  // Bài cũ giữ lĩnh vực của nó dù request đang ở lĩnh vực khác; `input.fieldId` không được nhận.
  const fieldId = moveTo ?? (prev.id ? fieldIdOf(prev) : currentFieldId());
  // Bài đã đăng vẫn lưu được (bật đăng lại…) kể cả khi Page đã chuyển lĩnh vực.
  // Trình soạn lưu bài đã đăng bằng "draft"/"scheduled". Nơi đã lên đúng bản này thì không đăng thêm gì
  // (và publisher vẫn kiểm Page trước khi đăng), nên Page chuyển lĩnh vực không chặn lần lưu đó.
  const same = published({ kind, content, media, format: kind === "comment" ? "status" : format, link: format === "link" ? link : "", background: kind === "comment" ? 0 : background, postUrl: kind === "comment" ? postUrl : "" }) === published(prev);
  const wrongPage = status === "published" ? "" : targetsProblem(targets.filter((t: { accountId: string; type: string; targetId: string }) => !(same && reached(prev.results?.[`${t.accountId}:${t.type}:${t.targetId}`]))), fieldId);
  if (wrongPage) throw new Error(wrongPage);

  const category = String(input.category ?? prev.category ?? "").trim();
  const evergreen = kind === "post" && !!(input.evergreen ?? prev.evergreen);
  const recycledFrom = String(input.recycledFrom ?? prev.recycledFrom ?? "").trim();
  const aiRewrite = kind === "post" && !!(input.aiRewrite ?? prev.aiRewrite) && (targets.some((t: { type: string }) => t.type === "group") || !!recycledFrom);
  if (aiRewrite) { const problem = aiProblem(); if (problem) throw new Error(`viết lại bằng AI: ${problem}`); }
  const firstComment = kind === "comment"
    ? null
    : normalizeFirstComment(input.firstComment !== undefined ? input.firstComment : prev.firstComment);

  return {
    kind,
    aiRewrite,
    format: kind === "comment" ? "status" : format,
    link: format === "link" ? link : "",
    background: kind === "comment" ? 0 : background,
    content,
    media: media.map(toStoredMedia),
    targets,
    ...(contentType ? { contentType } : {}),
    ...(manual.length ? { manual } : {}),
    postUrl: kind === "comment" ? postUrl : "",
    firstComment,
    scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : null,
    status,
    category,
    evergreen,
    ...(recycledFrom ? { recycledFrom } : {}),
    source: input.source ?? prev.source ?? "user",
    ...(fieldId !== DEFAULT_FIELD_ID ? { fieldId } : {}),
  };
}

export function compactPosts(posts: Post[]) {
  return posts.map(post => ({
    ...post,
    media: (post.media ?? []).map(({ name, type }) => ({ name, type })),
  }));
}

export function listPosts({ from, to }: {from?: string | null; to?: string | null} = {}) {
  const lo = from ? Date.parse(from) : -Infinity;
  const hi = to ? Date.parse(to) : Infinity;
  return db()
    .posts.filter((p: { scheduledAt: string }) => {
      if (!p.scheduledAt) return true;
      const t = Date.parse(p.scheduledAt);
      return t >= lo && t < hi;
    })
    .sort((a: { scheduledAt: string }, b: { scheduledAt: string }) => String(a.scheduledAt || "").localeCompare(String(b.scheduledAt || "")));
}

export function createPost(input: Record<string, any>) {
  const post = { id: id("post"), ...clean(input), createdAt: nowIso(), updatedAt: nowIso() };
  db().posts.push(post);
  saveDb();
  log("info", `${post.kind === "comment" ? "Bình luận" : "Bài viết"} mới (${post.status}) cho ${post.targets.length + (post.manual?.length ?? 0)} nơi`);
  return post;
}

/** Phần bài thực sự hiện trên Facebook, để so hai bản. */
const published = (p: Record<string, any>) => JSON.stringify([p.kind, p.content, p.format, p.link || "", p.background || 0, p.postUrl || "", (p.media ?? []).map((m: Media) => m.url || m.dataUrl)]);

type Result = { status?: string; unsure?: boolean };
/** Có nơi nào đã (hoặc có thể đã) lên Facebook. */
const reached = (r: Result | undefined) => r?.status === "ok" || r?.status === "pending" || !!r?.unsure;
const sent = (results: Record<string, Result> | undefined) => Object.values(results ?? {}).some(reached);

/** Bài chờ duyệt đang được AI vẽ ảnh thì chưa được vào lịch đăng. */
export function assertImagesReady(post: { id: string; status?: string }) {
  if (post.status === "review" && imagesInProgress.has(post.id)) throw new Error("AI đang tạo ảnh cho bài này, đợi xong rồi duyệt");
}

/** `fieldId`: chuyển bài sang lĩnh vực khác, chỉ Google Sheet dùng khi dòng đổi Page. */
export function updatePost(postId: string, patch: Record<string, any>, fieldId?: string) {
  const d = db();
  const post = d.posts.find((p: { id: string }) => p.id === postId);
  if (!post) throw new Error("không tìm thấy bài viết");
  if (post.status === "publishing") throw new Error("bài đang được đăng, đợi xong rồi sửa");
  const next = clean(patch, post, fieldId);
  if (next.status === "scheduled") assertImagesReady(post);
  // `results` luôn thuộc về nội dung hiện tại. Đổi thứ đăng lên (kể cả khi chỉ lưu nháp) thì cất kết quả đã đăng riêng;
  // sửa về đúng bản đó khi chưa đăng gì khác thì lấy lại, để không đăng trùng. Đã đăng bản khác rồi thì là một lần đăng mới.
  // shortcut: chỉ giữ một bản đã đăng gần nhất; cần theo dõi nhiều bản thì đổi `stash` thành danh sách.
  const version = published(next);
  if (version !== published(post)) {
    const went = sent(post.results);
    const back = !went && post.stash?.version === version ? post.stash.results : undefined;
    if (went) post.stash = { version: published(post), results: post.results };
    delete post.results;
    delete post.retryOnly;
    if (back) {
      post.results = back;
      delete post.stash;
    }
  }
  // Lưu lại y nguyên (đổi giờ, thêm nhóm) giữ kết quả để không đăng trùng.
  if (next.status === "scheduled" && Object.values<{ status?: string }>(post.results ?? {}).some((r) => r.status === "ok" || r.status === "pending")) post.retryOnly = true;
  if (next.content !== post.content || !next.aiRewrite) delete post.rewrites; // bản viết lại là của nội dung cũ, hoặc chủ đã tắt
  // Đặt giờ mới thì lý do hủy, hoãn của lượt trước hết đúng. Hạn mức an toàn vẫn được kiểm lúc đăng.
  if (next.status === "scheduled" && patch.scheduledAt) {
    delete post.note;
    delete post.retryAfter;
  }
  const before = post.media;
  if (!next.fieldId) delete post.fieldId; // mặc định không ghi fieldId
  Object.assign(post, next, { updatedAt: nowIso() });
  dropUnusedMedia(before);
  saveDb();
  return post;
}

/** Duyệt bài chờ, dùng chung cho mọi màn duyệt. `patch` = nội dung vừa sửa, chỉ lưu khi duyệt được. */
export async function approvePost(postId: string, patch: Record<string, any> = {}) {
  const pending = () => {
    const post = db().posts.find((p: { id: string }) => p.id === postId);
    if (!post) throw new Error("không tìm thấy bài viết");
    if (post.status !== "review") throw new Error("bài này không còn ở trạng thái chờ duyệt");
    assertImagesReady(post);
    // Màn soạn bài gửi kèm dạng bài thì đó là lựa chọn mới của chủ, không xét theo loại cũ.
    const problem = patch.format ? "" : mediaProblem(post.contentType, patch.media ?? post.media);
    if (problem) throw new Error(problem);
    return post;
  };
  const post = pending();
  let scheduledAt: string = patch.scheduledAt || post.scheduledAt;
  if (!scheduledAt || Date.parse(scheduledAt) < Date.now()) {
    // Duyệt muộn: bài ý tưởng dời sang khung giờ trống, bài khác đăng sau 60 giây.
    scheduledAt = post.source === "idea"
      ? await (await import("./page-plan.js")).nextFreeSlot({ targets: patch.targets || post.targets })
      : new Date(Date.now() + 60_000).toISOString();
    pending(); // trong lúc tìm khung giờ, bài có thể đã được duyệt hoặc từ chối
  }
  return updatePost(postId, { ...patch, status: "scheduled", scheduledAt });
}

export const manualLeft = (post: Post): ManualPost[] => (post.manual ?? []).filter((m) => !m.doneAt);

/** Còn chờ chủ đăng tay, kể cả khi phần Facebook đã duyệt, đã đăng hoặc bị hủy về nháp. Bài đã bỏ qua thì không. */
export const waitsForManual = (post: Post): boolean => !post.rejected && manualLeft(post).length > 0;

/** Bài không còn việc nào ngoài đăng tay thì xong khi hết kênh chờ. */
function finishManual(post: Post) {
  if (manualLeft(post).length || post.targets?.length) return;
  post.status = "published";
  post.publishedAt = nowIso();
}

/** Chủ báo đã tự đăng lên một kênh. `content`: caption vừa sửa trên thẻ, là bản đã đăng thật. */
export function markPosted(postId: string, channel: ManualChannel, content?: string) {
  const post: Post | undefined = db().posts.find((p: { id: string }) => p.id === postId);
  if (!post) throw new Error("không tìm thấy bài viết");
  if (!waitsForManual(post) || !manualLeft(post).some((m) => m.channel === channel)) throw new Error("kênh này không còn chờ đăng tay");
  if (post.status === "review") assertImagesReady(post);
  const problem = mediaProblem(post.contentType, post.media);
  if (problem) throw new Error(problem);
  if (post.status === "review" && content?.trim()) updatePost(postId, { content });
  post.manual = post.manual!.map((m) => m.channel === channel ? { ...m, doneAt: nowIso() } : m);
  finishManual(post);
  post.updatedAt = nowIso();
  saveDb();
  log("info", `Đã đăng tay lên ${CHANNEL_LABELS[channel]}`, { ref: post.id });
  return post;
}

/** Bỏ các kênh chưa đăng tay, giữ phần đã đăng. Trả false khi bài chưa đăng ở đâu, để nơi gọi từ chối cả bài. */
export function skipManual(post: Post): boolean {
  const done = (post.manual ?? []).filter((m) => m.doneAt);
  if (post.targets?.length ? post.status === "review" : !done.length) return false;
  post.manual = done;
  finishManual(post);
  post.updatedAt = nowIso();
  saveDb();
  return true;
}

export function deletePost(postId: string) {
  const d = db();
  const post = d.posts.find((p: { id: string }) => p.id === postId);
  if (post?.status === "publishing") throw new Error("bài đang được đăng, đợi xong rồi xoá");
  const before = d.posts.length;
  d.posts = d.posts.filter((p: { id: string }) => p.id !== postId);
  if (d.posts.length === before) throw new Error("không tìm thấy bài viết");
  dropUnusedMedia(post.media);
  saveDb();
  return { ok: true };
}
