// Workflows "AI viết kịch bản", "tạo ảnh storyboard của một bảng" và "tạo video của một bảng" of the Tạo video page.
// Same shape as storyboard-workflow.ts: the hook passes in its setters and the HTTP call, so there is no React and no
// HTTP client here and tests drive them with fakes (test/studio-generation-workflows.test.mts).
import { MAY_HAVE_SENT } from "../../../../../shared/video-jobs.ts";
import { NO_EDIT, productSpec } from "../storyboard.ts";
import type { CreateDraft, StoryboardSheet } from "../api";
import { once, STALE_PROJECT } from "./once.ts";

interface UiDeps {
  /** POST create/<path>. */
  request: <T>(path: string, body: Record<string, unknown>) => Promise<T>;
  patchDraft: (patch: Partial<CreateDraft>) => void;
  setBusyAction: (action: string) => void;
  setNotice: (notice: { text: string }) => void;
  /** Shows the error and returns it. */
  fail: (text: string) => string;
}
interface SheetDeps extends UiDeps {
  canAi: boolean;
  updateSheet: (sheetIndex: number, patch: Partial<StoryboardSheet>) => void;
  latest: () => CreateDraft;
}
interface SheetResult {
  sheetIndex: number;
  sheetFileName: string;
  sheetUrl: string;
  tiles: { index: number; row: number; col: number; fileName: string; url: string }[];
}

/** Đổi một trong các mục này trong lúc chờ AI thì phản hồi thuộc yêu cầu cũ. */
const SCRIPT_INPUTS = ["projectId", "sourceMode", "topic", "existingScript", "scriptHook", "scriptBody", "scriptCta"] as const;

