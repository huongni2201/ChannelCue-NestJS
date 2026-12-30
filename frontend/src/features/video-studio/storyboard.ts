// Pure storyboard and pipeline rules of the "Tạo video" page: durations, grid sizes, which pipeline step is done,
// and the local fallback scenes. No React here, so it can be unit-tested and reused (e.g. by a future CLI or API).
import { CLIP_GRID, MAX_CLIPS, PRODUCT_CLIPS, PRODUCT_SECONDS, SHOTS_PER_CLIP } from "../../../../shared/video-script.ts";
import { randomHex } from "./ids.ts";
import type { CreateAsset, CreateDraft, ProductDuration, StoryboardScene, StoryboardSheet } from "./api";

/** Mỗi bảng storyboard 2×2 thành một clip AI ngắn. */
export const PRODUCT_DURATIONS = PRODUCT_SECONDS.map((sec) => {
  const sheets = PRODUCT_CLIPS[sec];
  return { sec, grid: CLIP_GRID, sheets, scenesPerSheet: SHOTS_PER_CLIP, scenes: sheets * SHOTS_PER_CLIP, hint: `${sheets} clip ${String(sec / sheets).replace(".", ",")}s · ${sheets * SHOTS_PER_CLIP} cảnh` };
});

export function productSpec(duration: ProductDuration) {
  const row = PRODUCT_DURATIONS.find((d) => d.sec === duration) || PRODUCT_DURATIONS[2];
  return {
    ...row,
    gridLabel: `${row.grid}×${row.grid}`,
  };
}

export const LONG_DURATION_PRESETS = [60, 90, 120, 180, 300];
export const LONG_SCENE_DURATIONS = [5, 6, 8, 10];

export const FORMATS: { id: CreateDraft["format"]; label: string }[] = [
  { id: "9:16", label: "9:16 Dọc (TikTok / Reels / Shorts)" },
  { id: "1:1", label: "1:1 Vuông (Facebook / Feed)" },
  { id: "16:9", label: "16:9 Ngang (YouTube)" },
];

// Luồng sản phẩm chạy tự động theo thứ tự này; mỗi bước tự biết mình đã xong chưa từ dữ liệu bản nháp.
export type PipeId = "content" | "scenes" | "sheets" | "videos" | "edit";
export const PIPE_STEPS: { id: PipeId; label: string; page: CreateDraft["step"] }[] = [
  { id: "content", label: "Lên content", page: 1 },
  { id: "scenes", label: "Tạo cảnh + prompt video", page: 2 },
  { id: "sheets", label: "Ảnh storyboard", page: 3 },
  { id: "videos", label: "Video AI (prompt + ảnh storyboard)", page: 4 },
  { id: "edit", label: "Antigravity ghép & dựng", page: 5 },
];

export function hasReportContent(d: CreateDraft): boolean {
  return d.sourceMode === "report" && !!(d.reportBrief || d.painPoints.trim() || d.contentAngle.trim() || d.targetAudience.trim());
}

/** Kịch bản mà bộ cảnh được tạo ra từ đó. */
export const scriptKey = (d: CreateDraft) => JSON.stringify([d.scriptHook, d.scriptBody, d.scriptCta, d.existingScript, ...(d.imageUse === "scenes" ? ["scenes"] : [])]);

/** Video nhiều cảnh khác nhau: ảnh của từng cảnh. Cảnh chưa chọn ảnh thì chia đều các ảnh theo thứ tự. */
export function scenePhotos(d: CreateDraft): (CreateAsset | undefined)[] {
  const photos = d.assets.filter((a) => a.kind === "image");
  const total = d.scenes.length;
  return d.scenes.map((s, i) => photos.find((a) => a.id === s.refAssetIds?.[0]) ?? photos[photos.length >= total ? i : Math.floor((i * photos.length) / total)]);
}

