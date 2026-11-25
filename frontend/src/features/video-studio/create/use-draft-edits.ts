import { randomHex, type CreateVideoType, type ProductDuration, type StoryboardScene } from "../api";
import { productSpec, defaultSheetsFor } from "../storyboard";
import type { useCreateState } from "./use-create-state";

// Plain edits of the draft: flow type, duration, assets, report chips, and the scene list (add, copy, delete, move).
export function useDraftEdits(s: ReturnType<typeof useCreateState>) {
  const { setDraft, setActiveSheetTab, setNotice, isLong, imageAssets, scenesPerSheet, expectedProductScenes, draft } = s;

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

  return { switchFlowType, changeProductDuration, removeAsset, toggleReportChip, toggleSceneRef, addScene, duplicateScene, deleteScene, moveScene };
}
