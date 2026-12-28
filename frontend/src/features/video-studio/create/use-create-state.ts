import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { type BrowserAiStatus, type Capabilities, type CreateDraft, type Job, type StoryboardScene, type StoryboardSheet } from "../api";
import { productSpec, PIPE_STEPS, pipeDone, type PipeId } from "../storyboard";
import type { Watched } from "../use-job";

// Page state, values derived from the draft, and the small draft mutators every other part uses.
export interface CreateVideoProps {
  draft: CreateDraft;
  setDraft: Dispatch<SetStateAction<CreateDraft>>;
  capabilities?: Capabilities;
  scriptBrowserAi?: BrowserAiStatus;
  imageBrowserAi?: BrowserAiStatus;
  videoBrowserAi?: BrowserAiStatus;
  watched: Watched | null;
  finished: Job | null;
  jobLog: string;
  jobMessage: { text: string; error?: boolean };
  onStartJob: (job: Watched, message: string) => void;
  onJobError: (message: string) => void;
  onOpenInEdit: (exportedFile: string, topic: string) => void;
  onNewProject?: () => void;
}

export function useCreateState({
  draft, setDraft: setDraftProp, capabilities, scriptBrowserAi, imageBrowserAi, videoBrowserAi, watched, finished, jobLog, jobMessage,
  onStartJob, onJobError, onOpenInEdit, onNewProject,
}: CreateVideoProps) {

  // Pipeline chạy qua nhiều await: các bước đọc bản nháp mới nhất qua ref (cập nhật ngay khi setDraft), không đọc `draft` cũ của lần render.
  const draftRef = useRef(draft);
  draftRef.current = draft;
  // "Dự án mới" dựng lại màn hình này: kết quả về muộn của màn cũ không được ghi vào bản nháp mới.
  const gone = useRef(false);
  const setDraft: Dispatch<SetStateAction<CreateDraft>> = (u) => {
    if (gone.current) return;
    const apply = (d: CreateDraft) => (typeof u === "function" ? u(d) : u);
    draftRef.current = apply(draftRef.current);
    // Đưa hàm cập nhật lên trang cha, không đưa cả object: cập nhật của trang cha chưa render lại không bị ghi đè.
    setDraftProp(apply);
  };
  const [pipeRun, setPipeRun] = useState<PipeId | "">("");
  const [pipeErr, setPipeErr] = useState<Partial<Record<PipeId, string>>>({});
  const [busyAction, setBusyAction] = useState("");
  const [activeSheetTab, setActiveSheetTab] = useState<0 | 1>(0);
  const [longPreviewTab, setLongPreviewTab] = useState<"video" | "image">("video");
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>({ text: "" });
  const productInputRef = useRef<HTMLInputElement>(null);
  const sheetUploadRef = useRef<HTMLInputElement>(null);
  const uploadSheetTargetRef = useRef<0 | 1>(0);
  const cancelBatchRef = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      cancelBatchRef.current = true;
    };
  }, []);
  const canAiScript = capabilities?.scriptAI ?? false;
  const canAiImage = capabilities?.aiImage ?? false;
  const canAiVideo = capabilities?.videoAi ?? false;
  const isExporting = !!watched && !finished;
  const isProduct = draft.createType === "product";
  const isLong = draft.createType === "long";
  const logoAsset = draft.assets.find((a) => a.id === draft.logoAssetId) || null;
  const mediaAssets = draft.assets.filter((a) => a.kind !== "logo");
  const imageAssets = draft.assets.filter((a) => a.kind === "image");
  const prodSpec = productSpec(draft.productDuration);
  const expectedGrid = prodSpec.grid;
  const gridLabel = prodSpec.gridLabel;
  const scenesPerSheet = prodSpec.scenesPerSheet;
  const expectedSheets = prodSpec.sheets;
  const expectedProductScenes = prodSpec.scenes;
  const totalDuration = Number(draft.scenes.reduce((sum, sc) => sum + (Number(sc.duration) || 0), 0).toFixed(1));
  const selectedScene = draft.scenes.find((s) => s.id === draft.selectedSceneId) || draft.scenes[0] || null;
  // Long video sequential pipeline counters
  const longImagesReady = draft.scenes.filter((s) => !!s.sceneImageFileName).length;
  const longVideosReady = draft.scenes.filter((s) => !!s.sceneVideoFileName && !s.videoStale).length;
  const allLongImagesReady = draft.scenes.length > 0 && longImagesReady === draft.scenes.length;
  // Product storyboard counters
  const sheetsReady = draft.storyboardSheets.slice(0, expectedSheets).filter((sh) => sh.status === "ready").length;
  const allProductVideosReady = draft.storyboardSheets.slice(0, expectedSheets).filter((sh) => sh.videoStatus === "ready" && sh.videoFileName).length === expectedSheets;
  const productTilesReady = draft.scenes.filter((s) => !!s.mediaFileName).length;
  const capScript = { text: canAiScript ? scriptBrowserAi?.providerLabel || "Browser AI" : "Nhập tay", off: !canAiScript };
  const capImage = { text: canAiImage ? imageBrowserAi?.providerLabel || "Browser AI" : "Chưa cấu hình", off: !canAiImage };
  const capVideo = { text: canAiVideo ? videoBrowserAi?.providerLabel || "Browser AI" : "Chưa cấu hình", off: !canAiVideo };
  const steps = isProduct
    ? [
        { id: 1 as const, label: "Ảnh mẫu & content", caps: [capScript] },
        { id: 2 as const, label: `Storyboard (${expectedProductScenes} cảnh)`, caps: [capScript] },
        { id: 3 as const, label: expectedSheets === 2 ? `2 bảng ảnh ${gridLabel}` : `Ảnh storyboard ${gridLabel}`, caps: [capImage] },
        { id: 4 as const, label: "Xem trước & xuất", caps: [capVideo] },
      ]
    : [
        { id: 1 as const, label: "Kịch bản & ảnh mẫu", caps: [capScript] },
        { id: 2 as const, label: "Tạo các scene", caps: [capScript] },
        { id: 3 as const, label: "Tạo ảnh → Tạo video", caps: [capImage, capVideo] },
        { id: 4 as const, label: "Ghép & edit video dài", caps: [] as { text: string; off: boolean }[] },
      ];
  const patchDraft = (patch: Partial<CreateDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const updateScene = (id: string, patch: Partial<StoryboardScene>) =>
    setDraft((d) => ({ ...d, scenes: d.scenes.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
  const updateSheet = (sheetIndex: 0 | 1, patch: Partial<StoryboardSheet>) =>
    setDraft((d) => {
      const next = [...d.storyboardSheets];
      while (next.length <= sheetIndex) next.push({ sheetIndex: next.length as 0 | 1, status: "idle" });
      next[sheetIndex] = { ...next[sheetIndex], ...patch };
      return { ...d, storyboardSheets: next };
    });
  const fail = (text: string) => { setNotice({ text, error: true }); return text; };

  /** Các bước tạo trả về chuỗi lỗi ("" = thành công) để pipeline biết dừng ở đâu. */
  const pipeBusy = !!pipeRun || !!busyAction;
  const aspectClass = draft.format === "16:9" ? "ratio169" : draft.format === "1:1" ? "ratio11" : "ratio916";
  // Scenes displayed in Step 2 for Product mode (grouped by Sheet 0 / Sheet 1 for clean navigation)
  const visibleProductStart = activeSheetTab * scenesPerSheet;
  const visibleProductScenes = draft.scenes.slice(visibleProductStart, visibleProductStart + scenesPerSheet);
  const pipeDoneCount = PIPE_STEPS.filter((st) => pipeDone(st.id, draft)).length;

  return {
    draftRef,
    setDraft,
    pipeRun,
    setPipeRun,
    pipeErr,
    setPipeErr,
    busyAction,
    setBusyAction,
    activeSheetTab,
    setActiveSheetTab,
    longPreviewTab,
    setLongPreviewTab,
    notice,
    setNotice,
    productInputRef,
    sheetUploadRef,
    uploadSheetTargetRef,
    cancelBatchRef,
    canAiScript,
    canAiImage,
    canAiVideo,
    isExporting,
    isProduct,
    isLong,
    logoAsset,
    mediaAssets,
    imageAssets,
    prodSpec,
    expectedGrid,
    gridLabel,
    scenesPerSheet,
    expectedSheets,
    expectedProductScenes,
    totalDuration,
    selectedScene,
    longImagesReady,
    longVideosReady,
    allLongImagesReady,
    sheetsReady,
    allProductVideosReady,
    productTilesReady,
    capScript,
    capImage,
    capVideo,
    steps,
    patchDraft,
    updateScene,
    updateSheet,
    fail,
    pipeBusy,
    aspectClass,
    visibleProductStart,
    visibleProductScenes,
    pipeDoneCount,
    draft,
    setDraftProp,
    capabilities,
    scriptBrowserAi,
    imageBrowserAi,
    videoBrowserAi,
    watched,
    finished,
    jobLog,
    jobMessage,
    onStartJob,
    onJobError,
    onOpenInEdit,
    onNewProject,
  };
}
