import { call, type StoryboardScene } from "../api";
import { productSpec, defaultSheetsFor, type AiScene } from "../storyboard";
import { generateStoryboard as runStoryboardWorkflow } from "./storyboard-workflow";
import type { useCreateState } from "./use-create-state";
import type { useUploads } from "./use-uploads";

// AI generation for the product flow: script, storyboard scenes, storyboard sheet images and sheet videos.
export function useProductGeneration(s: ReturnType<typeof useCreateState> & ReturnType<typeof useUploads>) {
  const { draftRef, setBusyAction, setActiveSheetTab, setNotice, cancelBatchRef, canAiScript, canAiImage, canAiVideo, isProduct, imageAssets, gridLabel, scenesPerSheet, patchDraft, updateSheet, fail, draft, applySheetResult } = s;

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
  /** Put scenes into the draft and jump to the scene step. */
  function showScenes(scenes: StoryboardScene[]) {
    const d = draftRef.current;
    setActiveSheetTab(0);
    patchDraft({
      scenes,
      selectedSceneId: scenes[0]?.id || "",
      storyboardSheets: isProduct ? defaultSheetsFor(d.productDuration) : d.storyboardSheets,
      step: 2,
    });
  }
  function generateStoryboard(): Promise<string> {
    return runStoryboardWorkflow(draftRef.current, {
      isProduct, canAi: canAiScript, requestScenes: (body) => call<{ scenes: AiScene[] }>("create/storyboard", body),
      patchDraft, showScenes, setBusyAction, setNotice, fail,
    });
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
  async function generateAllStoryboardSheets() {
    cancelBatchRef.current = false;
    await runSheets("image", true);
  }

  return { generateScript, generateStoryboard, generateStoryboardSheet, generateSheetVideo, runSheets, generateAllStoryboardSheets };
}
