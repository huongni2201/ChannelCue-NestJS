// Bản nháp "Tạo video" lưu trong localStorage để tải lại trang không mất. Dữ liệu đọc lên là chưa tin cậy:
// trường nào sai kiểu thì lấy mặc định, việc đang tạo dở được đưa về trạng thái bấm tiếp được.
import { CHANNEL_LABELS } from "../../../../shared/post-content.ts";
import { RESOLUTIONS } from "../../../../shared/video-script.ts";
import { MAY_HAVE_SENT, VIDEO_ASPECTS } from "../../../../shared/video-jobs.ts";
import { isOldLayout, isSheetIndex, projectFilesReset } from "./storyboard.ts";
import type { CreateDraft, StoryboardScene, StoryboardSheet } from "./api";

export const DRAFT_KEY = "channelcue.videoStudio.createDraft";
const VERSION = 1;

/** Giá trị cho phép của các trường mà giá trị lạ làm hỏng trang. */
const CHOICES: Partial<Record<keyof CreateDraft, readonly unknown[]>> = {
  createType: ["product", "link", "long"],
  step: [1, 2, 3, 4, 5],
  format: VIDEO_ASPECTS,
  resolution: RESOLUTIONS,
  productDuration: [10, 15, 30, 60],
  language: ["vi", "en"],
};
const INTERRUPTED_VIDEO = `${MAY_HAVE_SENT} trước khi trang tải lại. Kiểm tra bên nhà cung cấp trước khi gửi lại.`;

type Fields = Record<string, unknown>;
const isObject = (v: unknown): v is Fields => !!v && typeof v === "object" && !Array.isArray(v);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const objectsWith = (v: unknown, keys: string[]) =>
  (Array.isArray(v) ? v.filter((x): x is Fields => isObject(x) && keys.every((k) => typeof x[k] === "string")) : []);

export const serializeDraft = (draft: CreateDraft) => JSON.stringify({ v: VERSION, draft });

const resumeScene = (s: StoryboardScene): StoryboardScene => ({
  ...s,
  ...(s.status === "preparing" ? { status: s.mediaFileName ? "ready" : "idle" } : {}),
  ...(s.imageStatus === "preparing" ? { imageStatus: s.sceneImageFileName ? "ready" : "idle" } : {}),
  ...(s.videoStatus === "preparing" ? { videoStatus: "error", videoError: INTERRUPTED_VIDEO } : {}),
});

const resumeSheet = (s: StoryboardSheet): StoryboardSheet => ({
  ...s,
  ...(s.status === "generating" ? { status: s.fileName ? "ready" : "idle" } : {}),
  ...(s.videoStatus === "generating" ? { videoStatus: "error", videoError: INTERRUPTED_VIDEO } : {}),
});

export function restoreDraft(raw: string | null, fresh: CreateDraft): CreateDraft {
  let saved: unknown;
  try { saved = JSON.parse(raw || "null"); } catch { return fresh; }
  if (!isObject(saved) || saved.v !== VERSION || !isObject(saved.draft)) return fresh;
  const data = saved.draft;
  // Mọi tệp của bản nháp nằm trong thư mục theo mã này.
  if (typeof data.projectId !== "string" || !/^[0-9a-f]{32}$/.test(data.projectId)) return fresh;

  // Các trường tuỳ chọn không có trong bản nháp mới, liệt kê để giữ lại.
  const shape: Fields = { scenesScript: "", ...fresh };
  const draft: Fields = { ...fresh };
  for (const [key, sample] of Object.entries(shape)) {
    const value = data[key];
    const choices = CHOICES[key as keyof CreateDraft];
    if (typeof value === typeof sample && typeof sample !== "object" && (!choices || choices.includes(value))) draft[key] = value;
  }
  // Khoá kịch bản của bản nháp cũ kiểu "nhiều cảnh" có thêm đuôi; không bỏ thì cảnh và video đã tạo bị coi là phải làm lại.
  if (data.imageUse === "scenes" && typeof draft.scenesScript === "string") draft.scenesScript = draft.scenesScript.replace(/,"scenes"\]$/, "]");
  const scenes = objectsWith(data.scenes, ["id", "narration", "visualPrompt"]).filter((s) => Number.isFinite(s.duration));
  const sheets = objectsWith(data.storyboardSheets, ["status"]).filter((s) => isSheetIndex(s.sheetIndex));
  const brief = data.reportBrief;
  if (isObject(brief) && [brief.audienceOptions, brief.painOptions, brief.angleOptions].every(Array.isArray)) draft.reportBrief = brief;
  draft.selectedPains = strings(data.selectedPains);
  draft.selectedAngles = strings(data.selectedAngles);
  draft.assets = objectsWith(data.assets, ["id", "name", "fileName", "kind", "url"]);
  draft.scenes = (scenes as unknown as StoryboardScene[]).map(resumeScene);
  if (sheets.length) draft.storyboardSheets = (sheets as unknown as StoryboardSheet[]).map(resumeSheet);
  const edit = data.finalEdit;
  if (isObject(edit) && /^[0-9a-f]{32}$/.test(String(edit.jobId)) && typeof edit.fileName === "string" && ["generating", "ready", "error"].includes(String(edit.status)) && Array.isArray(edit.clips)) {
    draft.finalEdit = edit;
  }
  const post = data.finalPost;
  if (isObject(post) && typeof post.caption === "string" && Array.isArray(post.channels) && post.channels.length && post.channels.every((k) => Object.hasOwn(CHANNEL_LABELS, String(k)))
    && [post.postId, post.fileName, post.sentCaption].every((v) => v === undefined || typeof v === "string")) {
    draft.finalPost = post;
  }
  if (isObject(data.linkDraft)) {
    draft.linkDraft = { ...fresh.linkDraft, ...Object.fromEntries(Object.entries(data.linkDraft).filter(([, v]) => typeof v === "string")) };
  }
  const restored = draft as unknown as CreateDraft;
  // Kịch bản và ảnh mẫu giữ nguyên; cảnh phải tạo lại theo khuôn mới. Tệp cũ vẫn nằm trong thư mục dự án.
  return isOldLayout(restored.scenes) ? { ...restored, ...projectFilesReset(restored), step: 1 } : restored;
}
