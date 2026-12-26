import { call, type StoryboardScene } from "../api";
import { generateLongSceneImage as runImage, generateLongSceneVideo as runVideo, runLongFull, runLongImages, runLongVideos } from "./long-workflow";
import type { useCreateState } from "./use-create-state";

// AI generation for the long-video flow: scene images and videos, one after another.
// The steps live in long-workflow.ts; this hook only wires React state into them.
export function useLongPipeline(s: ReturnType<typeof useCreateState>) {
  const { draftRef, setBusyAction, setNotice, cancelBatchRef, imageAssets, patchDraft, updateScene, draft } = s;
  const deps = { request: <T,>(path: string, body: Record<string, unknown>) => call<T>(path, body), updateScene, patchDraft, setBusyAction, setNotice, cancel: cancelBatchRef, latest: () => draftRef.current };

  return {
    generateLongSceneImage: (scene: StoryboardScene) => runImage(draft, scene, imageAssets, deps),
    generateLongSceneVideo: (scene: StoryboardScene, overrideImageFileName?: string) => runVideo(draft, scene, overrideImageFileName, deps),
    runLongImagesSequentially: () => runLongImages(draft, imageAssets, deps),
    runLongVideosSequentially: (imageMap?: Map<string, string>) => runLongVideos(draft, deps, imageMap),
    runLongFullPipeline: () => runLongFull(draft, imageAssets, deps),
  };
}