/** Cảnh trong bảng đã đổi ảnh sau khi AI vẽ bảng. Bảng không ghi ảnh đã dùng (tự tải lên, bản nháp cũ) thì coi như còn khớp. */
export function sheetStale(d: CreateDraft, sheetIndex: number): boolean {
  const used = d.storyboardSheets[sheetIndex]?.photos;
  if (d.imageUse !== "scenes" || !Array.isArray(used)) return false;
  const start = sheetIndex * productSpec(d.productDuration).scenesPerSheet;
  const now = scenePhotos(d).slice(start, start + used.length);
  return used.some((name, i) => name !== now[i]?.fileName);
}

export function pipeDone(id: PipeId, d: CreateDraft): boolean {
  // Đổi kịch bản sau khi tạo cảnh: mọi thứ dựng từ cảnh cũ phải làm lại. Bản nháp cũ chưa ghi khoá thì giữ nguyên.
  if (id !== "content" && d.scenesScript && d.scenesScript !== scriptKey(d)) return false;
  const spec = productSpec(d.productDuration);
  const sheets = d.storyboardSheets.slice(0, spec.sheets);
  const need = spec.sheets;
  switch (id) {
    case "content": return !!(d.scriptHook.trim() || d.scriptBody.trim() || d.scriptCta.trim() || (d.sourceMode === "script" && d.existingScript.trim()) || hasReportContent(d));
    case "scenes": return d.scenes.length > 0;
    case "sheets": return sheets.length === need && sheets.every((s, i) => s.status === "ready" && !sheetStale(d, i));
    case "videos": return sheets.length === need && sheets.every((s, i) => s.videoStatus === "ready" && !sheetStale(d, i));
    case "edit": return pipeDone("videos", d) && d.finalEdit?.status === "ready" && editMatches(d);
  }
}

/** Clip của mọi bảng theo thứ tự ghép; null khi còn bảng chưa có. */
export function finalClips(d: CreateDraft): string[] | null {
  const names = d.storyboardSheets.slice(0, productSpec(d.productDuration).sheets).flatMap((s) => (s.videoStatus === "ready" && s.videoFileName ? [s.videoFileName] : []));
  return names.length === productSpec(d.productDuration).sheets ? names : null;
}

/** Lượt dựng gần nhất dùng đúng các clip và độ phân giải hiện tại. */
export const editMatches = (d: CreateDraft) => !!d.finalEdit && finalClips(d)?.join("|") === d.finalEdit.clips.join("|")
  && (d.finalEdit.resolution ?? d.resolution) === d.resolution;

export function defaultSheetsFor(duration: ProductDuration): StoryboardSheet[] {
  return Array.from({ length: productSpec(duration).sheets }, (_, sheetIndex) => ({ sheetIndex, status: "idle" }));
}

export const isSheetIndex = (n: unknown) => Number.isInteger(n) && Number(n) >= 0 && Number(n) < MAX_CLIPS;

/** Bản nháp từ lúc một bảng còn 9–25 ô: ảnh và cảnh không khớp khuôn 4 ô nữa. */
export const isOldLayout = (scenes: StoryboardScene[]) => scenes.some((s) => (s.tileIndex ?? 0) >= SHOTS_PER_CLIP);

/** Mọi thứ trỏ tới tệp trong thư mục dự án: đổi `projectId` thì phải bỏ. */
export const projectFilesReset = (d: CreateDraft): Partial<CreateDraft> => ({
  scenes: [], scenesScript: undefined, selectedSceneId: "", storyboardSheets: defaultSheetsFor(d.productDuration), finalEdit: undefined, finalPost: undefined,
});

