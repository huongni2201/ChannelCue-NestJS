import { createHttp } from "@/shared/lib/http";
import type { ResearchDirection, ResearchVideo } from "../../../../shared/research";

// The Video Studio backend lives under /video-studio/ (backend/modules/video-studio); the page itself is a Dashboard tab.
// The bridge adds the machine API key itself, so no key is handled here.
const PREFIX = "/video-studio";
const http = createHttp({ baseURL: PREFIX, fallbackError: (status) => `Lỗi ${status}` });

export const read = http.get;

export const call = <T>(path: string, body?: unknown): Promise<T> => http.call<T>(path, body);

export const uploadCreateAsset = (projectId: string, file: File) =>
  http.upload<{ ok: boolean; assetId?: string; name: string; fileName: string; kind: "image" | "video"; url: string }>(
    `create/assets/${projectId}/${encodeURIComponent(file.name)}`, file, {}, (status) => `Tải tệp lỗi ${status}`);

/** The server answers with paths such as "/files/x.mp4"; give them the /video-studio prefix so the browser can load them. */
export const rel = (path: string) => `${PREFIX}/${path.replace(/^\//, "")}`;

export type StudioTab = "research" | "create" | "ai" | "edit" | "lab";

export interface Capabilities {
  scriptAI: boolean;
  aiImage: boolean;
  videoAi: boolean;
  exportVideo: boolean;
}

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
export interface Results { items: { file: string; timestamp: number }[]; recentJobs?: QueueJob[] }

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

export type CreateVideoType = "product" | "link" | "long";
export type ProductDuration = 10 | 15 | 30 | 60;
export type TransitionStyle = "auto" | "fade" | "slide" | "wipe" | "none";

export interface StoryboardSheet {
  sheetIndex: 0 | 1;
  fileName?: string;
  url?: string;
  status: "idle" | "generating" | "ready" | "error";
  error?: string;
  /** Video AI tạo từ prompt các cảnh + ảnh storyboard của bảng này. */
  videoFileName?: string;
  videoUrl?: string;
  videoStatus?: "idle" | "generating" | "ready" | "error";
  videoError?: string;
  /** Bản Antigravity dựng lại từ video trên, nằm cùng thư mục dự án. */
  editJobId?: string;
  editFileName?: string;
  editStatus?: "generating" | "ready" | "error";
  editError?: string;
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
  sheetIndex?: 0 | 1;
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
  step: 1 | 2 | 3 | 4;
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
  logoAssetId: string;
  format: "9:16" | "1:1" | "16:9";
  productDuration: ProductDuration;
  longTargetDuration: number;
  longSceneDuration: number;
  targetDuration: number;
  transitionStyle: TransitionStyle;
  language: "vi" | "en";
  voiceId: string;
  voiceSpeed: number;
  musicVolume: number;
  includeSubtitles: boolean;
  /** Đọc lời thoại bằng giọng TTS và lấy thời lượng giọng làm nhịp cho cảnh. */
  voiceover: boolean;
  /** Giữ âm thanh của clip ở cảnh không có giọng đọc; bỏ trống = bật. */
  keepClipAudio?: boolean;
  scriptHook: string;
  scriptBody: string;
  scriptCta: string;
  storyboardSheets: StoryboardSheet[];
  scenes: StoryboardScene[];
  scenesScript?: string;
  selectedSceneId: string;
  linkDraft: LinkVideoDraft;
  exportedFile: string;
  /** Nhạc nền đã tải lên thư mục của dự án. */
  musicFileName?: string;
  musicLabel?: string;
  /** Bỏ qua bản Antigravity dựng, xuất MP4 từ video AI gốc. */
  useOriginalVideo?: boolean;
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
