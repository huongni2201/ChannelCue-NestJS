import { call, type StoryboardScene } from "../api";
import { productSpec, defaultSheetsFor, type AiScene } from "../storyboard";
import { generateScript as runScriptWorkflow, generateStoryboardSheet as runSheetWorkflow, generateSheetVideo as runVideoWorkflow } from "./generation-workflows";
import { generateStoryboard as runStoryboardWorkflow } from "./storyboard-workflow";
import type { useCreateState } from "./use-create-state";
import type { useUploads } from "./use-uploads";

// AI generation for the product flow: script, storyboard scenes, storyboard sheet images and sheet videos.
// The steps live in generation-workflows.ts / storyboard-workflow.ts; this hook only wires React state into them.
export function useProductGeneration(s: ReturnType<typeof useCreateState> & ReturnType<typeof useUploads>) {
  const { draftRef, setBusyAction, setActiveSheetTab, setNotice, cancelBatchRef, canAiScript, canAiImage, canAiVideo, isProduct, patchDraft, updateSheet, fail, applySheetResult } = s;
  const request = <T,>(path: string, body: Record<string, unknown>) => call<T>(path, body);
  const ui = { request, patchDraft, setBusyAction, setNotice, fail };

  function generateScript(): Promise<string> {
    return runScriptWorkflow(draftRef.current, { ...ui, isProduct, canAi: canAiScript });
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
  function generateStoryboardSheet(sheetIndex: 0 | 1): Promise<string> {
    return runSheetWorkflow(draftRef.current, sheetIndex, { ...ui, canAi: canAiImage, updateSheet, applySheetResult });
  }
  function generateSheetVideo(sheetIndex: 0 | 1): Promise<string> {
    return runVideoWorkflow(draftRef.current, sheetIndex, { ...ui, canAi: canAiVideo, updateSheet });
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