export function buildLocalProductScenes(draft: CreateDraft): StoryboardScene[] {
  const spec = productSpec(draft.productDuration);
  const total = spec.scenes;
  const perScene = Number((draft.productDuration / total).toFixed(2));
  const scriptLines = [
    draft.scriptHook.trim(),
    ...draft.scriptBody.split(/\n+/).map((l) => l.trim()).filter(Boolean),
    draft.scriptCta.trim(),
  ].filter(Boolean);
  const rawLines = scriptLines.length
    ? scriptLines
    : draft.sourceMode === "report"
      ? [...draft.painPoints.split(/\n+/), ...draft.contentAngle.split(/\n+/)].map((l) => l.trim()).filter(Boolean)
      : [];
  const manyScenes = draft.imageUse === "scenes";
  const topic = draft.topic.trim() || (manyScenes ? "Video của bạn" : "Sản phẩm mẫu");
  const shots = manyScenes ? [
    "Toàn cảnh mở đầu, ánh sáng tự nhiên",
    "Người đi vào khung cảnh",
    "Cận chi tiết nổi bật",
    "Khoảnh khắc trải nghiệm thật",
    "Góc nhìn từ mắt người xem",
    "Hoạt động đang diễn ra",
    "Cảm xúc của người trong khung",
    "Khung đẹp nhất đứng yên để chốt lời mời",
  ] : [
    "Cận cảnh sản phẩm góc chính diện ánh sáng studio",
    "Góc nghiêng 45 độ nổi bật chất liệu và thiết kế",
    "Bàn tay cầm và thao tác sử dụng sản phẩm thực tế",
    "Cận cảnh chi tiết hoàn thiện sắc nét",
    "Sản phẩm đặt trong không gian sử dụng hiện đại",
    "Khoảnh khắc giải quyết vấn đề của khách hàng",
    "So sánh trước và sau khi dùng sản phẩm",
    "Toàn cảnh gói sản phẩm và chốt lời kêu gọi",
  ];
  return Array.from({ length: total }, (_, idx) => {
    const lineIdx = rawLines.length ? Math.floor((idx * rawLines.length) / total) : -1;
    const isLineStart = lineIdx >= 0 && (idx === 0 || Math.floor(((idx - 1) * rawLines.length) / total) !== lineIdx);
    const narration = isLineStart ? rawLines[lineIdx] : "";
    return {
      id: randomHex(6),
      duration: perScene,
      narration,
      visualPrompt: `${topic} — Cảnh ${idx + 1}/${total}: ${shots[idx % shots.length]}`,
      motionPrompt: `Smooth cinematic camera movement, natural subtle motion: ${shots[idx % shots.length]}`,
      sheetIndex: Math.floor(idx / spec.scenesPerSheet),
      tileIndex: idx % spec.scenesPerSheet,
      mediaSource: "none",
      status: "idle",
    };
  });
}

export function buildLocalLongScenes(draft: CreateDraft, refIds: string[]): StoryboardScene[] {
  const sceneDur = Math.max(5, Math.min(10, draft.longSceneDuration || 6));
  const targetCount = Math.max(3, Math.min(40, Math.round((draft.longTargetDuration || 90) / sceneDur)));
  const scriptLines = [
    draft.scriptHook.trim(),
    ...draft.scriptBody.split(/\n+/).map((l) => l.trim()).filter(Boolean),
    draft.scriptCta.trim(),
  ].filter(Boolean);
  const lines = scriptLines.length
    ? scriptLines
    : draft.sourceMode === "report"
      ? [...draft.painPoints.split(/\n+/), ...draft.contentAngle.split(/\n+/)].map((l) => l.trim()).filter(Boolean)
      : [];
  const count = Math.max(lines.length, Math.min(targetCount, Math.max(lines.length, 4)));
  const topic = draft.topic.trim() || "Câu chuyện video dài";
  return Array.from({ length: count }, (_, idx) => {
    const text = lines[idx] || `Phân cảnh ${idx + 1}: Triển khai tiếp nội dung về ${topic}`;
    return {
      id: randomHex(6),
      duration: sceneDur,
      narration: text,
      visualPrompt: `${topic} — Phân cảnh ${idx + 1}: ${text.slice(0, 140)}, nhất quán với ảnh tham chiếu`,
      motionPrompt: "Chuyển động máy quay mượt mà chậm rãi, nhân vật và bối cảnh chuyển động tự nhiên",
      refAssetIds: [...refIds],
      imageStatus: "idle",
      videoStatus: "idle",
      mediaSource: "none",
      status: "idle",
    };
  });
}

