// Workflows of the long-video flow of "Tạo video": scene image (phase 1), scene video (phase 2) and the loops that run
// them one after another. Same shape as storyboard-workflow.ts: the hook passes in its setters and the HTTP call, so there
// is no React and no HTTP client here and tests drive them with fakes (test/studio-long-workflow.test.mts).
import { MAY_HAVE_SENT } from "../../../../../shared/video-jobs.ts";
import type { CreateDraft, StoryboardScene } from "../api";
import { once, STALE_PROJECT } from "./once.ts";

interface LongDeps {
  /** POST create/<path>. */
  request: <T>(path: string, body: Record<string, unknown>) => Promise<T>;
  updateScene: (id: string, patch: Partial<StoryboardScene>) => void;
  patchDraft: (patch: Partial<CreateDraft>) => void;
  setBusyAction: (action: string) => void;
  setNotice: (notice: { text: string; error?: boolean }) => void;
  /** Set to true by the "Dừng" button; the loops check it before each scene. */
  cancel: { current: boolean };
  /** The draft as it is now, not as it was when the run started. */
  latest: () => CreateDraft;
}

const clampDuration = (n: number) => Math.max(5, Math.min(10, Math.round(n)));

/** Phase 1: create the image of ONE scene from the reference images + the scene prompt. null on error (the scene shows it). */
export function generateLongSceneImage(
  draft: CreateDraft, scene: StoryboardScene, imageAssets: CreateDraft["assets"], deps: LongDeps,
): Promise<{ fileName: string; url: string } | null> {
  return once(`${draft.projectId}|${scene.id}|image`, () => sendSceneImage(draft, scene, imageAssets, deps));
}

async function sendSceneImage(
  draft: CreateDraft, scene: StoryboardScene, imageAssets: CreateDraft["assets"], deps: LongDeps,
): Promise<{ fileName: string; url: string } | null> {
  const { request, updateScene, latest } = deps;
  const refIds = scene.refAssetIds?.length ? scene.refAssetIds : imageAssets.map((a) => a.id);
  const refFileNames = imageAssets.filter((a) => refIds.includes(a.id)).map((a) => a.fileName);
  updateScene(scene.id, { imageStatus: "preparing", imageError: undefined, status: "preparing", error: undefined });
  try {
    const res = await request<{ kind: "image"; fileName: string; url: string }>("create/scene-media", {
      projectId: draft.projectId,
      source: "ai-image",
      prompt: scene.visualPrompt || scene.narration || draft.topic,
      format: draft.format,
      referenceFileNames: refFileNames,
    });
    if (latest().projectId !== draft.projectId) return null;
    // Đọc cảnh lúc này: video có thể vừa được tạo xong từ ảnh cũ trong lúc chờ ảnh mới.
    const now = latest().scenes.find((s) => s.id === scene.id) ?? scene;
    updateScene(scene.id, {
      sceneImageFileName: res.fileName,
      sceneImageUrl: res.url,
      imageStatus: "ready",
      imageError: undefined,
      // Ảnh mới thì video cũ không còn khớp. Tệp cũ vẫn giữ để người dùng lấy lại.
      ...(now.sceneVideoFileName ? { videoStale: true, videoStatus: "idle" } : {}),
      mediaSource: "ai-image", mediaFileName: res.fileName, mediaUrl: res.url, mediaKind: "image", status: "ready", error: undefined,
    });
    return { fileName: res.fileName, url: res.url };
  } catch (e) {
    if (latest().projectId !== draft.projectId) return null;
    const msg = (e as Error).message;
    updateScene(scene.id, { imageStatus: "error", imageError: msg, status: "error", error: msg });
    return null;
  }
}

