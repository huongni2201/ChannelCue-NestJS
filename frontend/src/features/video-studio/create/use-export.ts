import { call } from "../api";
import { productSpec } from "../storyboard";
import type { useCreateState } from "./use-create-state";

// Starting and stopping the MP4 export.
export function useExport(s: ReturnType<typeof useCreateState>) {
  const { draftRef, setBusyAction, isProduct, isLong, scenesPerSheet, patchDraft, draft, watched, onStartJob, onJobError } = s;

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
        voiceover: draft.voiceover === true,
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

  return { startExport, stopExport };
}
