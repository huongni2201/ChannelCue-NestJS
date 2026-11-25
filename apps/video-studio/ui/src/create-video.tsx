import { useRef, useState, type ChangeEvent, type Dispatch, type SetStateAction } from "react";
import {
  call, randomHex, rel, uploadCreateAsset,
  type BrowserAiStatus, type Capabilities, type CreateAsset, type CreateDraft, type CreateVideoType, type Job,
  type ProductDuration, type StoryboardScene, type StoryboardSheet, type TransitionStyle,
} from "./api";
import { Icon, type IconName } from "./components/icons";
import { Alert, Badge, Button, Card, cn, LinkButton, SectionHeader, Switch } from "./components/ui";
import type { Watched } from "./use-job";

const FLOW_TYPES: { id: CreateVideoType; title: string; badge: string; desc: string; icon: IconName }[] = [
  {
    id: "product",
    title: "Video tạo sản phẩm",
    badge: "Storyboard 3×3 / 4×4 / 5×5",
    desc: "Bắt buộc có ảnh mẫu → AI lên content, tạo storyboard 3×3 (9 cảnh cho 10/15s) 4×4 (16 cảnh cho 30s) hoặc 5×5 (25 cảnh cho 60s).",
    icon: "grid",
  },
  {
    id: "long",
    title: "Video dài",
    badge: "5–10s / scene",
    desc: "AI tạo các scene → lần lượt tạo ảnh từng scene từ ảnh tham chiếu → tạo video 5–10s/scene → ghép thành video dài.",
    icon: "clapperboard",
  },
];

const PRODUCT_DURATIONS: { sec: ProductDuration; grid: 3 | 4 | 5; sheets: 1 | 2; scenesPerSheet: 9 | 16 | 25; scenes: 9 | 16 | 25 | 32; hint: string }[] = [
  { sec: 10, grid: 3, sheets: 1, scenesPerSheet: 9, scenes: 9, hint: "1 bảng 3×3 · 9 cảnh" },
  { sec: 15, grid: 3, sheets: 1, scenesPerSheet: 9, scenes: 9, hint: "1 bảng 3×3 · 9 cảnh" },
  { sec: 30, grid: 4, sheets: 1, scenesPerSheet: 16, scenes: 16, hint: "1 bảng 4×4 · 16 cảnh" },
  { sec: 60, grid: 5, sheets: 1, scenesPerSheet: 25, scenes: 25, hint: "1 bảng 5×5 · 25 cảnh" },
];

function productSpec(duration: ProductDuration) {
  const row = PRODUCT_DURATIONS.find((d) => d.sec === duration) || PRODUCT_DURATIONS[2];
  return {
    ...row,
    gridLabel: `${row.grid}×${row.grid}`,
  };
}

const LONG_DURATION_PRESETS = [60, 90, 120, 180, 300];
const LONG_SCENE_DURATIONS = [5, 6, 8, 10];

const FORMATS: { id: CreateDraft["format"]; label: string }[] = [
  { id: "9:16", label: "9:16 Dọc (TikTok / Reels / Shorts)" },
  { id: "1:1", label: "1:1 Vuông (Facebook / Feed)" },
  { id: "16:9", label: "16:9 Ngang (YouTube)" },
];

const TRANSITIONS: { id: TransitionStyle; label: string }[] = [
  { id: "auto", label: "Tự động đa dạng (Trượt / Quét / Mờ dần)" },
  { id: "fade", label: "Mờ dần mượt (Fade)" },
  { id: "slide", label: "Trượt ngang (Slide)" },
  { id: "wipe", label: "Quét khung (Wipe)" },
  { id: "none", label: "Cắt thẳng (Không hiệu ứng)" },
];

interface Props {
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
}

// Luồng sản phẩm chạy tự động theo thứ tự này; mỗi bước tự biết mình đã xong chưa từ dữ liệu bản nháp.
type PipeId = "content" | "scenes" | "sheets" | "videos" | "export";
const PIPE_STEPS: { id: PipeId; label: string; page: 1 | 2 | 3 | 4 }[] = [
  { id: "content", label: "Lên content", page: 1 },
  { id: "scenes", label: "Tạo cảnh + prompt video", page: 2 },
  { id: "sheets", label: "Ảnh storyboard", page: 3 },
  { id: "videos", label: "Video AI (prompt + ảnh storyboard)", page: 4 },
  { id: "export", label: "Thêm phụ đề, logo & xuất MP4", page: 4 },
];

function hasReportContent(d: CreateDraft): boolean {
  return d.sourceMode === "report" && !!(d.reportBrief || d.painPoints.trim() || d.contentAngle.trim() || d.targetAudience.trim());
}