/** Local scenes for the current flow: used when AI is off, fails or returns nothing. Long scenes reference every image asset. */
export function buildLocalScenes(draft: CreateDraft, isProduct: boolean): StoryboardScene[] {
  return isProduct
    ? buildLocalProductScenes(draft)
    : buildLocalLongScenes(draft, draft.assets.filter((a) => a.kind === "image").map((a) => a.id));
}

/** Script a storyboard is built from: the edited hook/body/cta, or, when all three are empty and the source is a pasted
 *  script, that script split into parts (`split` = true: the caller stores the parts in the draft). */
export function storyboardScript(d: CreateDraft) {
  const own = { hook: d.scriptHook.trim(), body: d.scriptBody.trim(), cta: d.scriptCta.trim() };
  if (own.hook || own.body || own.cta || d.sourceMode !== "script" || !d.existingScript.trim()) return { ...own, split: false };
  return { ...splitScript(d.existingScript), split: true };
}

/** Scene as the AI returns it (fields can be missing or loosely typed). */
export interface AiScene {
  id: string; duration: number; narration: string; visualPrompt: string;
  motionPrompt?: string; sheetIndex?: number; tileIndex?: number; suggestedAssets?: string[]; suggestedAsset?: string; refFileName?: string;
}

/** Existing script text -> hook (first line), body (middle lines) and cta (last line when there are 3+ lines). */
export function splitScript(text: string) {
  const lines = text.trim().split(/\n+/).filter(Boolean);
  return { hook: lines[0] || "", body: lines.slice(1, -1).join("\n") || lines.slice(1).join("\n"), cta: lines.length > 2 ? lines[lines.length - 1] : "" };
}

/** Normalise AI scenes into storyboard scenes for the product or long flow. */
export function mapAiScenes(scenes: AiScene[], draft: CreateDraft, imageAssets: CreateAsset[], isProduct: boolean): StoryboardScene[] {
  const spec = productSpec(draft.productDuration);
  const defaultRefIds = imageAssets.map((a) => a.id);
  return scenes.map((s, idx) => {
    if (isProduct) {
      const photo = draft.imageUse === "scenes" ? imageAssets.find((a) => a.fileName === s.refFileName) : undefined;
      return {
        id: s.id || randomHex(6),
        ...(photo && { refAssetIds: [photo.id] }),
        duration: Number(s.duration) || Number((draft.productDuration / spec.scenes).toFixed(2)),
        narration: s.narration || "",
        visualPrompt: s.visualPrompt || "",
        motionPrompt: s.motionPrompt || "Smooth cinematic camera movement, natural subtle motion",
        sheetIndex: Math.floor(idx / spec.scenesPerSheet),
        tileIndex: idx % spec.scenesPerSheet,
        mediaSource: "none",
        status: "idle",
      };
    }
    const matchedRefs = imageAssets
      .filter((a) => (s.suggestedAssets || []).some((name) => a.name.toLowerCase().includes(name.toLowerCase())))
      .map((a) => a.id);
    return {
      id: s.id || randomHex(6),
      duration: Math.max(5, Math.min(10, Math.round(Number(s.duration) || draft.longSceneDuration))),
      narration: s.narration || "",
      visualPrompt: s.visualPrompt || "",
      motionPrompt: s.motionPrompt || "Smooth cinematic camera movement, natural motion",
      refAssetIds: matchedRefs.length ? matchedRefs : [...defaultRefIds],
      imageStatus: "idle",
      videoStatus: "idle",
      mediaSource: "none",
      status: "idle",
    };
  });
}