/** Phase 2: create the 5-10s video of ONE scene from its scene image. false on error or when the image changed meanwhile (the scene shows it). */
export function generateLongSceneVideo(
  draft: CreateDraft, scene: StoryboardScene, overrideImageFileName: string | undefined, deps: LongDeps,
): Promise<boolean> {
  return once(`${draft.projectId}|${scene.id}|video`, () => sendSceneVideo(draft, scene, overrideImageFileName, deps));
}

/** Thân yêu cầu tạo video của một cảnh: nút gửi và nút copy prompt dùng chung. */
export function sceneVideoBody(draft: CreateDraft, scene: StoryboardScene, imageFileName: string) {
  return {
    projectId: draft.projectId,
    source: "ai-video",
    prompt: scene.visualPrompt || scene.narration || draft.topic,
    motionPrompt: scene.motionPrompt || "",
    narration: scene.narration,
    language: draft.language,
    imageFileName,
    duration: clampDuration(Number(scene.duration) || 6),
    format: draft.format,
  };
}

async function sendSceneVideo(
  draft: CreateDraft, scene: StoryboardScene, overrideImageFileName: string | undefined, deps: LongDeps,
): Promise<boolean> {
  const { request, updateScene, latest } = deps;
  const imgFile = overrideImageFileName || scene.sceneImageFileName;
  if (!imgFile) {
    updateScene(scene.id, { videoStatus: "error", videoError: "Cần tạo ảnh cho phân cảnh này trước khi tạo video" });
    return false;
  }
  if (scene.videoError?.includes(MAY_HAVE_SENT) && !window.confirm(`Lượt trước có thể đã gửi. Gửi lại có thể bị tính lượt hai lần. Gửi lại?`)) return false;
  const dur = clampDuration(Number(scene.duration) || 6);
  updateScene(scene.id, { videoStatus: "preparing", videoError: undefined, status: "preparing", error: undefined });
  try {
    const res = await request<{ kind: "video"; fileName: string; url: string; duration?: number }>("create/scene-media", sceneVideoBody(draft, scene, imgFile));
    if (latest().projectId !== draft.projectId) return false;
    // Ảnh cảnh đã đổi trong lúc chờ: giữ tệp video nhưng không coi nó khớp với ảnh mới.
    const image = latest().scenes.find((s) => s.id === scene.id)?.sceneImageFileName;
    const stale = !!image && image !== imgFile;
    updateScene(scene.id, {
      sceneVideoFileName: res.fileName,
      sceneVideoUrl: res.url,
      videoStatus: stale ? "idle" : "ready",
      videoStale: stale,
      videoError: undefined,
      duration: res.duration ? clampDuration(res.duration) : dur,
      ...(stale ? {} : { mediaSource: "ai-video", mediaFileName: res.fileName, mediaUrl: res.url, mediaKind: "video" }),
      status: "ready",
      error: undefined,
    });
    return !stale;
  } catch (e) {
    if (latest().projectId !== draft.projectId) return false;
    const msg = (e as Error).message;
    updateScene(scene.id, { videoStatus: "error", videoError: msg, status: "error", error: msg });
    return false;
  }
}

/** Scene id → image file name for every scene that has an image after the run. Skips scenes that already have one. */
export async function runLongImages(draft: CreateDraft, imageAssets: CreateDraft["assets"], deps: LongDeps): Promise<Map<string, string>> {
  const { cancel, setBusyAction, setNotice, patchDraft, latest } = deps;
  const moved = () => latest().projectId !== draft.projectId;
  const generated = new Map<string, string>();
  cancel.current = false;
  setBusyAction("long-images");
  let okCount = 0;
  const total = draft.scenes.length;
  for (let i = 0; i < total; i++) {
    if (cancel.current || moved()) break;
    const sc = latest().scenes.find((s) => s.id === draft.scenes[i].id);
    if (!sc) continue;
    if (sc.sceneImageFileName) {
      generated.set(sc.id, sc.sceneImageFileName);
      okCount++;
      continue;
    }
    setNotice({ text: `Pha 1 · Đang tạo ảnh phân cảnh ${i + 1}/${total} từ ảnh tham chiếu…` });
    patchDraft({ selectedSceneId: sc.id });
    const res = await generateLongSceneImage(draft, sc, imageAssets, deps);
    if (res) {
      generated.set(sc.id, res.fileName);
      okCount++;
    }
  }
  setBusyAction("");
  if (moved()) {
    setNotice({ text: STALE_PROJECT, error: true });
    return generated;
  }
  setNotice(cancel.current
    ? { text: `Đã dừng tạo ảnh. Hiện có ${okCount}/${total} phân cảnh đã có ảnh.` }
    : okCount === total
      ? { text: `Đã tạo xong toàn bộ ${total}/${total} ảnh phân cảnh! Sẵn sàng bắt đầu tạo video ngắn 5–10s cho từng scene.` }
      : { text: `Hoàn tất lượt tạo ảnh: ${okCount}/${total} scene thành công. Kiểm tra các scene lỗi để tạo lại.`, error: true });
  return generated;
}