function pipeDone(id: PipeId, d: CreateDraft): boolean {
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

function defaultSheetsFor(duration: ProductDuration): StoryboardSheet[] {
  return productSpec(duration).sheets === 2
    ? [{ sheetIndex: 0, status: "idle" }, { sheetIndex: 1, status: "idle" }]
    : [{ sheetIndex: 0, status: "idle" }];
}

function buildLocalProductScenes(draft: CreateDraft): StoryboardScene[] {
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

function buildLocalLongScenes(draft: CreateDraft, refIds: string[]): StoryboardScene[] {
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

export function CreateVideo({
  draft, setDraft: setDraftProp, capabilities, scriptBrowserAi, imageBrowserAi, videoBrowserAi, watched, finished, jobLog, jobMessage,
  onStartJob, onJobError, onOpenInEdit,
}: Props) {
  // Pipeline chạy qua nhiều await: các bước đọc bản nháp mới nhất qua ref (cập nhật ngay khi setDraft), không đọc `draft` cũ của lần render.
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const setDraft: Dispatch<SetStateAction<CreateDraft>> = (u) => {
    const next = typeof u === "function" ? u(draftRef.current) : u;
    draftRef.current = next;
    setDraftProp(next);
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

  const canAiScript = capabilities?.aiKichBan ?? false;
  const canAiImage = capabilities?.anhAi ?? false;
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
  const longVideosReady = draft.scenes.filter((s) => !!s.sceneVideoFileName).length;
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

  function switchFlowType(nextType: CreateVideoType) {
    setNotice({ text: "" });
    setDraft((d) => ({
      ...d,
      createType: nextType,
      step: 1,
      format: nextType === "long" && d.format === "9:16" && d.scenes.length === 0 ? "16:9" : d.format,
      targetDuration: nextType === "product" ? d.productDuration : nextType === "long" ? d.longTargetDuration : d.targetDuration,
    }));
  }

  function changeProductDuration(sec: ProductDuration) {
    setActiveSheetTab(0);
    setDraft((d) => {
      const prevSpec = productSpec(d.productDuration);
      const nextSpec = productSpec(sec);
      const layoutChanged = prevSpec.grid !== nextSpec.grid || prevSpec.sheets !== nextSpec.sheets;
      const nextScenes = layoutChanged
        ? []
        : d.scenes.map((sc) => ({ ...sc, duration: Number((sec / Math.max(1, d.scenes.length)).toFixed(2)) }));
      return {
        ...d,
        productDuration: sec,
        targetDuration: sec,
        storyboardSheets: defaultSheetsFor(sec),
        scenes: nextScenes,
        selectedSceneId: nextScenes[0]?.id || "",
        exportedFile: "",
      };
    });
  }

  async function handleUploadFiles(event: ChangeEvent<HTMLInputElement>, asLogo: boolean) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length) return;
    setBusyAction("upload");
    setNotice({ text: `Đang tải ${files.length} tệp tư liệu…` });
    const uploaded: CreateAsset[] = [];
    const errors: string[] = [];
    for (const file of files) {
      try {
        const res = await uploadCreateAsset(draft.projectId, file);
        uploaded.push({
          id: randomHex(6),
          name: res.ten,
          fileName: res.fileName,
          kind: asLogo ? "logo" : res.kind,
          url: res.url,
        });
      } catch (e) {
        errors.push(`${file.name}: ${(e as Error).message}`);
      }
    }
    if (uploaded.length) {
      const newImageIds = uploaded.filter((a) => a.kind === "image").map((a) => a.id);
      setDraft((d) => ({
        ...d,
        assets: asLogo
          ? [...d.assets.filter((a) => a.kind !== "logo"), uploaded[0]]
          : [...d.assets, ...uploaded],
        logoAssetId: asLogo ? uploaded[0].id : d.logoAssetId,
        scenes: !asLogo && newImageIds.length && d.createType === "long"
          ? d.scenes.map((s) => ({ ...s, refAssetIds: s.refAssetIds?.length ? s.refAssetIds : [...newImageIds] }))
          : d.scenes,
      }));
    }
    setNotice(errors.length
      ? { text: `Tải xong ${uploaded.length} tệp. Lỗi: ${errors.join("; ")}`, error: true }
      : { text: `Đã thêm ${uploaded.length} tệp vào bản nháp.` });
    setBusyAction("");
  }

  async function handleUploadSheet(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const sheetIndex = uploadSheetTargetRef.current;
    const spec = productSpec(draftRef.current.productDuration);
    setBusyAction(`sheet-${sheetIndex}`);
    updateSheet(sheetIndex, { status: "generating", error: undefined });
    setNotice({ text: `Đang tải ảnh Storyboard ${spec.gridLabel} (Bảng ${sheetIndex + 1}) và tự động cắt thành ${spec.scenesPerSheet} cảnh…` });
    try {
      const uploaded = await uploadCreateAsset(draftRef.current.projectId, file);
      const sliced = await call<{
        sheetIndex: 0 | 1;
        sheetFileName: string;
        sheetUrl: string;
        tiles: { index: number; row: number; col: number; fileName: string; url: string }[];
      }>("create/storyboard-slice", {
        projectId: draftRef.current.projectId,
        sheetIndex,
        gridSize: spec.grid,
        targetDuration: draftRef.current.productDuration,
        fileName: uploaded.fileName,
      });
      applySheetResult(sheetIndex, sliced);
      setNotice({ text: `Đã cắt Storyboard ${sheetIndex + 1} thành ${spec.scenesPerSheet} cảnh riêng biệt.` });
    } catch (e) {
      const msg = (e as Error).message;
      updateSheet(sheetIndex, { status: "error", error: msg });
      setNotice({ text: msg, error: true });
    }
    setBusyAction("");
  }

  function applySheetResult(
    sheetIndex: 0 | 1,
    res: { sheetFileName: string; sheetUrl: string; tiles: { index: number; fileName: string; url: string }[] },
  ) {
    // Ảnh storyboard mới → video cũ không còn khớp.
    updateSheet(sheetIndex, {
      fileName: res.sheetFileName, url: res.sheetUrl, status: "ready", error: undefined,
      videoFileName: undefined, videoUrl: undefined, videoStatus: "idle", videoError: undefined,
    });
    const perSheet = productSpec(draftRef.current.productDuration).scenesPerSheet;
    const startIdx = sheetIndex * perSheet;
    setDraft((d) => ({
      ...d,
      scenes: d.scenes.map((sc, idx) => {
        if (idx < startIdx || idx >= startIdx + perSheet) return sc;
        const tile = res.tiles[idx - startIdx];
        if (!tile) return sc;
        return {
          ...sc,
          sheetIndex,
          tileIndex: idx - startIdx,
          mediaSource: "storyboard-tile",
          assetId: undefined,
          mediaFileName: tile.fileName,
          mediaUrl: tile.url,
          mediaKind: "image",
          status: "ready",
          error: undefined,
        };
      }),
    }));
  }

  function removeAsset(assetId: string) {
    setDraft((d) => ({
      ...d,
      assets: d.assets.filter((a) => a.id !== assetId),
      logoAssetId: d.logoAssetId === assetId ? "" : d.logoAssetId,
      scenes: d.scenes.map((s) => ({
        ...s,
        refAssetIds: s.refAssetIds ? s.refAssetIds.filter((x) => x !== assetId) : undefined,
        ...(s.assetId === assetId ? { assetId: undefined, mediaFileName: undefined, mediaUrl: undefined, mediaKind: undefined, mediaSource: "none" as const, status: "idle" as const } : {}),
      })),
    }));
  }

  function toggleReportChip(kind: "pain" | "angle", item: string) {
    setDraft((d) => {
      if (kind === "pain") {
        const next = d.selectedPains.includes(item) ? d.selectedPains.filter((x) => x !== item) : [...d.selectedPains, item];
        return { ...d, selectedPains: next, painPoints: next.join("\n") };
      }
      const next = d.selectedAngles.includes(item) ? d.selectedAngles.filter((x) => x !== item) : [...d.selectedAngles, item];
      return { ...d, selectedAngles: next, contentAngle: next.join("\n") };
    });
  }

  function toggleSceneRef(sceneId: string, assetId: string) {
    setDraft((d) => ({
      ...d,
      scenes: d.scenes.map((s) => {
        if (s.id !== sceneId) return s;
        const curr = s.refAssetIds || [];
        const next = curr.includes(assetId) ? curr.filter((x) => x !== assetId) : [...curr, assetId];
        return { ...s, refAssetIds: next };
      }),
    }));
  }

  const fail = (text: string) => { setNotice({ text, error: true }); return text; };

  /** Các bước tạo trả về chuỗi lỗi ("" = thành công) để pipeline biết dừng ở đâu. */
  async function generateScript(): Promise<string> {
    const draft = draftRef.current;
    const imageAssets = draft.assets.filter((a) => a.kind === "image");
    if (isProduct && imageAssets.length === 0) {
      return fail("Video tạo sản phẩm bắt buộc phải tải ít nhất 1 ảnh mẫu sản phẩm trước khi AI lên content.");
    }
    if (!canAiScript) {
      return fail("Chưa cấu hình AI trình duyệt ở Cài đặt (hoặc GEMINI_API_KEY). Bạn có thể tự nhập kịch bản bên dưới.");
    }
    if (!draft.topic.trim() && !draft.existingScript.trim()) {
      return fail("Nhập tên sản phẩm / chủ đề hoặc dán kịch bản có sẵn trước.");
    }
    setBusyAction("script");
    setNotice({
      text: isProduct
        ? `AI đang xem ${imageAssets.length} ảnh mẫu và lên content cho video sản phẩm ${draft.productDuration}s…`
        : `AI đang viết kịch bản video dài (~${draft.longTargetDuration}s)…`,
    });
    try {
      const res = await call<{ hook: string; body: string; cta: string }>("create/script", {
        createType: draft.createType,
        projectId: draft.projectId,
        referenceFileNames: imageAssets.map((a) => a.fileName),
        sourceMode: draft.sourceMode,
        topic: draft.topic,
        targetAudience: draft.targetAudience,
        painPoints: draft.painPoints,
        contentAngle: draft.contentAngle,
        existingScript: draft.sourceMode === "script" ? draft.existingScript : "",
        format: draft.format,
        targetDuration: isProduct ? draft.productDuration : draft.longTargetDuration,
        sceneDuration: draft.longSceneDuration,
        language: draft.language,
      });
      patchDraft({ scriptHook: res.hook, scriptBody: res.body, scriptCta: res.cta });
      setNotice({ text: "AI đã lên xong content. Bạn có thể chỉnh trực tiếp rồi bấm tạo storyboard / scene." });
      setBusyAction("");
      return "";
    } catch (e) {
      setBusyAction("");
      return fail((e as Error).message);
    }
  }

  async function generateStoryboard(): Promise<string> {
    const draft = draftRef.current;
    const imageAssets = draft.assets.filter((a) => a.kind === "image");
    if (isProduct && imageAssets.length === 0) {
      return fail("Video tạo sản phẩm bắt buộc phải có ít nhất 1 ảnh mẫu sản phẩm.");
    }
    let hook = draft.scriptHook.trim();
    let body = draft.scriptBody.trim();
    let cta = draft.scriptCta.trim();
    if (!hook && !body && !cta) {
      if (draft.sourceMode === "script" && draft.existingScript.trim()) {
        const lines = draft.existingScript.trim().split(/\n+/).filter(Boolean);
        hook = lines[0] || "";
        body = lines.slice(1, -1).join("\n") || lines.slice(1).join("\n");
        cta = lines.length > 2 ? lines[lines.length - 1] : "";
        patchDraft({ scriptHook: hook, scriptBody: body, scriptCta: cta });
      } else if (!draft.topic.trim() && !hasReportContent(draft)) {
        return fail("Nhập chủ đề hoặc viết kịch bản trước khi tạo danh sách cảnh.");
      }
    }

    const defaultRefIds = imageAssets.map((a) => a.id);
    const spec = productSpec(draft.productDuration);

    if (!canAiScript) {
      const scenes = isProduct ? buildLocalProductScenes(draft) : buildLocalLongScenes(draft, defaultRefIds);
      setActiveSheetTab(0);
      patchDraft({
        scenes,
        selectedSceneId: scenes[0]?.id || "",
        storyboardSheets: isProduct ? defaultSheetsFor(draft.productDuration) : draft.storyboardSheets,
        step: 2,
      });
      setNotice({
        text: isProduct
          ? `Đã chia ${scenes.length} cảnh (${spec.sheets} bảng storyboard ${spec.gridLabel} · chế độ cục bộ).`
          : `Đã tạo ${scenes.length} phân cảnh video dài (${draft.longSceneDuration}s/scene · chế độ cục bộ).`,
      });
      return "";
    }

    setBusyAction("storyboard");
    setNotice({
      text: isProduct
        ? `AI đang tạo ${spec.scenes} cảnh cho ${spec.sheets} bảng storyboard ${spec.gridLabel} (${draft.productDuration}s)…`
        : `AI đang chia kịch bản video dài thành các scene (5–10s/scene)…`,
    });
    try {
      const res = await call<{
        scenes: {
          id: string; duration: number; narration: string; visualPrompt: string;
          motionPrompt?: string; sheetIndex?: number; tileIndex?: number; suggestedAssets?: string[]; suggestedAsset?: string;
        }[];
      }>("create/storyboard", {
        createType: draft.createType,
        projectId: draft.projectId,
        referenceFileNames: imageAssets.map((a) => a.fileName),
        topic: draft.topic,
        targetAudience: draft.targetAudience,
        painPoints: draft.painPoints,
        contentAngle: draft.contentAngle,
        format: draft.format,
        targetDuration: isProduct ? draft.productDuration : draft.longTargetDuration,
        sceneDuration: draft.longSceneDuration,
        hook,
        body,
        cta,
        assets: imageAssets.map((a) => ({ name: a.name, kind: a.kind })),
      });

      const mapped: StoryboardScene[] = (res.scenes || []).map((s, idx) => {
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

      const finalScenes = mapped.length
        ? mapped
        : (isProduct ? buildLocalProductScenes(draft) : buildLocalLongScenes(draft, defaultRefIds));
      setActiveSheetTab(0);
      patchDraft({
        scenes: finalScenes,
        selectedSceneId: finalScenes[0]?.id || "",
        storyboardSheets: isProduct ? defaultSheetsFor(draft.productDuration) : draft.storyboardSheets,
        step: 2,
      });
      setNotice({
        text: isProduct
          ? `Đã tạo ${finalScenes.length} cảnh cho ${spec.sheets} bảng storyboard ${spec.gridLabel} (${draft.productDuration}s).`
          : `Đã tạo ${finalScenes.length} scene video dài (mỗi scene 5–10s).`,
      });
    } catch (e) {
      const fallback = isProduct ? buildLocalProductScenes(draft) : buildLocalLongScenes(draft, defaultRefIds);
      setActiveSheetTab(0);
      patchDraft({
        scenes: fallback,
        selectedSceneId: fallback[0]?.id || "",
        storyboardSheets: isProduct ? defaultSheetsFor(draft.productDuration) : draft.storyboardSheets,
        step: 2,
      });
      setBusyAction("");
      return fail(`AI chia cảnh lỗi (${(e as Error).message}), đã tự tạo danh sách cảnh cục bộ để bạn chỉnh tiếp.`);
    }
    setBusyAction("");
    return "";
  }

  async function generateStoryboardSheet(sheetIndex: 0 | 1): Promise<string> {
    const draft = draftRef.current;
    const spec = productSpec(draft.productDuration);
    const imageAssets = draft.assets.filter((a) => a.kind === "image");
    if (imageAssets.length === 0) {
      return fail(`Cần ít nhất 1 ảnh mẫu sản phẩm để tạo storyboard ${spec.gridLabel}.`);
    }
    if (!canAiImage) {
      return fail(`Chưa cấu hình Browser AI web ở Cài đặt để tạo ảnh Storyboard ${spec.gridLabel} (hoặc dùng nút tải ảnh ${spec.gridLabel} có sẵn để cắt).`);
    }
    const slice = draft.scenes.slice(sheetIndex * spec.scenesPerSheet, (sheetIndex + 1) * spec.scenesPerSheet);
    if (!slice.length) return fail(`Chưa có cảnh cho Bảng ${sheetIndex + 1}.`);

    setBusyAction(`sheet-${sheetIndex}`);
    updateSheet(sheetIndex, { status: "generating", error: undefined });
    setNotice({ text: `Đang tạo ảnh Storyboard ${spec.gridLabel} (Bảng ${sheetIndex + 1}/${spec.sheets}) từ ảnh mẫu và tự cắt thành ${spec.scenesPerSheet} cảnh…` });
    try {
      const res = await call<{
        sheetIndex: 0 | 1;
        sheetFileName: string;
        sheetUrl: string;
        tiles: { index: number; row: number; col: number; fileName: string; url: string }[];
      }>("create/storyboard-sheet", {
        projectId: draft.projectId,
        sheetIndex,
        gridSize: spec.grid,
        targetDuration: draft.productDuration,
        format: draft.format,
        topic: draft.topic,
        referenceFileNames: imageAssets.map((a) => a.fileName),
        scenes: slice.map((s) => ({ id: s.id, visualPrompt: s.visualPrompt, narration: s.narration })),
      });
      applySheetResult(sheetIndex, res);
      setNotice({ text: `Đã tạo và cắt xong Bảng Storyboard ${sheetIndex + 1} (${spec.scenesPerSheet} cảnh).` });
      setBusyAction("");
      return "";
    } catch (e) {
      const msg = (e as Error).message;
      updateSheet(sheetIndex, { status: "error", error: msg });
      setBusyAction("");
      return fail(`Bảng ${sheetIndex + 1} gặp lỗi: ${msg}`);
    }
  }

  // Bước 4 (sản phẩm): đưa prompt video của các cảnh trong bảng + ảnh storyboard (3×3 / 4×4 / 5×5) cho AI video đã chọn.
  async function generateSheetVideo(sheetIndex: 0 | 1): Promise<string> {
    const draft = draftRef.current;
    const spec = productSpec(draft.productDuration);
    const sheet = draft.storyboardSheets[sheetIndex];
    if (!canAiVideo) return fail("Chưa cấu hình Browser AI web ở Cài đặt để tạo video AI.");
    if (!sheet?.fileName) return fail(`Bảng ${sheetIndex + 1} chưa có ảnh storyboard ${spec.gridLabel} để gửi cho AI video.`);
    const slice = draft.scenes.slice(sheetIndex * spec.scenesPerSheet, (sheetIndex + 1) * spec.scenesPerSheet);
    setBusyAction(`video-${sheetIndex}`);
    updateSheet(sheetIndex, { videoStatus: "generating", videoError: undefined });
    setNotice({ text: `Đang gửi prompt + ảnh storyboard ${spec.gridLabel} Bảng ${sheetIndex + 1} cho AI video (có thể mất vài phút)…` });
    try {
      const res = await call<{ fileName: string; url: string }>("create/storyboard-video", {
        projectId: draft.projectId,
        sheetIndex,
        gridSize: spec.grid,
        targetDuration: draft.productDuration,
        format: draft.format,
        topic: draft.topic,
        sheetFileName: sheet.fileName,
        scenes: slice.map((s) => ({ duration: s.duration, motionPrompt: s.motionPrompt, visualPrompt: s.visualPrompt })),
      });
      updateSheet(sheetIndex, { videoFileName: res.fileName, videoUrl: res.url, videoStatus: "ready", videoError: undefined });
      setNotice({ text: `AI đã tạo xong video Bảng ${sheetIndex + 1}.` });
      setBusyAction("");
      return "";
    } catch (e) {
      const msg = (e as Error).message;
      updateSheet(sheetIndex, { videoStatus: "error", videoError: msg });
      setBusyAction("");
      return fail(`Video Bảng ${sheetIndex + 1} gặp lỗi: ${msg}`);
    }
  }

  /** Chạy lần lượt từng bảng; bỏ qua bảng đã xong trừ khi `redo`. Dừng ở bảng lỗi đầu tiên. */
  async function runSheets(kind: "image" | "video", redo: boolean): Promise<string> {
    const n = productSpec(draftRef.current.productDuration).sheets;
    for (let idx = 0; idx < n; idx++) {
      if (cancelBatchRef.current) return "Đã dừng";
      const sh = draftRef.current.storyboardSheets[idx];
      if (!redo && (kind === "image" ? sh?.status : sh?.videoStatus) === "ready") continue;
      const err = await (kind === "image" ? generateStoryboardSheet : generateSheetVideo)(idx as 0 | 1);
      if (err) return err;
    }
    return "";
  }

  const pipeRunners: Record<PipeId, (redo: boolean) => Promise<string>> = {
    content: (redo) => (redo || !pipeDone("content", draftRef.current) ? generateScript() : Promise.resolve("")),
    scenes: () => generateStoryboard(),
    sheets: (redo) => runSheets("image", redo),
    videos: (redo) => runSheets("video", redo),
    export: () => startExport(),
  };

  /** Chạy từ bước `from` đến hết. Bước đã xong thì bỏ qua; bước vừa lỗi hoặc `force` thì chạy lại và làm lại cả các bước sau nó. */
  async function runPipeline(from: PipeId, force: boolean) {
    const redo = new Set<PipeId>(Object.keys(pipeErr) as PipeId[]);
    setPipeErr({});
    cancelBatchRef.current = false;
    let ran = 0;
    for (let i = PIPE_STEPS.findIndex((s) => s.id === from); i < PIPE_STEPS.length; i++) {
      if (cancelBatchRef.current) return;
      const { id, page } = PIPE_STEPS[i];
      const again = redo.has(id) || (force && id === from);
      if (!again && pipeDone(id, draftRef.current)) continue;
      setPipeRun(id);
      patchDraft({ step: page });
      ran++;
      const err = await pipeRunners[id](again);
      setPipeRun("");
      if (err) return setPipeErr({ [id]: err });
      if (again) PIPE_STEPS.slice(i + 1).forEach((s) => redo.add(s.id));
    }
    if (!ran) setNotice({ text: "Mọi bước đã xong. Bấm “Chạy lại” ở bước muốn làm lại." });
  }

  const stopPipeline = () => { cancelBatchRef.current = true; };
  const pipeBusy = !!pipeRun || !!busyAction;

  async function generateAllStoryboardSheets() {
    cancelBatchRef.current = false;
    await runSheets("image", true);
  }

  // Long video Phase 1: create image for ONE scene from reference images + scene prompt
  async function generateLongSceneImage(scene: StoryboardScene): Promise<{ fileName: string; url: string } | null> {
    const refIds = scene.refAssetIds?.length ? scene.refAssetIds : imageAssets.map((a) => a.id);
    const refFileNames = imageAssets.filter((a) => refIds.includes(a.id)).map((a) => a.fileName);
    updateScene(scene.id, { imageStatus: "preparing", imageError: undefined, status: "preparing", error: undefined });
    try {
      const res = await call<{ kind: "image"; fileName: string; url: string }>("create/scene-media", {
        projectId: draft.projectId,
        source: "ai-image",
        prompt: scene.visualPrompt || scene.narration || draft.topic,
        format: draft.format,
        referenceFileNames: refFileNames,
      });
      updateScene(scene.id, {
        sceneImageFileName: res.fileName,
        sceneImageUrl: res.url,
        imageStatus: "ready",
        imageError: undefined,
        ...(scene.sceneVideoFileName
          ? {}
          : { mediaSource: "ai-image", mediaFileName: res.fileName, mediaUrl: res.url, mediaKind: "image", status: "ready", error: undefined }),
      });
      return { fileName: res.fileName, url: res.url };
    } catch (e) {
      const msg = (e as Error).message;
      updateScene(scene.id, { imageStatus: "error", imageError: msg, status: "error", error: msg });
      return null;
    }
  }

  // Long video Phase 2: create 5-10s video for ONE scene from its generated scene image
  async function generateLongSceneVideo(scene: StoryboardScene, overrideImageFileName?: string): Promise<boolean> {
    const imgFile = overrideImageFileName || scene.sceneImageFileName;
    if (!imgFile) {
      updateScene(scene.id, { videoStatus: "error", videoError: "Cần tạo ảnh cho phân cảnh này trước khi tạo video" });
      return false;
    }
    const dur = Math.max(5, Math.min(10, Math.round(Number(scene.duration) || 6)));
    updateScene(scene.id, { videoStatus: "preparing", videoError: undefined, status: "preparing", error: undefined });
    try {
      const res = await call<{ kind: "video"; fileName: string; url: string; duration?: number }>("create/scene-media", {
        projectId: draft.projectId,
        source: "ai-video",
        prompt: scene.visualPrompt || scene.narration || draft.topic,
        motionPrompt: scene.motionPrompt || "",
        imageFileName: imgFile,
        duration: dur,
        format: draft.format,
      });
      updateScene(scene.id, {
        sceneVideoFileName: res.fileName,
        sceneVideoUrl: res.url,
        videoStatus: "ready",
        videoError: undefined,
        duration: res.duration ? Math.max(5, Math.min(10, Math.round(res.duration))) : dur,
        mediaSource: "ai-video",
        mediaFileName: res.fileName,
        mediaUrl: res.url,
        mediaKind: "video",
        status: "ready",
        error: undefined,
      });
      return true;
    } catch (e) {
      const msg = (e as Error).message;
      updateScene(scene.id, { videoStatus: "error", videoError: msg, status: "error", error: msg });
      return false;
    }
  }

  async function runLongImagesSequentially(): Promise<Map<string, string>> {
    const generated = new Map<string, string>();
    cancelBatchRef.current = false;
    setBusyAction("long-images");
    let okCount = 0;
    const total = draft.scenes.length;
    for (let i = 0; i < total; i++) {
      if (cancelBatchRef.current) break;
      const sc = draft.scenes[i];
      if (sc.sceneImageFileName) {
        generated.set(sc.id, sc.sceneImageFileName);
        okCount++;
        continue;
      }
      setNotice({ text: `Pha 1 · Đang tạo ảnh phân cảnh ${i + 1}/${total} từ ảnh tham chiếu…` });
      patchDraft({ selectedSceneId: sc.id });
      const res = await generateLongSceneImage(sc);
      if (res) {
        generated.set(sc.id, res.fileName);
        okCount++;
      }
    }
    setBusyAction("");
    setNotice(cancelBatchRef.current
      ? { text: `Đã dừng tạo ảnh. Hiện có ${okCount}/${total} phân cảnh đã có ảnh.` }
      : okCount === total
        ? { text: `Đã tạo xong toàn bộ ${total}/${total} ảnh phân cảnh! Sẵn sàng bắt đầu tạo video ngắn 5–10s cho từng scene.` }
        : { text: `Hoàn tất lượt tạo ảnh: ${okCount}/${total} scene thành công. Kiểm tra các scene lỗi để tạo lại.`, error: true });
    return generated;
  }

  async function runLongVideosSequentially(imageMap?: Map<string, string>) {
    const resolvedImage = (sc: StoryboardScene) => imageMap?.get(sc.id) || sc.sceneImageFileName;
    const missingImages = draft.scenes.filter((s) => !resolvedImage(s));
    if (missingImages.length > 0) {
      return setNotice({ text: `Còn ${missingImages.length} phân cảnh chưa có ảnh. Hãy tạo hết ảnh cho các scene trước rồi mới tạo video.`, error: true });
    }
    cancelBatchRef.current = false;
    setBusyAction("long-videos");
    let okCount = 0;
    const total = draft.scenes.length;
    for (let i = 0; i < total; i++) {
      if (cancelBatchRef.current) break;
      const sc = draft.scenes[i];
      if (sc.sceneVideoFileName) {
        okCount++;
        continue;
      }
      setNotice({ text: `Pha 2 · Đang tạo video ngắn (${sc.duration}s) cho phân cảnh ${i + 1}/${total}…` });
      patchDraft({ selectedSceneId: sc.id });
      const ok = await generateLongSceneVideo(sc, resolvedImage(sc));
      if (ok) okCount++;
    }
    setBusyAction("");
    setNotice(cancelBatchRef.current
      ? { text: `Đã dừng tạo video. Hiện có ${okCount}/${total} scene đã có video 5–10s.` }
      : okCount === total
        ? { text: `Đã tạo xong toàn bộ ${total}/${total} clip video 5–10s! Chuyển sang Bước 4 để ghép & edit thành video dài.` }
        : { text: `Hoàn tất lượt tạo video: ${okCount}/${total} scene thành công. Bạn có thể tạo lại riêng các scene bị lỗi.`, error: true });
  }

  async function runLongFullPipeline() {
    const imgMap = await runLongImagesSequentially();
    if (cancelBatchRef.current) return;
    if (imgMap.size < draft.scenes.length) {
      return setNotice({ text: `Mới tạo được ${imgMap.size}/${draft.scenes.length} ảnh phân cảnh — dừng trước pha tạo video để bạn xử lý scene lỗi.`, error: true });
    }
    await runLongVideosSequentially(imgMap);
  }

  function addScene() {
    const next: StoryboardScene = isLong
      ? {
          id: randomHex(6),
          duration: Math.max(5, Math.min(10, draft.longSceneDuration || 6)),
          narration: "",
          visualPrompt: draft.topic ? `Phân cảnh mới về ${draft.topic}` : "",
          motionPrompt: "Chuyển động máy quay mượt mà chậm rãi",
          refAssetIds: imageAssets.map((a) => a.id),
          imageStatus: "idle",
          videoStatus: "idle",
          mediaSource: "none",
          status: "idle",
        }
      : {
          id: randomHex(6),
          duration: Number((draft.productDuration / expectedProductScenes).toFixed(2)),
          narration: "",
          visualPrompt: draft.topic ? `Cận cảnh ${draft.topic}` : "",
          sheetIndex: Math.floor(draft.scenes.length / scenesPerSheet) as 0 | 1,
          tileIndex: draft.scenes.length % scenesPerSheet,
          mediaSource: "none",
          status: "idle",
        };
    setDraft((d) => ({ ...d, scenes: [...d.scenes, next], selectedSceneId: next.id }));
  }

  function duplicateScene(scene: StoryboardScene) {
    const copy: StoryboardScene = { ...scene, id: randomHex(6) };
    setDraft((d) => {
      const idx = d.scenes.findIndex((s) => s.id === scene.id);
      const next = [...d.scenes];
      next.splice(idx + 1, 0, copy);
      return { ...d, scenes: next, selectedSceneId: copy.id };
    });
  }

  function deleteScene(sceneId: string) {
    setDraft((d) => {
      const next = d.scenes.filter((s) => s.id !== sceneId);
      return {
        ...d,
        scenes: next,
        selectedSceneId: d.selectedSceneId === sceneId ? (next[0]?.id || "") : d.selectedSceneId,
      };
    });
  }

  function moveScene(sceneId: string, delta: -1 | 1) {
    setDraft((d) => {
      const idx = d.scenes.findIndex((s) => s.id === sceneId);
      const target = idx + delta;
      if (idx < 0 || target < 0 || target >= d.scenes.length) return d;
      const next = [...d.scenes];
      [next[idx], next[target]] = [next[target], next[idx]];
      return { ...d, scenes: next };
    });
  }

  async function startExport(): Promise<string> {
    const draft = draftRef.current;
    const logo = draft.assets.find((a) => a.id === draft.logoAssetId);
    if (!draft.scenes.length) {
      const msg = "Cần ít nhất 1 cảnh trong storyboard trước khi xuất.";
      onJobError(msg);
      return msg;
    }
    // Sản phẩm: mỗi bảng storyboard = 1 clip do AI video tạo (không ghép ảnh tĩnh). Video dài: clip/ảnh từng scene.
    const exportSpec = productSpec(draft.productDuration);
    const segments = isProduct
      ? draft.storyboardSheets.slice(0, exportSpec.sheets).map((sh, i) => {
          const part = draft.scenes.slice(i * exportSpec.scenesPerSheet, (i + 1) * exportSpec.scenesPerSheet);
          return {
            id: `sheet-${i}`,
            duration: part.reduce((sum, s) => sum + (Number(s.duration) || 0), 0),
            narration: part.map((s) => s.narration.trim()).filter(Boolean).join(" "),
            mediaType: "video",
            mediaFileName: sh?.videoFileName || "",
            fitClip: true,
          };
        })
      : draft.scenes.map((s) => {
          const useVideo = isLong && s.sceneVideoFileName;
          const useImage = isLong && !useVideo && s.sceneImageFileName;
          return {
            id: s.id,
            duration: s.duration,
            narration: s.narration,
            mediaType: useVideo ? "video" : useImage ? "image" : (s.mediaKind || "none"),
            mediaFileName: useVideo ? s.sceneVideoFileName : useImage ? s.sceneImageFileName : (s.mediaFileName || ""),
          };
        });
    if (isProduct && segments.some((s) => !s.mediaFileName)) {
      const msg = "Chưa có video AI cho đủ các bảng storyboard — chạy bước Video AI trước khi xuất.";
      onJobError(msg);
      return msg;
    }
    setBusyAction("export");
    try {
      patchDraft({ exportedFile: "" });
      const { id, truoc } = await call<{ id: string; truoc: number }>("create/render", {
        projectId: draft.projectId,
        createType: draft.createType,
        topic: draft.topic || (isProduct ? `Video sản phẩm ${draft.productDuration}s` : "Video dài AI"),
        format: draft.format,
        transitionStyle: draft.transitionStyle,
        language: draft.language,
        musicVolume: draft.musicVolume / 100,
        includeSubtitles: draft.includeSubtitles,
        logoFileName: logo?.fileName || "",
        scenes: segments,
      });
      onStartJob(
        { id, prefixLog: [] },
        truoc ? `Đã xếp hàng xuất MP4, còn ${truoc} việc phía trước…` : isLong ? "Đang ghép các clip 5–10s, giọng đọc và chuyển cảnh thành video dài…" : "Đang ghép clip video AI, phụ đề và logo thành MP4…",
      );
      setBusyAction("");
      return "";
    } catch (e) {
      const msg = (e as Error).message;
      onJobError(msg);
      setBusyAction("");
      return msg;
    }
  }

  const stopExport = async () => {
    if (watched) await call(`jobs/${watched.id}/stop`, {}).catch(() => {});
  };

  const aspectClass = draft.format === "16:9" ? "ratio169" : draft.format === "1:1" ? "ratio11" : "ratio916";

  const statusBadge = (status?: StoryboardScene["status"], readyLabel = "Đã sẵn sàng", idleLabel = "Chờ tạo") => {
    if (status === "ready") return <Badge variant="ok">{readyLabel}</Badge>;
    if (status === "preparing") return <Badge variant="warn">Đang tạo…</Badge>;
    if (status === "error") return <Badge variant="error">Gặp lỗi</Badge>;
    return <Badge variant="default">{idleLabel}</Badge>;
  };

  // Scenes displayed in Step 2 for Product mode (grouped by Sheet 0 / Sheet 1 for clean navigation)
  const visibleProductStart = activeSheetTab * scenesPerSheet;
  const visibleProductScenes = draft.scenes.slice(visibleProductStart, visibleProductStart + scenesPerSheet);

  const pipeDoneCount = PIPE_STEPS.filter((st) => pipeDone(st.id, draft)).length;

  return (
    <div className="createBench">
      {/* Shared hidden file inputs */}
      <input ref={productInputRef} type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm" hidden onChange={(e) => void handleUploadFiles(e, false)} />
      <input ref={sheetUploadRef} type="file" accept="image/png,image/webp,image/jpeg" hidden onChange={(e) => void handleUploadSheet(e)} />

      {/* RAIL: FLOW + STEPS + AI STATUS + AUTO PIPELINE */}
      <aside className="createRail" aria-label="Tiến độ dự án">
        <Card className="railCard">
          <fieldset className="ccFieldset">
            <legend className="fieldLabel">Loại video</legend>
            <div className="flowSelectorGrid" role="radiogroup" aria-label="Loại video muốn tạo">
              {FLOW_TYPES.map((flow) => (
                <button
                  key={flow.id}
                  type="button"
                  role="radio"
                  aria-checked={draft.createType === flow.id}
                  className="flowCard"
                  title={`${flow.badge}. ${flow.desc}`}
                  onClick={() => switchFlowType(flow.id)}
                >
                  <Icon name={flow.icon} size={14} />
                  {flow.title.replace("Video tạo ", "")}
                </button>
              ))}
            </div>
          </fieldset>

          <nav aria-label="Các bước tạo video">
            <ol className="stepList">
              {steps.map((st) => {
                const active = draft.step === st.id;
                const done = draft.step > st.id;
                return (
                  <li key={st.id}>
                    <button
                      type="button"
                      className={cn("stepBtn", done && "isDone")}
                      aria-current={active ? "step" : undefined}
                      onClick={() => patchDraft({ step: st.id })}
                    >
                      <span className="stepNum" aria-hidden="true">
                        {done ? <Icon name="check" size={13} /> : st.id}
                      </span>
                      <span className="stepText">
                        <span>{st.label}</span>
                        {st.caps.map((c, i) => (
                          <small key={i} className="stepCap">
                            <span className={cn("capDot", c.off && "isOff")} aria-hidden="true" />
                            {c.text}
                          </small>
                        ))}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>
        </Card>

        {isProduct && (
          <Card className="railCard">
            <div className="phaseHead">
              <span className="fieldLabel">Chạy tự động</span>
              {pipeRun && (
                <Button variant="destructive" size="sm" onClick={stopPipeline}>
                  <Icon name="square" size={13} />
                  Dừng sau bước này
                </Button>
              )}
            </div>
            <div className="railBar" role="progressbar" aria-label="Tiến độ chạy tự động" aria-valuemin={0} aria-valuemax={PIPE_STEPS.length} aria-valuenow={pipeDoneCount}>
              <i style={{ width: `${(pipeDoneCount / PIPE_STEPS.length) * 100}%` }} />
            </div>
            <ol className="pipeList">
              {PIPE_STEPS.map((st, i) => {
                const err = pipeErr[st.id] || (st.id === "export" && !isExporting && !draft.exportedFile && finished && finished.trangThai !== "xong" ? finished.loi || "Xuất video đã dừng" : "");
                const running = pipeRun === st.id || (st.id === "export" && isExporting);
                const done = !err && !running && pipeDone(st.id, draft);
                return (
                  <li key={st.id} className="pipeItem">
                    <span className="pipeName">{i + 1}. {st.id === "sheets" ? `Ảnh storyboard ${gridLabel}` : st.label}</span>
                    <Badge variant={err ? "error" : running ? "warn" : done ? "ok" : "default"}>
                      {err ? "Lỗi" : running ? "Đang chạy…" : done ? "Xong" : "Chờ"}
                    </Badge>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={pipeBusy || isExporting}
                      title="Chạy lại bước này rồi chạy tiếp các bước sau"
                      onClick={() => void runPipeline(st.id, true)}
                    >
                      Chạy lại
                    </Button>
                    {err && <small className="pipeErr">{err}</small>}
                  </li>
                );
              })}
            </ol>
            <Button variant="default" disabled={pipeBusy || isExporting} onClick={() => void runPipeline("content", false)}>
              <Icon name="play" size={14} />
              {pipeRun ? "Đang chạy…" : "Chạy từ đầu đến cuối"}
            </Button>
          </Card>
        )}
      </aside>

      <div className="createMain pageStack">
        {notice.text && <Alert variant={notice.error ? "error" : "info"}>{notice.text}</Alert>}

      {/* FLOW 1 (PRODUCT) & FLOW 2 (LONG): STEP 1 */}
      {draft.step === 1 && (
        <div className="createStep1Grid">
          <Card>
            <SectionHeader
              title={isProduct ? "Bước 1 · Ảnh mẫu sản phẩm & thời lượng" : "Bước 1 · Kịch bản & ảnh tham chiếu video dài"}
              description={
                isProduct
                  ? "Tải ảnh mẫu sản phẩm (bắt buộc) và chọn thời lượng 10 / 15 / 30 / 60 giây."
                  : "Tải các ảnh tham chiếu (nhân vật, sản phẩm, bối cảnh) để AI tạo ảnh từng scene đồng nhất trước khi tạo video 5–10s."
              }
            />

            {/* PRODUCT SAMPLE IMAGE (REQUIRED) OR LONG VIDEO REFERENCE IMAGES */}
            <div className="assetUploadPanel" style={{ paddingTop: 0, borderTop: 0 }}>
              <div
                className={cn(
                  "assetDropZone",
                  isProduct && imageAssets.length === 0 && "assetDropZone--required",
                  imageAssets.length > 0 && "assetDropZone--ready",
                )}
              >
                <div className="ccSectionTitles">
                  <strong className="ccH3">
                    {isProduct ? "Ảnh mẫu sản phẩm (Bắt buộc)" : "Ảnh tham chiếu nhân vật / bối cảnh / sản phẩm"}
                    {" "}
                    {isProduct ? (
                      <Badge variant={imageAssets.length > 0 ? "ok" : "warn"}>
                        {imageAssets.length > 0 ? `Đã có ${imageAssets.length} ảnh mẫu` : "Bắt buộc"}
                      </Badge>
                    ) : (
                      <Badge variant={imageAssets.length > 0 ? "ok" : "default"}>
                        {imageAssets.length > 0 ? `${imageAssets.length} ảnh tham chiếu` : "Khuyên dùng"}
                      </Badge>
                    )}
                  </strong>
                  <p className="ccMuted">
                    {isProduct
                      ? `AI sẽ đọc ảnh mẫu để lên content chuẩn sản phẩm và tạo ảnh Storyboard ${gridLabel} giữ đúng ngoại hình.`
                      : "Các ảnh tham chiếu sẽ được ghép cùng mô tả mỗi scene để tạo ảnh phân cảnh đồng nhất."}
                  </p>
                </div>
                <div className="ccActions">
                  <Button variant={isProduct && imageAssets.length === 0 ? "default" : "outline"} size="sm" disabled={busyAction === "upload"} onClick={() => productInputRef.current?.click()}>
                    <Icon name="upload" size={14} />
                    {isProduct ? "Tải ảnh mẫu sản phẩm" : "Thêm ảnh tham chiếu"}
                  </Button>
                </div>
              </div>
              {draft.assets.length > 0 && (
                <div className="assetTray">
                  {draft.assets.map((asset) => (
                    <div key={asset.id} className="assetCard">
                      {asset.kind === "video"
                        ? <video src={rel(asset.url)} muted preload="metadata" />
                        : <img src={rel(asset.url)} alt={asset.name} />}
                      <button type="button" className="assetRemoveBtn" aria-label={`Xoá ${asset.name}`} onClick={() => removeAsset(asset.id)}>
                        <Icon name="x" size={13} />
                      </button>
                      <div className="assetMeta">
                        <span className="assetTypeTag">{asset.kind === "logo" ? "Logo" : asset.kind === "video" ? "Clip" : isProduct ? "Ảnh mẫu" : "Tham chiếu"}</span>
                        <span className="assetName" title={asset.name}>{asset.name}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* DURATION PICKER */}
            {isProduct ? (
              <fieldset className="ccFieldset">
                <legend className="fieldLabel">Chọn thời lượng video sản phẩm</legend>
                <div className="durationGrid" role="radiogroup" aria-label="Thời lượng video sản phẩm">
                  {PRODUCT_DURATIONS.map((opt) => (
                    <button
                      key={opt.sec}
                      type="button"
                      role="radio"
                      aria-checked={draft.productDuration === opt.sec}
                      className="durationCard"
                      onClick={() => changeProductDuration(opt.sec)}
                    >
                      <span className="durationVal">{opt.sec} giây</span>
                      <span className="durationHint">{opt.hint}</span>
                    </button>
                  ))}
                </div>
              </fieldset>
            ) : (
              <div className="fieldGrid2">
                <fieldset className="ccFieldset">
                  <legend className="fieldLabel">Tổng thời lượng video dài (giây)</legend>
                  <div className="chipList">
                    {LONG_DURATION_PRESETS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        aria-pressed={draft.longTargetDuration === sec}
                        className={cn("ccChip", draft.longTargetDuration === sec && "isActive")}
                        onClick={() => patchDraft({ longTargetDuration: sec, targetDuration: sec })}
                      >
                        {sec >= 60 ? `${sec / 60} phút (${sec}s)` : `${sec}s`}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <fieldset className="ccFieldset">
                  <legend className="fieldLabel">Thời lượng mỗi scene (5–10 giây)</legend>
                  <div className="chipList">
                    {LONG_SCENE_DURATIONS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        aria-pressed={draft.longSceneDuration === sec}
                        className={cn("ccChip", draft.longSceneDuration === sec && "isActive")}
                        onClick={() => patchDraft({ longSceneDuration: sec })}
                      >
                        {sec}s / scene
                      </button>
                    ))}
                  </div>
                  <span className="ccMuted">
                    Ước tính: khoảng <b>{Math.max(3, Math.round(draft.longTargetDuration / draft.longSceneDuration))} scene</b> (mỗi scene tạo 1 ảnh → 1 video {draft.longSceneDuration}s).
                  </span>
                </fieldset>
              </div>
            )}

            <div className="modeGrid" role="radiogroup" aria-label="Nguồn khởi tạo nội dung">
              {[
                { id: "idea" as const, title: "Từ ý tưởng / mô tả", hint: "AI tự lên content từ mô tả & ảnh mẫu" },
                { id: "script" as const, title: "Kịch bản có sẵn", hint: "Dán kịch bản sẵn để AI chia cảnh" },
                { id: "report" as const, title: "Từ báo cáo nghiên cứu", hint: "Chọn nỗi đau & góc nội dung đã nghiên cứu" },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={draft.sourceMode === m.id}
                  className="modeCard"
                  onClick={() => patchDraft({ sourceMode: m.id })}
                >
                  <span className="modeCardTitle">{m.title}</span>
                  <span className="modeCardHint">{m.hint}</span>
                </button>
              ))}
            </div>

            <div className="fieldGrid2">
              <label className="ccField">
                {isProduct ? "Tên sản phẩm / điểm nổi bật" : "Chủ đề video dài"}
                <input
                  value={draft.topic}
                  onChange={(e) => patchDraft({ topic: e.target.value })}
                  placeholder={isProduct ? "VD: Bình giữ nhiệt inox 316 chống tràn 12 giờ" : "VD: Hành trình 1 ngày làm việc cùng trợ lý AI cho chủ shop"}
                  maxLength={200}
                />
              </label>
              <label className="ccField">
                Khách hàng mục tiêu
                <input value={draft.targetAudience} onChange={(e) => patchDraft({ targetAudience: e.target.value })} placeholder="VD: Dân văn phòng, gia đình trẻ…" maxLength={400} />
              </label>
            </div>

            {draft.sourceMode === "report" && draft.reportBrief && (
              <div className="reportSuggestionsBox">
                {draft.reportBrief.painOptions.length > 0 && (
                  <div className="fieldGroup">
                    <span className="fieldLabel">Chọn vấn đề khách hay nhắc từ báo cáo</span>
                    <div className="chipList">
                      {draft.reportBrief.painOptions.map((item) => (
                        <button
                          key={item}
                          type="button"
                          aria-pressed={draft.selectedPains.includes(item)}
                          className={cn("ccChip", draft.selectedPains.includes(item) && "isActive")}
                          onClick={() => toggleReportChip("pain", item)}
                        >
                          {item}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {draft.reportBrief.angleOptions.length > 0 && (
                  <div className="fieldGroup">
                    <span className="fieldLabel">Chọn góc nội dung gợi ý từ báo cáo</span>
                    <div className="chipList">
                      {draft.reportBrief.angleOptions.map((item) => (
                        <button
                          key={item}
                          type="button"
                          aria-pressed={draft.selectedAngles.includes(item)}
                          className={cn("ccChip", draft.selectedAngles.includes(item) && "isActive")}
                          onClick={() => toggleReportChip("angle", item)}
                        >
                          {item}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {draft.sourceMode === "script" ? (
              <label className="ccField">
                Kịch bản có sẵn
                <textarea rows={5} value={draft.existingScript} onChange={(e) => patchDraft({ existingScript: e.target.value })} placeholder="Dán kịch bản hoàn chỉnh hoặc các gạch đầu dòng…" />
              </label>
            ) : (
              <div className="fieldGrid2">
                <label className="ccField">
                  Nỗi đau / vấn đề khách gặp
                  <textarea rows={3} value={draft.painPoints} onChange={(e) => patchDraft({ painPoints: e.target.value })} placeholder="Mỗi ý một dòng…" />
                </label>
                <label className="ccField">
                  Góc nội dung / phong cách quay
                  <textarea rows={3} value={draft.contentAngle} onChange={(e) => patchDraft({ contentAngle: e.target.value })} placeholder="VD: Quay cận chất liệu, ánh sáng tự nhiên, chốt ưu đãi rõ ràng…" />
                </label>
              </div>
            )}

            <div className="fieldGrid">
              <label className="ccField">
                Định dạng khung hình
                <select value={draft.format} onChange={(e) => patchDraft({ format: e.target.value as CreateDraft["format"] })}>
                  {FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                </select>
              </label>
              <label className="ccField">
                Ngôn ngữ
                <select value={draft.language} onChange={(e) => patchDraft({ language: e.target.value as "vi" | "en" })}>
                  <option value="vi">Tiếng Việt</option>
                  <option value="en">Tiếng Anh</option>
                </select>
              </label>
            </div>
          </Card>

          <Card>
            <SectionHeader
              title="Nội dung & kịch bản"
              description={
                isProduct
                  ? `AI xem ảnh mẫu để lên content chuẩn cho video ${draft.productDuration}s (${expectedSheets === 2 ? `2 storyboard ${gridLabel} = ${expectedProductScenes} cảnh` : `1 storyboard ${gridLabel} = ${expectedProductScenes} cảnh`}).`
                  : "Chỉnh sửa dàn ý / lời thoại trước khi AI tách thành các phân cảnh 5–10 giây."
              }
              actions={
                <Button variant="outline" size="sm" disabled={busyAction === "script" || !canAiScript} onClick={generateScript}>
                  <Icon name="sparkles" size={14} />
                  {busyAction === "script" ? "AI đang lên content…" : isProduct ? "AI lên content từ ảnh mẫu" : "AI đề xuất kịch bản"}
                </Button>
              }
            />
            <label className="ccField">
              Câu mở (Hook)
              <textarea rows={2} value={draft.scriptHook} onChange={(e) => patchDraft({ scriptHook: e.target.value })} placeholder="Câu mở gây chú ý ngay trong những giây đầu…" />
            </label>
            <label className="ccField">
              Nội dung chính (mỗi ý xuống dòng để dễ tách cảnh)
              <textarea rows={7} value={draft.scriptBody} onChange={(e) => patchDraft({ scriptBody: e.target.value })} placeholder="Ý 1: Tình huống / mở đầu&#10;Ý 2: Trình bày chi tiết / diễn biến&#10;Ý 3: Điểm khác biệt & kết quả…" />
            </label>
            <label className="ccField">
              Lời kết & kêu gọi hành động (CTA)
              <textarea rows={2} value={draft.scriptCta} onChange={(e) => patchDraft({ scriptCta: e.target.value })} placeholder="Nhắn tin ngay để nhận tư vấn và báo giá chi tiết." />
            </label>
            <div className="stepFooter">
              <Button variant="default" disabled={busyAction === "storyboard"} onClick={generateStoryboard}>
                <Icon name="layers" size={15} />
                {busyAction === "storyboard"
                  ? "Đang tạo danh sách cảnh…"
                  : isProduct
                    ? `Tạo storyboard ${expectedProductScenes} cảnh (${expectedSheets}× ${gridLabel})`
                    : "AI tạo danh sách scene (5–10s)"}
                <Icon name="arrowRight" size={15} />
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* FLOW 1 (PRODUCT) & FLOW 3 (LONG): STEPS 2, 3, 4 */}
      {draft.step >= 2 && (
        <div className="studioSplit">
          <div className="splitMain">
            {/* STEP 2: REVIEW SCENES */}
            {draft.step === 2 && (
              <Card>
                <SectionHeader
                  title={
                    isProduct
                      ? `Bước 2 · Duyệt ${draft.scenes.length} cảnh (${expectedSheets} bảng storyboard ${gridLabel} · ${totalDuration}s)`
                      : `Bước 2 · Duyệt ${draft.scenes.length} scene video dài (tổng ~${totalDuration}s)`
                  }
                  description={
                    isProduct
                      ? `Kiểm tra lời thoại, mô tả từng ô và prompt video của từng cảnh — prompt này sẽ được gửi cho AI video kèm ảnh storyboard ${gridLabel}.`
                      : "Mỗi scene kéo dài 5–10 giây, gắn ảnh tham chiếu, prompt ảnh phân cảnh và prompt chuyển động video."
                  }
                  actions={
                    <Button variant="outline" size="sm" onClick={addScene}>
                      <Icon name="plus" size={14} />
                      Thêm scene
                    </Button>
                  }
                />

                {/* For Product 60s (2 sheets = 32 scenes), provide crisp Sheet 1 / Sheet 2 switcher + 4x4 jump grid */}
                {isProduct && draft.scenes.length > 0 && (
                  <>
                    {expectedSheets === 2 && (
                      <div className="sheetTabRow" role="tablist" aria-label="Chọn bảng storyboard">
                        {[0, 1].map((idx) => (
                          <button
                            key={idx}
                            type="button"
                            role="tab"
                            aria-selected={activeSheetTab === idx}
                            className={cn("sheetTabBtn", activeSheetTab === idx && "isActive")}
                            onClick={() => setActiveSheetTab(idx as 0 | 1)}
                          >
                            <Icon name="grid" size={14} />
                            Bảng {idx + 1} · Cảnh {idx * scenesPerSheet + 1}–{Math.min((idx + 1) * scenesPerSheet, draft.scenes.length)}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="previewSceneNav" role="group" aria-label="Nhảy nhanh tới cảnh">
                      {visibleProductScenes.map((s, localIdx) => {
                        const globalIdx = visibleProductStart + localIdx;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            aria-pressed={s.id === selectedScene?.id}
                            className={cn("sceneDot", s.id === selectedScene?.id && "isActive")}
                            onClick={() => patchDraft({ selectedSceneId: s.id })}
                          >
                            C{globalIdx + 1}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}

                {draft.scenes.length === 0 ? (
                  <div className="emptyState">Chưa có scene nào. Quay lại Bước 1 để AI tạo tự động hoặc bấm “Thêm scene”.</div>
                ) : (
                  <div className="sceneList">
                    {(isProduct ? visibleProductScenes : draft.scenes).map((scene, localIndex) => {
                      const index = isProduct ? visibleProductStart + localIndex : localIndex;
                      const active = selectedScene?.id === scene.id;
                      const rowNum = Math.floor((index % scenesPerSheet) / expectedGrid) + 1;
                      const colNum = (index % expectedGrid) + 1;
                      return (
                        <div
                          key={scene.id}
                          className={cn("sceneCard", active && "isActive")}
                          onClick={() => patchDraft({ selectedSceneId: scene.id })}
                        >
                          <div className="sceneHead">
                            <div className="sceneTitleGroup">
                              <Badge variant={active ? "info" : "default"}>
                                {isProduct ? `Cảnh ${index + 1} · Ô (${rowNum},${colNum})` : `Scene ${index + 1}`}
                              </Badge>
                              {isProduct && expectedSheets === 2 && (
                                <Badge variant="default">Bảng {index < scenesPerSheet ? 1 : 2}</Badge>
                              )}
                              <label className="sceneDurationPill" onClick={(e) => e.stopPropagation()}>
                                <Icon name="clock" size={13} />
                                <input
                                  type="number"
                                  min={isLong ? 5 : 0.4}
                                  max={isLong ? 10 : 25}
                                  step={isLong ? 1 : 0.1}
                                  value={scene.duration}
                                  aria-label={`Thời lượng cảnh ${index + 1} (giây)`}
                                  onChange={(e) => {
                                    const raw = Number(e.target.value);
                                    const clamped = isLong
                                      ? Math.max(5, Math.min(10, Math.round(raw || 6)))
                                      : Math.max(0.4, Math.min(25, Number((raw || 1).toFixed(2))));
                                    updateScene(scene.id, { duration: clamped });
                                  }}
                                />
                                <span>giây</span>
                              </label>
                            </div>
                            <div className="sceneControls">
                              <div className="sceneActionGroup">
                                <Button variant="ghost" size="icon" disabled={index === 0} title="Đưa lên" aria-label={`Đưa cảnh ${index + 1} lên`} onClick={(e) => { e.stopPropagation(); moveScene(scene.id, -1); }}>
                                  <Icon name="arrowUp" size={14} />
                                </Button>
                                <Button variant="ghost" size="icon" disabled={index === draft.scenes.length - 1} title="Đưa xuống" aria-label={`Đưa cảnh ${index + 1} xuống`} onClick={(e) => { e.stopPropagation(); moveScene(scene.id, 1); }}>
                                  <Icon name="arrowDown" size={14} />
                                </Button>
                              </div>
                              <Button variant="outline" size="sm" onClick={(e) => { e.stopPropagation(); duplicateScene(scene); }}>
                                <Icon name="copy" size={13} />
                                Nhân bản
                              </Button>
                              <Button variant="destructive" size="icon" disabled={draft.scenes.length <= 1} title="Xoá scene" aria-label={`Xoá cảnh ${index + 1}`} onClick={(e) => { e.stopPropagation(); deleteScene(scene.id); }}>
                                <Icon name="trash" size={14} />
                              </Button>
                            </div>
                          </div>

                          <div className="sceneBody">
                            <label className="ccField">
                              <span className="sceneFieldLabel">
                                <Icon name="film" size={13} />
                                Lời thoại đọc
                              </span>
                              <textarea
                                rows={2}
                                value={scene.narration}
                                onChange={(e) => updateScene(scene.id, { narration: e.target.value })}
                                placeholder="Nhập lời thoại đọc cho cảnh này (để trống nếu là cảnh chuyển nhanh)…"
                              />
                            </label>

                            <div className="scenePromptGrid">
                              <label className="ccField">
                                <span className="sceneFieldLabel">
                                  <Icon name="image" size={13} />
                                  {isLong ? "Prompt tạo ảnh phân cảnh" : `Mô tả ảnh ô storyboard ${gridLabel}`}
                                </span>
                                <textarea
                                  rows={3}
                                  value={scene.visualPrompt}
                                  onChange={(e) => updateScene(scene.id, { visualPrompt: e.target.value })}
                                  placeholder="Mô tả chi tiết góc máy, ánh sáng, sản phẩm / nhân vật…"
                                />
                              </label>

                              <label className="ccField">
                                <span className="sceneFieldLabel">
                                  <Icon name="video" size={13} />
                                  {isLong ? `Prompt chuyển động video (${scene.duration}s)` : `Prompt video cảnh này (${scene.duration}s)`}
                                </span>
                                <textarea
                                  rows={3}
                                  value={scene.motionPrompt || ""}
                                  onChange={(e) => updateScene(scene.id, { motionPrompt: e.target.value })}
                                  placeholder="VD: Máy quay tiến chậm lại gần sản phẩm, ánh sáng chuyển nhẹ…"
                                />
                              </label>
                            </div>

                            {isLong && imageAssets.length > 0 && (
                              <div className="sceneRefBar" onClick={(e) => e.stopPropagation()}>
                                <span className="sceneFieldLabel">
                                  <Icon name="layers" size={13} />
                                  Ảnh tham chiếu áp dụng cho scene này
                                </span>
                                <div className="chipList">
                                  {imageAssets.map((a) => {
                                    const on = (scene.refAssetIds || []).includes(a.id);
                                    return (
                                      <button
                                        key={a.id}
                                        type="button"
                                        aria-pressed={on}
                                        className={cn("ccChip", on && "isActive")}
                                        onClick={() => toggleSceneRef(scene.id, a.id)}
                                      >
                                        {on && <Icon name="check" size={12} />}
                                        {a.name}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="stepFooter">
                  <Button variant="outline" onClick={() => patchDraft({ step: 1 })}>
                    <Icon name="arrowLeft" size={15} />
                    Quay lại Bước 1
                  </Button>
                  <Button variant="default" disabled={!draft.scenes.length} onClick={() => patchDraft({ step: 3 })}>
                    {isProduct
                      ? (expectedSheets === 2 ? `Sang bước tạo 2 bảng Storyboard ${gridLabel}` : `Sang bước tạo ảnh Storyboard ${gridLabel}`)
                      : "Sang Bước 3: Tạo ảnh → Tạo video"}
                    <Icon name="arrowRight" size={15} />
                  </Button>
                </div>
              </Card>
            )}

            {/* STEP 3A: PRODUCT STORYBOARD SHEETS (3x3 for 10/15s, 4x4 for 30/60s) */}
            {draft.step === 3 && isProduct && (
              <Card>
                <SectionHeader
                  title={`Bước 3 · Tạo ${expectedSheets === 2 ? "2 bảng" : "bảng"} ảnh Storyboard ${gridLabel} (${draft.productDuration}s · ${draft.scenes.length} cảnh)`}
                  description={`Browser AI web dùng ảnh mẫu sản phẩm tạo ảnh lưới ${gridLabel}. Ảnh này sẽ được gửi kèm prompt video cho AI video ở bước sau.`}
                  actions={
                    <Button
                      variant="default"
                      size="sm"
                      disabled={!canAiImage || busyAction.startsWith("sheet-")}
                      onClick={generateAllStoryboardSheets}
                    >
                      <Icon name="sparkles" size={14} />
                      {busyAction.startsWith("sheet-")
                        ? `Đang tạo storyboard ${gridLabel}…`
                        : expectedSheets === 2
                          ? `Tạo cả 2 bảng ${gridLabel} (${expectedProductScenes} cảnh)`
                          : `Tạo ảnh Storyboard ${gridLabel} (${expectedProductScenes} cảnh)`}
                    </Button>
                  }
                />

                <div className="fieldGroup">
                  <div className="phaseHead">
                    <span className="fieldLabel">Tiến độ storyboard {gridLabel}</span>
                    <Badge variant={productTilesReady === draft.scenes.length && draft.scenes.length > 0 ? "ok" : "default"}>
                      {sheetsReady}/{expectedSheets} bảng · {productTilesReady}/{draft.scenes.length} cảnh sẵn sàng
                    </Badge>
                  </div>
                  <progress
                    className="ccProgress"
                    value={busyAction.startsWith("sheet-") ? undefined : productTilesReady}
                    max={Math.max(1, draft.scenes.length)}
                    aria-label={`Tiến độ tạo ảnh storyboard ${gridLabel}`}
                  />
                </div>

                {Array.from({ length: expectedSheets }, (_, idx) => {
                  const sheetIndex = idx as 0 | 1;
                  const sheet = draft.storyboardSheets[sheetIndex] || { sheetIndex, status: "idle" as const };
                  const sheetScenes = draft.scenes.slice(sheetIndex * scenesPerSheet, (sheetIndex + 1) * scenesPerSheet);
                  const startNo = sheetIndex * scenesPerSheet + 1;
                  const endNo = Math.min((sheetIndex + 1) * scenesPerSheet, draft.scenes.length);
                  return (
                    <div key={sheetIndex} className="sheetPanel">
                      <div className="sheetHeader">
                        <div className="sceneTitleGroup">
                          <strong className="ccH3">Storyboard #{sheetIndex + 1} · Lưới {gridLabel} (Cảnh {startNo}–{endNo})</strong>
                          {statusBadge(
                            sheet.status === "generating" ? "preparing" : sheet.status,
                            `Đã tạo & cắt ${scenesPerSheet} ô`,
                            "Chưa tạo",
                          )}
                        </div>
                        <div className="ccActions">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busyAction === `sheet-${sheetIndex}`}
                            onClick={() => {
                              uploadSheetTargetRef.current = sheetIndex;
                              sheetUploadRef.current?.click();
                            }}
                          >
                            <Icon name="upload" size={13} />
                            Tải ảnh {gridLabel} có sẵn để cắt
                          </Button>
                          <Button
                            variant="default"
                            size="sm"
                            disabled={!canAiImage || busyAction === `sheet-${sheetIndex}`}
                            onClick={() => void generateStoryboardSheet(sheetIndex)}
                          >
                            <Icon name="grid" size={13} />
                            {busyAction === `sheet-${sheetIndex}` ? "Đang tạo & cắt…" : sheet.url ? `Tạo lại bảng ${gridLabel}` : `Tạo ảnh ${gridLabel} bằng Browser AI`}
                          </Button>
                        </div>
                      </div>

                      {sheet.error && <Alert variant="error">Lỗi Bảng {sheetIndex + 1}: {sheet.error}</Alert>}

                      <div className="sheetGridWrap">
                        <div className="sheetMasterPreview">
                          {sheet.url ? (
                            <img src={rel(sheet.url)} alt={`Storyboard ${gridLabel} Bảng ${sheetIndex + 1}`} />
                          ) : (
                            <div className="sheetMasterEmpty">
                              <Icon name="grid" size={24} />
                              <span>Ảnh Storyboard {gridLabel} (Bảng {sheetIndex + 1})</span>
                              <small>Bấm “Tạo ảnh {gridLabel} bằng Browser AI” để tạo lưới {scenesPerSheet} khung từ ảnh mẫu sản phẩm và cắt tự động.</small>
                            </div>
                          )}
                        </div>

                        <div className="grid4x4" style={{ gridTemplateColumns: `repeat(${expectedGrid}, minmax(0, 1fr))` }} role="group" aria-label={`${scenesPerSheet} cảnh cắt từ Bảng ${sheetIndex + 1}`}>
                          {sheetScenes.map((sc, tileIdx) => {
                            const globalNo = sheetIndex * scenesPerSheet + tileIdx + 1;
                            const active = selectedScene?.id === sc.id;
                            return (
                              <button
                                key={sc.id}
                                type="button"
                                className={cn("grid4x4Cell", active && "isActive")}
                                onClick={() => patchDraft({ selectedSceneId: sc.id })}
                                title={`Cảnh ${globalNo}: ${sc.visualPrompt}`}
                              >
                                {sc.mediaUrl ? (
                                  <img src={rel(sc.mediaUrl)} alt={`Cảnh ${globalNo}`} />
                                ) : (
                                  <span className="grid4x4CellEmpty">{sc.visualPrompt || `Ô ${globalNo}`}</span>
                                )}
                                <span className="grid4x4Badge">#{globalNo}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}

                <div className="stepFooter">
                  <Button variant="outline" onClick={() => patchDraft({ step: 2 })}>
                    <Icon name="arrowLeft" size={15} />
                    Quay lại duyệt cảnh
                  </Button>
                  <Button variant="default" onClick={() => patchDraft({ step: 4 })}>
                    Sang bước Video AI
                    <Icon name="arrowRight" size={15} />
                  </Button>
                </div>
              </Card>
            )}

            {/* STEP 3B: LONG VIDEO TWO-PHASE SEQUENTIAL PIPELINE */}
            {draft.step === 3 && isLong && (
              <Card>
                <SectionHeader
                  title="Bước 3 · Tạo ảnh phân cảnh → Tạo video ngắn (5–10s)"
                  description="Chạy đúng quy trình 2 pha: lần lượt tạo xong hết ảnh cho mọi scene từ ảnh tham chiếu, sau đó tạo mỗi scene thành 1 video ngắn 5–10 giây."
                  actions={
                    <div className="ccActions">
                      {(busyAction === "long-images" || busyAction === "long-videos") && (
                        <Button variant="destructive" size="sm" onClick={() => { cancelBatchRef.current = true; }}>
                          <Icon name="square" size={13} />
                          Dừng chuỗi
                        </Button>
                      )}
                      <Button
                        variant="default"
                        size="sm"
                        disabled={!canAiImage || !canAiVideo || busyAction === "long-images" || busyAction === "long-videos"}
                        onClick={() => void runLongFullPipeline()}
                      >
                        <Icon name="sparkles" size={14} />
                        Chạy tự động: Hết ảnh → Hết video
                      </Button>
                    </div>
                  }
                />

                {/* Two-phase progress trackers */}
                <div className="phaseGrid">
                  <div className={cn("phaseBox", allLongImagesReady && "isReady")}>
                    <div className="phaseHead">
                      <strong className="ccH3">Pha 1 · Tạo ảnh phân cảnh</strong>
                      <Badge variant={allLongImagesReady ? "ok" : "default"}>
                        {longImagesReady}/{draft.scenes.length} ảnh
                      </Badge>
                    </div>
                    <progress
                      className="ccProgress"
                      value={longImagesReady}
                      max={Math.max(1, draft.scenes.length)}
                      aria-label="Tiến độ Pha 1 tạo ảnh cho các phân cảnh"
                    />
                    <p className="ccMuted">Dùng ảnh tham chiếu + mô tả từng scene để tạo ảnh keyframe lần lượt từ Scene 1 → Scene {draft.scenes.length}.</p>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!canAiImage || busyAction === "long-images" || busyAction === "long-videos"}
                      onClick={() => void runLongImagesSequentially()}
                    >
                      <Icon name="image" size={14} />
                      {busyAction === "long-images" ? "Đang tạo lần lượt ảnh…" : "Lần lượt tạo hết ảnh các scene"}
                    </Button>
                  </div>

                  <div className={cn("phaseBox", longVideosReady === draft.scenes.length && draft.scenes.length > 0 && "isReady")}>
                    <div className="phaseHead">
                      <strong className="ccH3">Pha 2 · Tạo video ngắn (5–10s)</strong>
                      <Badge variant={longVideosReady === draft.scenes.length && draft.scenes.length > 0 ? "ok" : allLongImagesReady ? "info" : "warn"}>
                        {longVideosReady}/{draft.scenes.length} video
                      </Badge>
                    </div>
                    <progress
                      className="ccProgress"
                      value={longVideosReady}
                      max={Math.max(1, draft.scenes.length)}
                      aria-label="Tiến độ Pha 2 tạo video ngắn 5 đến 10 giây cho các phân cảnh"
                    />
                    <p className="ccMuted">
                      {allLongImagesReady
                        ? "Đã đủ ảnh tất cả các scene — sẵn sàng tạo video ngắn 5–10s cho từng phân cảnh."
                        : "Hoàn thành Pha 1 (tạo đủ ảnh cho mọi scene) trước khi bắt đầu tạo video hàng loạt."}
                    </p>
                    <Button
                      variant={allLongImagesReady ? "default" : "outline"}
                      size="sm"
                      disabled={!canAiVideo || !allLongImagesReady || busyAction === "long-images" || busyAction === "long-videos"}
                      onClick={() => void runLongVideosSequentially()}
                    >
                      <Icon name="video" size={14} />
                      {busyAction === "long-videos" ? "Đang tạo lần lượt video…" : "Bắt đầu tạo video (5–10s) cho các scene"}
                    </Button>
                  </div>
                </div>

                {/* Per-scene dual media slots (Image + 5-10s Video) */}
                <div className="sceneList">
                  {draft.scenes.map((scene, index) => {
                    const active = selectedScene?.id === scene.id;
                    const sceneRefs = imageAssets.filter((a) => (scene.refAssetIds || []).includes(a.id));
                    return (
                      <div
                        key={scene.id}
                        className={cn("sceneCard", active && "isActive")}
                        onClick={() => patchDraft({ selectedSceneId: scene.id })}
                      >
                        <div className="sceneHead">
                          <div className="sceneTitleGroup">
                            <strong className="ccH3">Scene {index + 1} · {scene.duration}s</strong>
                            {sceneRefs.length > 0 && <Badge variant="default">{sceneRefs.length} ảnh tham chiếu</Badge>}
                          </div>
                          <div className="ccActions">
                            {statusBadge(scene.imageStatus, "Ảnh OK", "Chưa có ảnh")}
                            {statusBadge(scene.videoStatus, `Video ${scene.duration}s OK`, "Chờ video")}
                          </div>
                        </div>

                        <p className="ccMuted">{scene.visualPrompt || scene.narration}</p>

                        <div className="dualMediaGrid" onClick={(e) => e.stopPropagation()}>
                          {/* Slot 1: Keyframe Image */}
                          <div className="mediaSlot">
                            <div className="phaseHead">
                              <span className="fieldLabel">1. Ảnh phân cảnh</span>
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={!canAiImage || scene.imageStatus === "preparing"}
                                onClick={() => void generateLongSceneImage(scene)}
                              >
                                <Icon name={scene.sceneImageUrl ? "refresh" : "image"} size={13} />
                                {scene.imageStatus === "preparing" ? "Đang tạo…" : scene.sceneImageUrl ? "Tạo lại ảnh" : "Tạo ảnh"}
                              </Button>
                            </div>
                            <div className="mediaSlotThumb">
                              {scene.sceneImageUrl
                                ? <img src={rel(scene.sceneImageUrl)} alt={`Ảnh scene ${index + 1}`} />
                                : <span>Chưa tạo ảnh phân cảnh</span>}
                            </div>
                            {scene.imageError && <Alert variant="error">{scene.imageError}</Alert>}
                          </div>

                          {/* Slot 2: 5-10s Short Video */}
                          <div className="mediaSlot">
                            <div className="phaseHead">
                              <span className="fieldLabel">2. Video ngắn ({scene.duration}s)</span>
                              <Button
                                variant={scene.sceneImageFileName && !scene.sceneVideoUrl ? "default" : "outline"}
                                size="sm"
                                disabled={!canAiVideo || !scene.sceneImageFileName || scene.videoStatus === "preparing"}
                                onClick={() => void generateLongSceneVideo(scene)}
                              >
                                <Icon name={scene.sceneVideoUrl ? "refresh" : "video"} size={13} />
                                {scene.videoStatus === "preparing" ? "Đang tạo…" : scene.sceneVideoUrl ? "Tạo lại video" : `Tạo video ${scene.duration}s`}
                              </Button>
                            </div>
                            <div className="mediaSlotThumb">
                              {scene.sceneVideoUrl
                                ? <video key={scene.sceneVideoUrl} src={rel(scene.sceneVideoUrl)} controls muted playsInline />
                                : <span>{scene.sceneImageFileName ? "Đã có ảnh — sẵn sàng tạo video" : "Chờ ảnh phân cảnh ở Pha 1"}</span>}
                            </div>
                            {scene.videoError && <Alert variant="error">{scene.videoError}</Alert>}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="stepFooter">
                  <Button variant="outline" onClick={() => patchDraft({ step: 2 })}>
                    <Icon name="arrowLeft" size={15} />
                    Quay lại danh sách scene
                  </Button>
                  <Button variant="default" onClick={() => patchDraft({ step: 4 })}>
                    Ghép &amp; edit video dài
                    <Icon name="arrowRight" size={15} />
                  </Button>
                </div>
              </Card>
            )}

            {/* STEP 4: ASSEMBLE, EDIT & EXPORT MP4 */}
            {draft.step === 4 && (
              <Card>
                <SectionHeader
                  title={isLong ? "Bước 4 · Ghép & edit thành video dài MP4" : "Bước 4 · Video AI & xuất MP4"}
                  description={
                    isLong
                      ? `Ghép ${draft.scenes.length} clip ngắn 5–10s (${longVideosReady}/${draft.scenes.length} đã có video, tổng ~${totalDuration}s) kèm chuyển cảnh, giọng đọc, phụ đề và logo.`
                      : `Gửi prompt video của ${draft.scenes.length} cảnh kèm ảnh storyboard ${gridLabel} cho AI video${videoBrowserAi?.providerLabel ? ` (${videoBrowserAi.providerLabel})` : ""} (mục tiêu ${draft.productDuration}s), sau đó thêm phụ đề, logo và xuất MP4.`
                  }
                />

                {isProduct && (
                  <div className="aiJobList">
                    {Array.from({ length: expectedSheets }, (_, idx) => {
                      const sheetIndex = idx as 0 | 1;
                      const sheet = draft.storyboardSheets[sheetIndex] || { sheetIndex, status: "idle" as const };
                      const part = draft.scenes.slice(sheetIndex * scenesPerSheet, (sheetIndex + 1) * scenesPerSheet);
                      const partSec = Number(part.reduce((sum, sc) => sum + (Number(sc.duration) || 0), 0).toFixed(1));
                      const generating = sheet.videoStatus === "generating";
                      const state = generating ? "run" : sheet.videoStatus === "ready" ? "done" : sheet.videoStatus === "error" ? "err" : "idle";
                      const provider = videoBrowserAi?.providerLabel || "AI video";
                      return (
                        <section key={sheetIndex} className={cn("aiJob", `isState-${state}`)} aria-label={`Video AI bảng ${sheetIndex + 1}`}>
                          <header className="aiJobHead">
                            <div className="sceneTitleGroup">
                              <strong className="ccH3">Bảng {sheetIndex + 1} · cảnh {sheetIndex * scenesPerSheet + 1}–{sheetIndex * scenesPerSheet + part.length}</strong>
                              {statusBadge(sheet.videoStatus === "generating" ? "preparing" : sheet.videoStatus,"Đã có video", "Chưa tạo")}
                            </div>
                            <span className="ccMuted">{provider} · ~{partSec}s</span>
                          </header>

                          <div className="aiJobFlow">
                            <div className="aiJobCol">
                              <span className="aiJobLabel"><Icon name="image" size={13} /> Ảnh tham chiếu</span>
                              {sheet.url
                                ? <img className="aiJobRef" src={rel(sheet.url)} alt={`Storyboard ${gridLabel} bảng ${sheetIndex + 1}`} />
                                : (
                                  <div className="aiJobSlot">
                                    <Icon name="grid" size={22} />
                                    <span>Chưa có ảnh storyboard {gridLabel}</span>
                                    <Button variant="outline" size="sm" onClick={() => patchDraft({ step: 3 })}>Về Bước 3 để tạo</Button>
                                  </div>
                                )}
                            </div>

                            <div className="aiJobArrow" aria-hidden="true">
                              <Icon name="arrowRight" size={18} />
                              <small>{provider}</small>
                            </div>

                            <div className="aiJobCol">
                              <span className="aiJobLabel"><Icon name="video" size={13} /> Video AI trả về</span>
                              {sheet.videoUrl && !generating ? (
                                <div className={`previewStage aiJobVideo ${aspectClass}`}>
                                  <video key={sheet.videoUrl} src={rel(sheet.videoUrl)} controls playsInline />
                                </div>
                              ) : (
                                <div className={cn("aiJobSlot", generating && "isBusy")} role={generating ? "status" : undefined}>
                                  <Icon name={generating ? "sparkles" : "film"} size={22} />
                                  <span>{generating ? "AI đang tạo video…" : "Video sẽ hiện ở đây"}</span>
                                  <small>{generating ? "Có thể mất vài phút, giữ nguyên trang này." : "Bấm gửi để AI tạo từ prompt + ảnh bên trái."}</small>
                                </div>
                              )}
                            </div>
                          </div>

                          <details className="aiJobPrompt">
                            <summary>Prompt gửi đi ({part.length} cảnh)</summary>
                            <ol>
                              {part.map((sc, i) => (
                                <li key={sc.id}><b>C{sheetIndex * scenesPerSheet + i + 1} · {sc.duration}s</b> {sc.motionPrompt || sc.visualPrompt}</li>
                              ))}
                            </ol>
                          </details>

                          {sheet.videoError && <Alert variant="error">Lỗi video Bảng {sheetIndex + 1}: {sheet.videoError}</Alert>}

                          <div className="aiJobActions">
                            <Button
                              variant={sheet.videoUrl ? "outline" : "default"}
                              disabled={!canAiVideo || !sheet.fileName || pipeBusy || isExporting}
                              onClick={() => void generateSheetVideo(sheetIndex)}
                            >
                              <Icon name={sheet.videoUrl ? "play" : "sparkles"} size={14} />
                              {generating ? "AI đang tạo video…" : sheet.videoUrl ? "Tạo lại video AI" : "Gửi prompt + ảnh cho AI video"}
                            </Button>
                            {!canAiVideo && <small className="ccMuted">Chưa cấu hình Browser AI video ở Cài đặt.</small>}
                          </div>
                        </section>
                      );
                    })}
                    {expectedSheets === 2 && (
                      <Button variant="outline" disabled={!canAiVideo || pipeBusy || isExporting || !draft.storyboardSheets.slice(0, 2).every((sh) => sh.fileName)} onClick={() => { cancelBatchRef.current = false; void runSheets("video", false); }}>
                        <Icon name="sparkles" size={14} />
                        Gửi lần lượt cả 2 bảng
                      </Button>
                    )}
                  </div>
                )}

                <div className="finishBlock">
                  <strong className="ccH3">Hoàn thiện & xuất MP4</strong>
                  <p className="ccMuted">
                    {isProduct ? "Video AI được giữ nguyên, chỉ thêm phụ đề, logo và nhạc nền lên trên." : "Ghép các clip kèm chuyển cảnh, giọng đọc, phụ đề và logo."}
                  </p>
                  <div className="fieldGrid">
                    {(isLong || expectedSheets === 2) && (
                      <label className="ccField">
                        {isLong ? "Kiểu chuyển cảnh" : "Chuyển cảnh giữa 2 clip"}
                        <select value={draft.transitionStyle} onChange={(e) => patchDraft({ transitionStyle: e.target.value as TransitionStyle })}>
                          {TRANSITIONS.map((tr) => <option key={tr.id} value={tr.id}>{tr.label}</option>)}
                        </select>
                      </label>
                    )}
                    <label className="ccField">
                      Nhạc nền (%)
                      <input type="number" min={0} max={100} value={draft.musicVolume} onChange={(e) => patchDraft({ musicVolume: Number(e.target.value) })} />
                    </label>
                  </div>
                </div>

                <Switch
                  checked={draft.includeSubtitles}
                  onChange={(on) => patchDraft({ includeSubtitles: on })}
                  description="Tự động đồng bộ phụ đề theo lời thoại của từng cảnh"
                >
                  Hiển thị phụ đề từ lời thoại từng cảnh
                </Switch>

                <div className="stepFooter">
                  <Button variant="outline" onClick={() => patchDraft({ step: 3 })}>
                    <Icon name="arrowLeft" size={15} />
                    Quay lại Bước 3
                  </Button>
                  <div className="ccActions">
                    {isExporting && (
                      <Button variant="destructive" onClick={stopExport}>
                        <Icon name="square" size={14} />
                        Dừng xuất
                      </Button>
                    )}
                    <Button variant="default" disabled={busyAction === "export" || isExporting || pipeBusy || (isProduct && !allProductVideosReady)} title={isProduct && !allProductVideosReady ? "Cần có video AI cho mọi bảng trước" : undefined} onClick={() => void startExport()}>
                      <Icon name="play" size={15} />
                      {isExporting ? "Đang xuất MP4…" : isLong ? "Ghép & xuất video dài MP4" : "Thêm phụ đề & xuất MP4"}
                    </Button>
                  </div>
                </div>

                {jobMessage.text && (
                  <Alert variant={jobMessage.error ? "error" : draft.exportedFile ? "success" : "info"}>
                    {jobMessage.text}
                  </Alert>
                )}
                {jobLog && <pre className="logBox" ref={(el) => { if (el) el.scrollTop = el.scrollHeight; }}>{jobLog}</pre>}

                {draft.exportedFile && (
                  <div className="sourceBanner">
                    <div>
                      <span className="sourceBannerTitle">Video đã xuất sẵn sàng</span>
                      <p className="ccMuted">Tải tệp MP4 về máy hoặc chuyển sang Chỉnh sửa video để edit sâu thêm (lồng tiếng, che chữ, phụ đề).</p>
                    </div>
                    <div className="ccActions">
                      <LinkButton variant="default" size="sm" href={rel(draft.exportedFile)} download={`channelcue-${draft.createType}-${draft.projectId.slice(0, 8)}.mp4`}>
                        <Icon name="download" size={14} />
                        Tải MP4
                      </LinkButton>
                      <Button variant="outline" size="sm" onClick={() => onOpenInEdit(draft.exportedFile, draft.topic)}>
                        <Icon name="scissors" size={14} />
                        Mở trong Chỉnh sửa video
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            )}
          </div>

          {/* STICKY RIGHT PREVIEW */}
          <aside className="splitSide">
            <Card className="previewSticky">
              <SectionHeader
                as="h3"
                title={draft.step === 4 && draft.exportedFile ? "Video đã xuất" : "Xem trước cảnh"}
                actions={<Badge variant="default">{draft.format} · {totalDuration}s</Badge>}
              />

              {draft.step === 4 && draft.exportedFile ? (
                <div className={`previewStage ${aspectClass}`}>
                  <video key={draft.exportedFile} src={rel(draft.exportedFile)} controls playsInline />
                </div>
              ) : selectedScene ? (
                <>
                  {isLong && (selectedScene.sceneImageUrl || selectedScene.sceneVideoUrl) && (
                    <div className="previewToggleRow" role="group" aria-label="Chế độ xem trước scene">
                      <Button variant={longPreviewTab === "image" ? "default" : "outline"} size="sm" onClick={() => setLongPreviewTab("image")}>
                        Ảnh phân cảnh
                      </Button>
                      <Button variant={longPreviewTab === "video" ? "default" : "outline"} size="sm" onClick={() => setLongPreviewTab("video")}>
                        Video ({selectedScene.duration}s)
                      </Button>
                    </div>
                  )}
                  <div className={`previewStage ${aspectClass}`}>
                    {(() => {
                      const showLongVideo = isLong && longPreviewTab === "video" && selectedScene.sceneVideoUrl;
                      const showLongImage = isLong && (longPreviewTab === "image" || !selectedScene.sceneVideoUrl) && selectedScene.sceneImageUrl;
                      if (showLongVideo) {
                        return <video key={selectedScene.sceneVideoUrl} src={rel(selectedScene.sceneVideoUrl!)} controls muted playsInline />;
                      }
                      if (showLongImage) {
                        return <img src={rel(selectedScene.sceneImageUrl!)} alt={selectedScene.visualPrompt} />;
                      }
                      if (selectedScene.mediaUrl) {
                        return selectedScene.mediaKind === "video"
                          ? <video key={selectedScene.mediaUrl} src={rel(selectedScene.mediaUrl)} controls muted playsInline />
                          : <img src={rel(selectedScene.mediaUrl)} alt={selectedScene.visualPrompt} />;
                      }
                      return (
                        <div className="previewEmpty">
                          <Icon name="film" size={24} />
                          <span>Cảnh chưa có hình/clip</span>
                          <small>{selectedScene.visualPrompt || "Hoàn tất Bước 3 để tạo hình ảnh / video cho cảnh này."}</small>
                        </div>
                      );
                    })()}
                    {logoAsset && <img className="previewLogo" src={rel(logoAsset.url)} alt="Logo" />}
                    {draft.includeSubtitles && selectedScene.narration && <div className="previewSub">{selectedScene.narration}</div>}
                  </div>
                  <div className="previewSceneNav" role="group" aria-label="Chọn cảnh xem trước">
                    {draft.scenes.map((s, idx) => (
                      <button
                        key={s.id}
                        type="button"
                        aria-pressed={s.id === selectedScene.id}
                        className={cn("sceneDot", s.id === selectedScene.id && "isActive")}
                        onClick={() => patchDraft({ selectedSceneId: s.id })}
                      >
                        C{idx + 1}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <div className="emptyState">Chưa có cảnh nào để xem trước.</div>
              )}
            </Card>
          </aside>
        </div>
      )}
      </div>
    </div>
  );
}
