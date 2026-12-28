// Pure storyboard and pipeline rules of the "Tạo video" page: durations, grid sizes, which pipeline step is done,
// and the local fallback scenes. No React here, so it can be unit-tested and reused (e.g. by a future CLI or API).
import { randomHex } from "./ids.ts";
import type { CreateAsset, CreateDraft, ProductDuration, StoryboardScene, StoryboardSheet, TransitionStyle } from "./api";

export const PRODUCT_DURATIONS: { sec: ProductDuration; grid: 3 | 4 | 5; sheets: 1 | 2; scenesPerSheet: 9 | 16 | 25; scenes: 9 | 16 | 25 | 32; hint: string }[] = [
  { sec: 10, grid: 3, sheets: 1, scenesPerSheet: 9, scenes: 9, hint: "1 bảng 3×3 · 9 cảnh" },
  { sec: 15, grid: 3, sheets: 1, scenesPerSheet: 9, scenes: 9, hint: "1 bảng 3×3 · 9 cảnh" },
  { sec: 30, grid: 4, sheets: 1, scenesPerSheet: 16, scenes: 16, hint: "1 bảng 4×4 · 16 cảnh" },
  { sec: 60, grid: 5, sheets: 1, scenesPerSheet: 25, scenes: 25, hint: "1 bảng 5×5 · 25 cảnh" },
];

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

export const TRANSITIONS: { id: TransitionStyle; label: string }[] = [
  { id: "auto", label: "Tự động đa dạng (Trượt / Quét / Mờ dần)" },
  { id: "fade", label: "Mờ dần mượt (Fade)" },
  { id: "slide", label: "Trượt ngang (Slide)" },
  { id: "wipe", label: "Quét khung (Wipe)" },
  { id: "none", label: "Cắt thẳng (Không hiệu ứng)" },
];

// Luồng sản phẩm chạy tự động theo thứ tự này; mỗi bước tự biết mình đã xong chưa từ dữ liệu bản nháp.
export type PipeId = "content" | "scenes" | "sheets" | "videos" | "export";
export const PIPE_STEPS: { id: PipeId; label: string; page: 1 | 2 | 3 | 4 }[] = [
  { id: "content", label: "Lên content", page: 1 },
  { id: "scenes", label: "Tạo cảnh + prompt video", page: 2 },
  { id: "sheets", label: "Ảnh storyboard", page: 3 },
  { id: "videos", label: "Video AI (prompt + ảnh storyboard)", page: 4 },
  { id: "export", label: "Thêm phụ đề, logo & xuất MP4", page: 4 },
];

export function hasReportContent(d: CreateDraft): boolean {
  return d.sourceMode === "report" && !!(d.reportBrief || d.painPoints.trim() || d.contentAngle.trim() || d.targetAudience.trim());
}

/** Kịch bản mà bộ cảnh được tạo ra từ đó. */
export const scriptKey = (d: CreateDraft) => JSON.stringify([d.scriptHook, d.scriptBody, d.scriptCta, d.existingScript]);

export function pipeDone(id: PipeId, d: CreateDraft): boolean {
  // Đổi kịch bản sau khi tạo cảnh: mọi thứ dựng từ cảnh cũ phải làm lại. Bản nháp cũ chưa ghi khoá thì giữ nguyên.
  if (id !== "content" && d.scenesScript && d.scenesScript !== scriptKey(d)) return false;
  const spec = productSpec(d.productDuration);
  const sheets = d.storyboardSheets.slice(0, spec.sheets);
  const need = spec.sheets;
  switch (id) {
    case "content": return !!(d.scriptHook.trim() || d.scriptBody.trim() || d.scriptCta.trim() || (d.sourceMode === "script" && d.existingScript.trim()) || hasReportContent(d));
    case "scenes": return d.scenes.length > 0;
    case "sheets": return sheets.length === need && sheets.every((s) => s.status === "ready");
    case "videos": return sheets.length === need && sheets.every((s) => s.videoStatus === "ready");
    case "export": return !!d.exportedFile;
  }
}

/** Video mới hoặc ảnh storyboard mới: bản dựng cũ không còn khớp. */
export const NO_EDIT = { editJobId: undefined, editFileName: undefined, editStatus: undefined, editError: undefined } as const;

/** Tên tệp bản dựng của mọi bảng khi dùng được để xuất, không thì null. */
export function editedClips(d: CreateDraft): string[] | null {
  const need = productSpec(d.productDuration).sheets;
  const files = d.storyboardSheets.slice(0, need).flatMap((s) => (s.editStatus === "ready" && s.editFileName ? [s.editFileName] : []));
  return !d.useOriginalVideo && files.length === need ? files : null;
}

export function defaultSheetsFor(duration: ProductDuration): StoryboardSheet[] {
  return productSpec(duration).sheets === 2
    ? [{ sheetIndex: 0, status: "idle" }, { sheetIndex: 1, status: "idle" }]
    : [{ sheetIndex: 0, status: "idle" }];
}

/** Mọi thứ trỏ tới tệp trong thư mục dự án: đổi `projectId` thì phải bỏ. */
export const projectFilesReset = (d: CreateDraft): Partial<CreateDraft> => ({
  scenes: [], scenesScript: undefined, selectedSceneId: "", storyboardSheets: defaultSheetsFor(d.productDuration),
  logoAssetId: "", musicFileName: "", musicLabel: "", exportedFile: "",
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
  const topic = draft.topic.trim() || "Sản phẩm mẫu";
  const shots = [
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
      sheetIndex: Math.floor(idx / spec.scenesPerSheet) as 0 | 1,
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
  motionPrompt?: string; sheetIndex?: number; tileIndex?: number; suggestedAssets?: string[]; suggestedAsset?: string;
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
      return {
        id: s.id || randomHex(6),
        duration: Number(s.duration) || Number((draft.productDuration / spec.scenes).toFixed(2)),
        narration: s.narration || "",
        visualPrompt: s.visualPrompt || "",
        motionPrompt: s.motionPrompt || "Smooth cinematic camera movement, natural subtle motion",
        sheetIndex: Math.floor(idx / spec.scenesPerSheet) as 0 | 1,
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
