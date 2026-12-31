// Kiểu dữ liệu thuần của hàng đợi tạo video qua AI, dùng chung backend và dashboard.
import type { WebProvider } from "./ai-video-provider.js";

/** Đầu câu báo lỗi khi yêu cầu tạo video (tốn lượt) có thể đã tới AI: không được tự gửi lại. */
export const MAY_HAVE_SENT = "Yêu cầu tạo video có thể đã được gửi";

export type VideoProviderId = WebProvider | "claude";
export type VideoOperation = "generate" | "edit";
export const VIDEO_ASPECTS = ["9:16", "1:1", "16:9", "4:3"] as const;
export type VideoAspect = (typeof VIDEO_ASPECTS)[number];
export type VideoAudio = "with" | "none" | "preserve";
export type VideoJobStatus =
  | "queued" | "preparing" | "submitting" | "waiting" | "checking"
  | "review" | "approved" | "blocked" | "needs_check" | "failed" | "cancelled";

/** `unverified`: chạy được nhưng chưa có biên bản thử thật. */
type AccountState = "unverified" | "ready" | "logged_out" | "quota" | "unsupported";

export interface VideoCapability {
  provider: VideoProviderId;
  accountId: string;
  label: string;
  state: AccountState;
  operations: VideoOperation[];
  maxFiles: number;
}

/** Nơi người dùng dán prompt. clipSec: độ dài một đoạn nên yêu cầu (giới hạn thường gặp, có thể đổi theo gói hay phiên bản). */
export const PROMPT_TARGETS = {
  veo: { label: "Veo (Gemini / Flow)", clipSec: 8 },
  muse: { label: "Muse", clipSec: 10 },
  kling: { label: "Kling", clipSec: 10 },
  seedance: { label: "Seedance", clipSec: 15 },
} as const;
export type PromptTarget = keyof typeof PROMPT_TARGETS;

export interface VideoOutput { aspectRatio: VideoAspect; durationSec: number; audio: VideoAudio }

const AUDIO_TEXT: Record<VideoAudio, string> = { with: "có tiếng", none: "không có tiếng", preserve: "giữ nguyên tiếng gốc" };

/** Nguyên văn gửi cho AI, cũng là bản hiện trên giao diện trước khi gửi: mô tả của người dùng rồi tới thông số. */
export const videoRequestText = (prompt: string, { aspectRatio, durationSec, audio }: VideoOutput) =>
  `${prompt.trim()}\n\nHãy tạo một video dài khoảng ${durationSec} giây, tỉ lệ khung hình ${aspectRatio}, ${AUDIO_TEXT[audio]}.`;

export interface VideoJob {
  id: string;
  projectId: string;
  status: VideoJobStatus;
  errorCode: string;
  error: string;
  provider: VideoProviderId;
  accountId: string;
  operation: VideoOperation;
  sourceAssetId: string;
  referenceAssetIds: string[];
  prompt: string;
  output: VideoOutput;
  resultAssetId: string;
  result?: VideoAsset;
  attempts: number;
  createdAt: string;
  updatedAt: string;
}

export interface VideoAsset {
  id: string;
  name: string;
  kind: "image" | "video" | "audio";
  url: string;
  size: number;
  origin: "upload" | "result" | "manual";
  parentId: string;
  jobId: string;
  warnings: string[];
}

export interface VideoProject {
  id: string;
  topic: string;
  description: string;
  selectedAssetId: string;
  draftVersion: number;
  updatedAt: string;
}
