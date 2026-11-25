// Relative URLs only: the page works at "/" and behind the Dashboard at "/video-studio/" without any rewriting.
// The bridge adds the machine API key itself for pages it serves, so no key is handled here.
export async function call<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.loi || `Lỗi ${response.status}`);
  return json as T;
}

export async function uploadCreateAsset(projectId: string, file: File): Promise<{ ok: boolean; ten: string; fileName: string; kind: "image" | "video"; url: string }> {
  const response = await fetch(`create/assets/${projectId}/${encodeURIComponent(file.name)}`, {
    method: "POST",
    headers: { "Content-Type": file.type || "application/octet-stream" },
    body: file,
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.loi || `Tải tệp lỗi ${response.status}`);
  return json;
}

/** The server answers with absolute paths such as "/files/x.mp4"; drop the slash so the browser resolves it under the current prefix. */
export const rel = (path: string) => path.replace(/^\//, "");

export type StudioTab = "research" | "create" | "edit";

export interface Capabilities {
  aiKichBan: boolean;
  anhAi: boolean;
  videoAi: boolean;
  xuatVideo: boolean;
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
  aiTrinhDuyet?: BrowserAiStatus;
  aiAnhTrinhDuyet?: BrowserAiStatus;
  aiVideoTrinhDuyet?: BrowserAiStatus;
  thuMuc: string;
  khaNang?: Capabilities;
}

export interface Voice { id: number | string; ten: string; gioi?: string; vung?: string }
export interface Video { tieuDe?: string; anh?: string; nen?: string; kenh?: string; xem?: number | null; xemGio?: number | null; thich?: number | null; ngay?: string | number; giay?: number | null; link: string }
export interface Report { chu?: string; loi?: string }
export interface SearchResult { tong: number; ds: Video[]; noi?: number; truyVan?: string[]; loiNen?: string[]; baoCao?: Report | null; nhaCungCap?: string }
export interface Job { trangThai: "cho" | "dang-chay" | "xong" | "loi" | "da-dung"; nhatKy: string[]; loi?: string; tep?: string; cheDo?: string }
export interface QueueJob { id: string; trangThai: string; cheDo?: string; cuoi: string; loi?: string; tep?: string; moTa?: string }
export interface Attempt { luc: string; trangThai?: string; nhatKy: string[]; viec?: string[] }
export interface Schedule { lanChay?: Attempt[] }
export interface Results { ds: { tep: string; luc: number }[]; viec?: QueueJob[] }

export interface Frame { x: number; y: number; w: number; h: number }

export interface SearchForm {
  tuKhoa: string; khuVuc: string; doiThu: string; thuongHieu: string;
  huong: "top" | "trend" | "tai-lieu"; taiLieu: string; khung: number; doDai: string; nen: string[];
}

export interface ResearchState {
  form: SearchForm;
  result: (SearchResult & { topic: string }) | null;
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

export interface LinkVideoDraft {
  url: string;
  cheDo: "tu-dong" | "dich" | "viet-lai" | "tao-moi";
  kieu: string;
  canhDoiSong: "pexels" | "anh-ai" | "video-ai";
  giong: string;
  giong2: string;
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
  scriptHook: string;
  scriptBody: string;
  scriptCta: string;
  storyboardSheets: StoryboardSheet[];
  scenes: StoryboardScene[];
  selectedSceneId: string;
  linkDraft: LinkVideoDraft;
  exportedFile: string;
}

export interface DubOptions {
  ngonNgu: string;
  tocDo: number;
  giongGoc: number;
  nhac: number;
  kieuPhuDe: string;
  viTri: number;
  coChu: number;
  phong: number;
  tocDoVideo: number;
  chenPhuDe: boolean;
  latNgang: boolean;
  xoaMetadata: boolean;
}

export const DEFAULT_DUB: DubOptions = {
  ngonNgu: "", tocDo: 1, giongGoc: 0, nhac: 35, kieuPhuDe: "mac_dinh",
  viTri: 75, coChu: 18, phong: 1, tocDoVideo: 1, chenPhuDe: true, latNgang: false, xoaMetadata: true,
};

export interface EditDraft {
  url: string;
  localOutputFile: string;
  nganh: string;
  cheDo: string;
  giong: string;
  giong2: string;
  gocNoiDung: string;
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
  const body: Record<string, unknown> = { tuKhoa: form.tuKhoa.trim(), huong: form.huong, khung: form.khung, doDai: form.doDai, nen: form.nen };
  for (const key of ["khuVuc", "doiThu", "thuongHieu"] as const) if (form[key].trim()) body[key] = form[key].trim();
  if (form.huong === "tai-lieu" && form.taiLieu.trim()) body.taiLieu = form.taiLieu.trim();
  return body;
}

export function randomHex(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

const TAB_ALIASES: Record<string, StudioTab> = {
  research: "research",
  "nghien-cuu": "research",
  create: "create",
  "tao-video": "create",
  edit: "edit",
  "chinh-sua": "edit",
};

export function readTabFromLocation(): StudioTab {
  const params = new URLSearchParams(window.location.search);
  const byQuery = TAB_ALIASES[(params.get("tab") || "").toLowerCase()];
  if (byQuery) return byQuery;
  const byHash = TAB_ALIASES[window.location.hash.replace(/^#\/?/, "").toLowerCase()];
  if (byHash) return byHash;
  const seg = window.location.pathname.split("/").filter(Boolean).pop()?.toLowerCase() || "";
  return TAB_ALIASES[seg] || "research";
}

export function tabHref(tab: StudioTab): string {
  const params = new URLSearchParams(window.location.search);
  params.set("tab", tab);
  return `?${params.toString()}`;
}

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

export function extractEditDirection(markdown?: string): string {
  if (!markdown) return "";
  return sectionBody(markdown, /gợi ý dựng video/i).slice(0, 1900);
}