export async function runLongVideos(draft: CreateDraft, deps: LongDeps, imageMap?: Map<string, string>): Promise<void> {
  const { cancel, setBusyAction, setNotice, patchDraft, latest } = deps;
  const moved = () => latest().projectId !== draft.projectId;
  // Ảnh của cảnh đi trước bảng của pha 1: người dùng có thể đã tạo lại ảnh sau đó.
  const resolvedImage = (sc: StoryboardScene) => sc.sceneImageFileName || imageMap?.get(sc.id);
  const missingImages = draft.scenes.filter((s) => !resolvedImage(s));
  if (missingImages.length > 0) {
    return setNotice({ text: `Còn ${missingImages.length} phân cảnh chưa có ảnh. Hãy tạo hết ảnh cho các scene trước rồi mới tạo video.`, error: true });
  }
  cancel.current = false;
  setBusyAction("long-videos");
  let okCount = 0;
  const total = draft.scenes.length;
  for (let i = 0; i < total; i++) {
    if (cancel.current || moved()) break;
    const sc = latest().scenes.find((s) => s.id === draft.scenes[i].id);
    if (!sc) continue;
    if (sc.sceneVideoFileName && !sc.videoStale) {
      okCount++;
      continue;
    }
    setNotice({ text: `Pha 2 · Đang tạo video ngắn (${sc.duration}s) cho phân cảnh ${i + 1}/${total}…` });
    patchDraft({ selectedSceneId: sc.id });
    const ok = await generateLongSceneVideo(draft, sc, resolvedImage(sc), deps);
    if (ok) okCount++;
  }
  setBusyAction("");
  if (moved()) return setNotice({ text: STALE_PROJECT, error: true });
  setNotice(cancel.current
    ? { text: `Đã dừng tạo video. Hiện có ${okCount}/${total} scene đã có video 5–10s.` }
    : okCount === total
      ? { text: `Đã tạo xong toàn bộ ${total}/${total} clip video 5–10s! Tải từng clip hoặc copy prompt ở bên dưới.` }
      : { text: `Hoàn tất lượt tạo video: ${okCount}/${total} scene thành công. Bạn có thể tạo lại riêng các scene bị lỗi.`, error: true });
}

/** Phase 1 then phase 2; stops before phase 2 when cancelled or when some scene has no image. */
export async function runLongFull(draft: CreateDraft, imageAssets: CreateDraft["assets"], deps: LongDeps): Promise<void> {
  const imgMap = await runLongImages(draft, imageAssets, deps);
  if (deps.cancel.current || deps.latest().projectId !== draft.projectId) return;
  if (imgMap.size < draft.scenes.length) {
    return deps.setNotice({ text: `Mới tạo được ${imgMap.size}/${draft.scenes.length} ảnh phân cảnh — dừng trước pha tạo video để bạn xử lý scene lỗi.`, error: true });
  }
  await runLongVideos(draft, deps, imgMap);
}