/** Each workflow returns "" on success, else the error text (the pipeline stops on it). */
export async function generateScript(draft: CreateDraft, deps: UiDeps & { isProduct: boolean; canAi: boolean; latest: () => CreateDraft }): Promise<string> {
  const { isProduct, canAi, latest, request, patchDraft, setBusyAction, setNotice, fail } = deps;
  const imageAssets = draft.assets.filter((a) => a.kind === "image");
  if (isProduct && imageAssets.length === 0) {
    return fail("Video tạo sản phẩm bắt buộc phải tải ít nhất 1 ảnh mẫu sản phẩm trước khi AI lên content.");
  }
  if (!canAi) {
    return fail("Chưa cấu hình AI (hoặc GEMINI_API_KEY). Bạn có thể tự nhập kịch bản bên dưới.");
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
    const res = await request<{ hook: string; body: string; cta: string }>("create/script", {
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
    const now = latest();
    if (SCRIPT_INPUTS.some((key) => now[key] !== draft[key])) {
      setBusyAction("");
      return fail("Nội dung đã đổi trong lúc AI viết nên kết quả không được áp dụng. Bấm tạo lại nếu vẫn cần.");
    }
    patchDraft({ scriptHook: res.hook, scriptBody: res.body, scriptCta: res.cta });
    setNotice({ text: "AI đã lên xong content. Bạn có thể chỉnh trực tiếp rồi bấm tạo storyboard / scene." });
    setBusyAction("");
    return "";
  } catch (e) {
    setBusyAction("");
    return fail((e as Error).message);
  }
}

type ImageDeps = SheetDeps & { applySheetResult: (sheetIndex: number, res: SheetResult) => void };

export function generateStoryboardSheet(draft: CreateDraft, sheetIndex: number, deps: ImageDeps): Promise<string> {
  return once(`${draft.projectId}|${sheetIndex}|sheet-image`, () => sendSheetImage(draft, sheetIndex, deps));
}

async function sendSheetImage(draft: CreateDraft, sheetIndex: number, deps: ImageDeps): Promise<string> {
  const { canAi, request, updateSheet, applySheetResult, setBusyAction, setNotice, fail, latest } = deps;
  const spec = productSpec(draft.productDuration);
  const imageAssets = draft.assets.filter((a) => a.kind === "image");
  if (imageAssets.length === 0) {
    return fail(`Cần ít nhất 1 ảnh mẫu sản phẩm để tạo storyboard ${spec.gridLabel}.`);
  }
  if (!canAi) {
    return fail(`Cần cấu hình AI để tạo ảnh Storyboard ${spec.gridLabel} (hoặc dùng nút tải ảnh ${spec.gridLabel} có sẵn để cắt).`);
  }
  const slice = draft.scenes.slice(sheetIndex * spec.scenesPerSheet, (sheetIndex + 1) * spec.scenesPerSheet);
  if (!slice.length) return fail(`Chưa có cảnh cho Bảng ${sheetIndex + 1}.`);

  setBusyAction(`sheet-${sheetIndex}`);
  updateSheet(sheetIndex, { status: "generating", error: undefined });
  setNotice({ text: `Đang tạo ảnh Storyboard ${spec.gridLabel} (Bảng ${sheetIndex + 1}/${spec.sheets}) từ ảnh mẫu và tự cắt thành ${spec.scenesPerSheet} cảnh…` });
  try {
    const res = await request<SheetResult>("create/storyboard-sheet", {
      projectId: draft.projectId,
      sheetIndex,
      gridSize: spec.grid,
      targetDuration: draft.productDuration,
      format: draft.format,
      topic: draft.topic,
      referenceFileNames: imageAssets.map((a) => a.fileName),
      ...(sheetIndex > 0 && { styleFileName: draft.storyboardSheets[0]?.fileName }),
      scenes: slice.map((s) => ({ id: s.id, visualPrompt: s.visualPrompt, narration: s.narration })),
    });
    if (latest().projectId !== draft.projectId) {
      setBusyAction("");
      return fail(STALE_PROJECT);
    }
    applySheetResult(sheetIndex, res);
    setNotice({ text: `Đã tạo và cắt xong Bảng Storyboard ${sheetIndex + 1} (${spec.scenesPerSheet} cảnh).` });
    setBusyAction("");
    return "";
  } catch (e) {
    const msg = (e as Error).message;
    if (latest().projectId !== draft.projectId) {
      setBusyAction("");
      return fail(STALE_PROJECT);
    }
    updateSheet(sheetIndex, { status: "error", error: msg });
    setBusyAction("");
    return fail(`Bảng ${sheetIndex + 1} gặp lỗi: ${msg}`);
  }
}

// Bước 4 (sản phẩm): đưa prompt video của các cảnh trong bảng + ảnh storyboard cho AI video đã chọn.
export function generateSheetVideo(draft: CreateDraft, sheetIndex: number, deps: SheetDeps): Promise<string> {
  return once(`${draft.projectId}|${sheetIndex}|sheet-video`, () => sendSheetVideo(draft, sheetIndex, deps));
}

/** Thân yêu cầu tạo video của một bảng: nút gửi và nút copy prompt dùng chung nên không lệch nhau. */
export function sheetVideoBody(draft: CreateDraft, sheetIndex: number) {
  const spec = productSpec(draft.productDuration);
  const slice = draft.scenes.slice(sheetIndex * spec.scenesPerSheet, (sheetIndex + 1) * spec.scenesPerSheet);
  return {
    projectId: draft.projectId,
    sheetIndex,
    sheetCount: spec.sheets,
    gridSize: spec.grid,
    targetDuration: draft.productDuration,
    format: draft.format,
    topic: draft.topic,
    sheetFileName: draft.storyboardSheets[sheetIndex]?.fileName,
    scenes: slice.map((s) => ({ duration: s.duration, motionPrompt: s.motionPrompt, visualPrompt: s.visualPrompt, narration: s.narration })),
    // Kịch bản đã duyệt cho người dựng.
    brief: {
      audience: draft.targetAudience, painPoints: draft.painPoints, angle: draft.contentAngle,
      hook: draft.scriptHook, body: draft.scriptBody, cta: draft.scriptCta,
      language: draft.language,
    },
  };
}

async function sendSheetVideo(draft: CreateDraft, sheetIndex: number, deps: SheetDeps): Promise<string> {
  const { canAi, request, updateSheet, setBusyAction, setNotice, fail, latest } = deps;
  const spec = productSpec(draft.productDuration);
  const sheet = draft.storyboardSheets[sheetIndex];
  if (!canAi) return fail("Chưa cấu hình Browser AI web ở Cài đặt để tạo video AI.");
  if (!sheet?.fileName) return fail(`Bảng ${sheetIndex + 1} chưa có ảnh storyboard ${spec.gridLabel} để gửi cho AI video.`);
  if (sheet.videoError?.includes(MAY_HAVE_SENT) && !window.confirm("Lượt trước có thể đã gửi. Gửi lại có thể bị tính lượt hai lần. Gửi lại?")) return fail(sheet.videoError);
  setBusyAction(`video-${sheetIndex}`);
  updateSheet(sheetIndex, { videoStatus: "generating", videoError: undefined });
  setNotice({ text: `Đang gửi prompt + ảnh storyboard ${spec.gridLabel} Bảng ${sheetIndex + 1} cho AI video (có thể mất vài phút)…` });
  try {
    const res = await request<{ fileName: string; url: string; editJobId?: string; editFileName?: string }>("create/storyboard-video", sheetVideoBody(draft, sheetIndex));
    if (latest().projectId !== draft.projectId) {
      setBusyAction("");
      return fail(STALE_PROJECT);
    }
    updateSheet(sheetIndex, { videoFileName: res.fileName, videoUrl: res.url, videoStatus: "ready", videoError: undefined,
      ...NO_EDIT, ...(res.editJobId && { editJobId: res.editJobId, editFileName: res.editFileName, editStatus: "generating" as const }),
    });
    setNotice({ text: `AI đã tạo xong video Bảng ${sheetIndex + 1}.${res.editJobId ? " Antigravity đang dựng lại, theo dõi ngay tại đây." : ""}` });
    setBusyAction("");
    return "";
  } catch (e) {
    const msg = (e as Error).message;
    if (latest().projectId !== draft.projectId) {
      setBusyAction("");
      return fail(STALE_PROJECT);
    }
    updateSheet(sheetIndex, { videoStatus: "error", videoError: msg });
    setBusyAction("");
    return fail(`Video Bảng ${sheetIndex + 1} gặp lỗi: ${msg}`);
  }
}

/** Giao video đang có của bảng cho Antigravity dựng lại; không gọi AI video nên không tốn lượt. */
export function editSheetVideo(draft: CreateDraft, sheetIndex: number, deps: Omit<SheetDeps, "canAi">): Promise<string> {
  return once(`${draft.projectId}|${sheetIndex}|sheet-edit`, () => sendSheetEdit(draft, sheetIndex, deps));
}

async function sendSheetEdit(draft: CreateDraft, sheetIndex: number, { request, updateSheet, setNotice, fail, latest }: Omit<SheetDeps, "canAi">): Promise<string> {
  const { videoFileName } = draft.storyboardSheets[sheetIndex] ?? {};
  if (!videoFileName) return fail(`Bảng ${sheetIndex + 1} chưa có video để dựng lại.`);
  try {
    const res = await request<{ editJobId: string; editFileName: string }>("create/storyboard-edit", { ...sheetVideoBody(draft, sheetIndex), videoFileName });
    const now = latest();
    if (now.projectId !== draft.projectId || now.storyboardSheets[sheetIndex]?.videoFileName !== videoFileName) {
      await request(`jobs/${res.editJobId}/stop`, {}).catch(() => {});
      return fail(`Video Bảng ${sheetIndex + 1} đã đổi nên lượt dựng lại được dừng.`);
    }
    updateSheet(sheetIndex, { editJobId: res.editJobId, editFileName: res.editFileName, editStatus: "generating", editError: undefined });
    setNotice({ text: `Đã giao video Bảng ${sheetIndex + 1} cho Antigravity dựng lại.` });
    return "";
  } catch (e) {
    return fail(`Dựng lại video Bảng ${sheetIndex + 1} lỗi: ${(e as Error).message}`);
  }
}
