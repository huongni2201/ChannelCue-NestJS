import { call, randomHex, type StoryboardScene } from "../api";
import { productSpec, hasReportContent, defaultSheetsFor, buildLocalProductScenes, buildLocalLongScenes } from "../storyboard";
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
  async function generateAllStoryboardSheets() {
    cancelBatchRef.current = false;
    await runSheets("image", true);
  }

  return { generateScript, generateStoryboard, generateStoryboardSheet, generateSheetVideo, runSheets, generateAllStoryboardSheets };
}
