import { createHttp } from "@/shared/lib/http";
import type { Channel } from "../../../../shared/post-content";
import type { ImageUse, Resolution } from "../../../../shared/video-script";
import type { ResearchDirection, ResearchVideo } from "../../../../shared/research";

// The Video Studio backend lives under /video-studio/ (backend/modules/video-studio); the page itself is a Dashboard tab.
// The bridge adds the machine API key itself, so no key is handled here.
const PREFIX = "/video-studio";
const http = createHttp({ baseURL: PREFIX, fallbackError: (status) => `Lỗi ${status}` });

export const read = http.get;

export const call = <T>(path: string, body?: unknown): Promise<T> => http.call<T>(path, body);

export const remove = (path: string) => http.json<{ ok: boolean }>("DELETE", path);

export const uploadCreateAsset = (projectId: string, file: File) =>
  http.upload<{ ok: boolean; assetId?: string; name: string; fileName: string; kind: "image" | "video"; url: string }>(
    `create/assets/${projectId}/${encodeURIComponent(file.name)}`, file, {}, (status) => `Tải tệp lỗi ${status}`);

export const uploadVoice = (file: File, voice: { name: string; gender: string; region: string; rights: string }) =>
  http.upload<{ ok: boolean; name: string }>("voices/clone", file, { params: voice }, (status) => `Clone giọng lỗi ${status}`);

/** The server answers with paths such as "/files/x.mp4"; give them the /video-studio prefix so the browser can load them. */
export const rel = (path: string) => `${PREFIX}/${path.replace(/^\//, "")}`;

export type StudioTab = "research" | "create" | "ai" | "voices" | "edit" | "lab";

export interface Capabilities {
  scriptAI: boolean;
  aiImage: boolean;
  videoAi: boolean;
  /** Máy có Antigravity để ghép và dựng video. */
  videoEdit?: boolean;
  /** Giọng VieNeu trên máy; rỗng khi chưa cài. */
  voices?: { name: string; description: string }[];
  defaultVoice?: string;
  exportVideo: boolean;
}

export interface LibraryVoice { name: string; description: string; clone: boolean }
/** `lost`: giọng clone mà bản VieNeu đang cài không còn. */
export interface VoiceLibrary { installed: boolean; defaultVoice: string; voices: LibraryVoice[]; lost: { name: string; description: string }[] }

export interface BrowserAiStatus {
  ready: boolean;
  provider: string;
  providerLabel?: string;
  accountLabel?: string;
  problem: string;
  providers?: { id: string; label: string }[];
}

export interface Machine {
  browserAI?: BrowserAiStatus;
  browserImageAI?: BrowserAiStatus;
  browserVideoAI?: BrowserAiStatus;
  folder: string;
  capabilities?: Capabilities;
}

export type Video = Partial<ResearchVideo> & { link: string };
export interface Report { text?: string; error?: string }
export interface SearchResult { total: number; items: Video[]; trending?: number; query?: string[]; platformError?: string[]; report?: Report | null; provider?: string }
export interface Job { status: "pending" | "running" | "completed" | "error" | "stopped"; logs: string[]; error?: string; file?: string; mode?: string; warning?: string[] }
interface QueueJob { id: string; status: string; mode?: string; last: string; error?: string; file?: string; description?: string }
export interface Results { items: { file: string; timestamp: number; size: number }[]; recentJobs?: QueueJob[] }

/** Thư mục ảnh và clip của một dự án "Tạo video" trên máy. */
export interface SavedProject { id: string; topic: string; files: number; size: number; timestamp: number; cover: string }

interface Frame { x: number; y: number; w: number; h: number }

export interface SearchForm {
  keywords: string; region: string; competitors: string; brand: string;
  direction: ResearchDirection; documents: string; frame: number; duration: string; platform: string[];
}

export interface ResearchState {
  form: SearchForm;
  result: (SearchResult & { topic: string; frame: number }) | null;
  message: { text: string; error?: boolean };
  autoLog: string;
}

export interface ReportBrief {
  topic: string;
  targetAudience: string;
  painPoints: string;
  contentAngle: string;
  audienceOptions: string[];
  painOptions: string[];
  angleOptions: string[];
}

