import { useState } from "react";
import { call, randomHex, type CreateAsset, type StoryboardScene } from "../api";
import { productSpec, defaultSheetsFor, projectFilesReset, type AiScene, scriptKey } from "../storyboard";
import { generateScript as runScriptWorkflow, generateStoryboardSheet as runSheetWorkflow, generateSheetVideo as runVideoWorkflow, editSheetVideo as runEditWorkflow } from "./generation-workflows";
import { generateStoryboard as runStoryboardWorkflow } from "./storyboard-workflow";
import type { useCreateState } from "./use-create-state";
import type { useUploads } from "./use-uploads";

type ScriptAngleKey = "review" | "compare" | "pain" | "deal";

export const ANGLE_LABELS: Record<ScriptAngleKey, string> = {
  review: "Review thật",
  compare: "So sánh",
  pain: "Giải quyết nỗi đau",
  deal: "Săn deal",
};

interface AngleScript {
  angle: ScriptAngleKey;
  hook: string;
  body: string;
  cta: string;
}

interface ProductInfoResponse {
  url: string;
  title: string;
  price: number | null;
  currency: string;
  description: string;
  images: string[];
  rating: number | null;
  reviewCount: number | null;
}

// AI generation for the product flow: script, storyboard scenes, storyboard sheet images and sheet videos.
// The steps live in generation-workflows.ts / storyboard-workflow.ts; this hook only wires React state into them.
export function useProductGeneration(s: ReturnType<typeof useCreateState> & ReturnType<typeof useUploads>) {
  const { draftRef, setBusyAction, setActiveSheetTab, setNotice, cancelBatchRef, canAiScript, canAiImage, canAiVideo, isProduct, patchDraft, updateSheet, fail, applySheetResult } = s;
  const [productUrl, setProductUrl] = useState("");
  const [productUrlError, setProductUrlError] = useState("");
  const [angleScripts, setAngleScripts] = useState<AngleScript[]>([]);
  const request = <T,>(path: string, body: Record<string, unknown>) => call<T>(path, body);
  const latest = () => draftRef.current;
  const ui = { request, patchDraft, setBusyAction, setNotice, fail, latest };

  async function fetchFromProductUrl(): Promise<string> {
    const url = productUrl.trim();
    if (!url) {
      const msg = "Dán link sản phẩm trước";
      setProductUrlError(msg);
      return fail(msg);
    }
    setProductUrlError("");
    setAngleScripts([]);
    setBusyAction("from-url");
    setNotice({ text: "Đang đọc thông tin sản phẩm từ link…" });
    try {
      const res = await call<{ projectId: string; product: ProductInfoResponse; referenceFileNames: string[] }>("create/from-url", { url });
      const importedAssets: CreateAsset[] = (res.referenceFileNames || []).map((fileName) => ({
        id: randomHex(6),
        name: fileName,
        fileName,
        kind: "image",
        url: `/create/assets/${res.projectId}/${encodeURIComponent(fileName)}`,
      }));
      const d = draftRef.current;
      patchDraft({
        ...projectFilesReset(d),
        projectId: res.projectId,
        topic: res.product.title || d.topic,
        assets: importedAssets,
      });
      if (canAiScript) {
        setNotice({ text: "Đã lấy thông tin sản phẩm. Đang viết 4 kịch bản theo góc…" });
        try {
          const angleRes = await call<{ scripts: AngleScript[] }>("create/script-angles", {
            projectId: res.projectId,
            product: res.product,
            targetDuration: draftRef.current.productDuration,
            referenceFileNames: res.referenceFileNames,
          });
          setAngleScripts(angleRes.scripts || []);
          setNotice({ text: `Đã lấy ${importedAssets.length} ảnh mẫu và tạo ${(angleRes.scripts || []).length} kịch bản theo góc.` });
        } catch (angleErr) {
          setNotice({
            text: `Đã lấy thông tin sản phẩm (${importedAssets.length} ảnh), nhưng chưa tạo được kịch bản theo góc: ${angleErr instanceof Error ? angleErr.message : "lỗi"}`,
            error: true,
          });
        }
      } else {
        setNotice({ text: `Đã lấy thông tin sản phẩm và ${importedAssets.length} ảnh mẫu.` });
      }
      return "";
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Không đọc được trang sản phẩm, hãy tải ảnh lên tay";
      setProductUrlError(msg);
      return fail(msg);
    } finally {
      setBusyAction("");
    }
  }

  function applyAngleScript(script: AngleScript) {
    patchDraft({
      scriptHook: script.hook,
      scriptBody: script.body,
      scriptCta: script.cta,
    });
    setNotice({ text: `Đã áp dụng kịch bản góc "${ANGLE_LABELS[script.angle] || script.angle}".` });
  }

  function generateScript(): Promise<string> {
    return runScriptWorkflow(draftRef.current, { ...ui, isProduct, canAi: canAiScript });
  }
  /** Put scenes into the draft and jump to the scene step. */
  function showScenes(scenes: StoryboardScene[]) {
    const d = draftRef.current;
    setActiveSheetTab(0);
    patchDraft({
      scenes,
      scenesScript: scriptKey(d),
      selectedSceneId: scenes[0]?.id || "",
      storyboardSheets: isProduct ? defaultSheetsFor(d.productDuration) : d.storyboardSheets,
      step: 2,
    });
  }
  function generateStoryboard(): Promise<string> {
    return runStoryboardWorkflow(draftRef.current, {
      isProduct, canAi: canAiScript, latest, requestScenes: (body) => call<{ scenes: AiScene[]; filledScenes?: number }>("create/storyboard", body),
      patchDraft, showScenes, setBusyAction, setNotice, fail,
    });
  }
  function generateStoryboardSheet(sheetIndex: number): Promise<string> {
    return runSheetWorkflow(draftRef.current, sheetIndex, { ...ui, canAi: canAiImage, updateSheet, applySheetResult });
  }
  function generateSheetVideo(sheetIndex: number): Promise<string> {
    const before = draftRef.current.storyboardSheets[sheetIndex];
    return runVideoWorkflow(draftRef.current, sheetIndex, { ...ui, canAi: canAiVideo, updateSheet }).then((err) => {
      // Video mới đã có: dừng lượt dựng của video cũ để không chiếm hàng đợi.
      if (!err && before?.editStatus === "generating") void call(`jobs/${before.editJobId}/stop`, {}).catch(() => {});
      return err;
    });
  }

  const editSheetVideo = (sheetIndex: number) => runEditWorkflow(draftRef.current, sheetIndex, { ...ui, updateSheet });

  /** Chạy lần lượt từng bảng; bỏ qua bảng đã xong trừ khi `redo`. Dừng ở bảng lỗi đầu tiên. */
  async function runSheets(kind: "image" | "video", redo: boolean): Promise<string> {
    const n = productSpec(draftRef.current.productDuration).sheets;
    for (let idx = 0; idx < n; idx++) {
      if (cancelBatchRef.current) return "Đã dừng";
      const sh = draftRef.current.storyboardSheets[idx];
      if (!redo && (kind === "image" ? sh?.status : sh?.videoStatus) === "ready") continue;
      const err = await (kind === "image" ? generateStoryboardSheet : generateSheetVideo)(idx);
      if (err) return err;
    }
    return "";
  }
  async function generateAllStoryboardSheets() {
    cancelBatchRef.current = false;
    await runSheets("image", true);
  }

  return {
    productUrl,
    setProductUrl,
    productUrlError,
    angleScripts,
    fetchFromProductUrl,
    applyAngleScript,
    generateScript,
    generateStoryboard,
    generateStoryboardSheet,
    generateSheetVideo,
    editSheetVideo,
    runSheets,
    generateAllStoryboardSheets,
  };
}
