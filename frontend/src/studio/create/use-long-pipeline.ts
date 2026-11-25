import { call, type StoryboardScene } from "../api";
import type { useCreateState } from "./use-create-state";

// AI generation for the long-video flow: scene images and videos, one after another.
export function useLongPipeline(s: ReturnType<typeof useCreateState>) {
  const { setBusyAction, setNotice, cancelBatchRef, imageAssets, patchDraft, updateScene, draft } = s;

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

  return { generateLongSceneImage, generateLongSceneVideo, runLongImagesSequentially, runLongVideosSequentially, runLongFullPipeline };
}