export type { ImageUse };
export type CreateVideoType = "product" | "link" | "long";
export type ProductDuration = 10 | 15 | 30 | 60;

export interface StoryboardSheet {
  sheetIndex: number;
  fileName?: string;
  url?: string;
  status: "idle" | "generating" | "ready" | "error";
  error?: string;
  /** Tên tệp ảnh từng ô đã dùng khi AI vẽ bảng (video nhiều cảnh), để biết cảnh đã đổi ảnh. */
  photos?: (string | undefined)[];
  /** Video AI tạo từ prompt các cảnh + ảnh storyboard của bảng này. */
  videoFileName?: string;
  videoUrl?: string;
  videoStatus?: "idle" | "generating" | "ready" | "error";
  videoError?: string;
}

/** Bước 5: một lượt Antigravity ghép các clip thành video hoàn chỉnh, tệp nằm trong thư mục dự án. */
export interface FinalEdit {
  jobId: string;
  fileName: string;
  status: "generating" | "ready" | "error";
  error?: string;
  /** Các clip đã giao, để biết bản dựng còn khớp với clip hiện tại. */
  clips: string[];
  /** Độ phân giải đã giao; lượt dựng cũ không ghi. */
  resolution?: Resolution;
}

/** Nội dung đăng của video hoàn chỉnh và bài đã tạo từ nó trong Chờ duyệt. */
export interface FinalPost {
  caption: string;
  channels: Channel[];
  postId?: string;
  /** Video của bài đã tạo; dựng lại video thì cần bài mới. */
  fileName?: string;
  /** Caption lần cuối gửi sang bài. */
  sentCaption?: string;
}

export interface CreateAsset {
  id: string;
  name: string;
  fileName: string;
  kind: "image" | "video" | "logo";
  url: string;
}

export interface StoryboardScene {
  id: string;
  duration: number;
  narration: string;
  onScreenText?: string;
  visualPrompt: string;
  motionPrompt?: string;
  sheetIndex?: number;
  tileIndex?: number;
  refAssetIds?: string[];
  sceneImageFileName?: string;
  sceneImageUrl?: string;
  imageStatus?: "idle" | "preparing" | "ready" | "error";
  imageError?: string;
  sceneVideoFileName?: string;
  sceneVideoUrl?: string;
  /** Ảnh đã tạo lại sau khi làm video này: tạo video lại và xuất dùng ảnh mới. */
  videoStale?: boolean;
  videoStatus?: "idle" | "preparing" | "ready" | "error";
  videoError?: string;
  mediaSource: "upload" | "storyboard-tile" | "ai-image" | "pexels" | "ai-video" | "none";
  assetId?: string;
  mediaFileName?: string;
  mediaUrl?: string;
  mediaKind?: "image" | "video";
  status: "idle" | "preparing" | "ready" | "error";
  error?: string;
}

interface LinkVideoDraft {
  url: string;
  mode: "automatic" | "translate" | "rewrite" | "create";
  style: string;
  lifestyleScenes: "pexels" | "anh-ai" | "video-ai";
  voice: string;
  secondVoice: string;
  previewFile: string;
  previewUrl: string;
}

export interface CreateDraft {
  projectId: string;
  createType: CreateVideoType;
  /** Video ngắn: ảnh là một món giữ y hệt, hay nhiều cảnh khác nhau. */
  imageUse: ImageUse;
  step: 1 | 2 | 3 | 4 | 5;
  sourceMode: "idea" | "script" | "report";
  topic: string;
  targetAudience: string;
  painPoints: string;
  contentAngle: string;
  existingScript: string;
  reportBrief: ReportBrief | null;
  selectedPains: string[];
  selectedAngles: string[];
  assets: CreateAsset[];
  format: "9:16" | "1:1" | "16:9";
  resolution: Resolution;
  productDuration: ProductDuration;
  longTargetDuration: number;
  longSceneDuration: number;
  targetDuration: number;
  language: "vi" | "en";
  /** Tên giọng VieNeu; rỗng là giọng mặc định. */
  voiceId: string;
  voiceSpeed: number;
  scriptHook: string;
  scriptBody: string;
  scriptCta: string;
  storyboardSheets: StoryboardSheet[];
  finalEdit?: FinalEdit;
  finalPost?: FinalPost;
  scenes: StoryboardScene[];
  scenesScript?: string;
  selectedSceneId: string;
  linkDraft: LinkVideoDraft;
}

interface DubOptions {
  language: string;
  speed: number;
  originalVoice: number;
  music: number;
  subtitleStyle: string;
  position: number;
  hasText: number;
  room: number;
  videoSpeed: number;
  showSubtitles: boolean;
  flipHorizontal: boolean;
  removeMetadata: boolean;
}

export interface EditDraft {
  url: string;
  localOutputFile: string;
  industry: string;
  mode: string;
  voice: string;
  secondVoice: string;
  contentAngle: string;
  autoBlur: boolean;
  dub: DubOptions;
  frames: Frame[];
  preview: { file: string; url: string; isOutput?: boolean } | null;
}

export const PLATFORM_NAMES: Record<string, string> = {
  tiktok: "TikTok",
  youtube: "YouTube",
  instagram: "Instagram Reels",
  douyin: "Douyin",
  kuaishou: "Kuaishou",
  xiaohongshu: "Xiaohongshu",
};

export const formatNumber = (n?: number | null) => new Intl.NumberFormat("vi-VN").format(n || 0);
export const formatSize = (bytes: number) => `${formatNumber(Math.max(0.1, Math.round(bytes / 1024 / 102.4) / 10))} MB`;
export const formatMinutes = (seconds?: number | null) => (seconds == null ? "" : `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, "0")}`);

/** Request body of /search, same keys the bridge validates. Empty optional fields are left out. */
export function searchBody(form: SearchForm) {
  const body: Record<string, unknown> = { keywords: form.keywords.trim(), direction: form.direction, frame: form.frame, duration: form.duration, platform: form.platform };
  for (const key of ["region", "competitors", "brand"] as const) if (form[key].trim()) body[key] = form[key].trim();
  if (form.direction === "document" && form.documents.trim()) body.documents = form.documents.trim();
  return body;
}

export { randomHex } from "./ids";

function sectionBody(markdown: string, headingPattern: RegExp): string {
  const lines = markdown.split("\n");
  let inside = false;
  const collected: string[] = [];
  for (const line of lines) {
    const heading = /^##\s+(.*)$/.exec(line.trim());
    if (heading) {
      if (inside) break;
      if (headingPattern.test(heading[1])) inside = true;
      continue;
    }
    if (inside) collected.push(line);
  }
  return collected.join("\n").trim();
}

function cleanBulletLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*]|\d+\.)\s+/, "").replace(/\*\*/g, "").replace(/\[\d+(?:\s*,\s*\d+)*\]/g, "").trim())
    .filter((line) => line.length > 3);
}

/** Extract editable suggestions from the AI market research report for handoff to Create Video. */
export function extractReportBrief(markdown: string, topic: string): ReportBrief {
  const portrait = sectionBody(markdown, /chân dung khách hàng/i);
  const segments = sectionBody(markdown, /tệp khách hàng/i);
  const pains = sectionBody(markdown, /khách hàng than gì/i);
  const direction = sectionBody(markdown, /gợi ý dựng video/i);
  const approach = sectionBody(markdown, /hướng tiếp cận/i);

  const audienceOptions = [...cleanBulletLines(segments), ...cleanBulletLines(portrait)].slice(0, 6);
  const painOptions = cleanBulletLines(pains).slice(0, 8);
  const angleOptions = [...cleanBulletLines(direction), ...cleanBulletLines(approach)].slice(0, 8);

  return {
    topic: topic.trim(),
    targetAudience: audienceOptions.slice(0, 2).join("\n"),
    painPoints: painOptions.slice(0, 3).join("\n"),
    contentAngle: angleOptions.slice(0, 3).join("\n"),
    audienceOptions,
    painOptions,
    angleOptions,
  };
}
