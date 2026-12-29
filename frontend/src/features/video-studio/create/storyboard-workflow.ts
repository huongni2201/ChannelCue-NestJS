// Workflow "tạo danh sách cảnh" of the Tạo video page: validate the draft, pick the script, ask the AI (or build locally)
// and fall back to local scenes on error. The hook passes in its state setters and the HTTP call, so this file has no
// React and no HTTP client and tests drive it with fakes (test/studio-storyboard-workflow.test.mts).
import { buildLocalScenes, hasReportContent, mapAiScenes, productSpec, storyboardScript, type AiScene } from "../storyboard.ts";
import type { CreateDraft, StoryboardScene } from "../api";
import { STALE_PROJECT } from "./once.ts";

interface StoryboardDeps {
  isProduct: boolean;
  canAi: boolean;
  latest: () => CreateDraft;
  /** POST create/storyboard. */
  requestScenes: (body: Record<string, unknown>) => Promise<{ scenes?: AiScene[]; filledScenes?: number }>;
  patchDraft: (patch: Partial<CreateDraft>) => void;
  showScenes: (scenes: StoryboardScene[]) => void;
  setBusyAction: (action: string) => void;
  setNotice: (notice: { text: string }) => void;
  /** Shows the error and returns it. */
  fail: (text: string) => string;
}

/** Returns "" on success, else the error text (the pipeline stops on it). On AI error the local scenes are still shown. */
export async function generateStoryboard(draft: CreateDraft, deps: StoryboardDeps): Promise<string> {
  const { isProduct, canAi, latest, requestScenes, patchDraft, showScenes, setBusyAction, setNotice, fail } = deps;
  const imageAssets = draft.assets.filter((a) => a.kind === "image");
  if (isProduct && imageAssets.length === 0) {
    return fail("Video tạo sản phẩm bắt buộc phải có ít nhất 1 ảnh mẫu sản phẩm.");
  }
  const { hook, body, cta, split } = storyboardScript(draft);
  if (split) {
    patchDraft({ scriptHook: hook, scriptBody: body, scriptCta: cta });
  } else if (!hook && !body && !cta && !draft.topic.trim() && !hasReportContent(draft)) {
    return fail("Nhập chủ đề hoặc viết kịch bản trước khi tạo danh sách cảnh.");
  }

  const spec = productSpec(draft.productDuration);

  if (!canAi) {
    const scenes = buildLocalScenes(draft, isProduct);
    showScenes(scenes);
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
    const res = await requestScenes({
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
      language: draft.language,
      hook,
      body,
      cta,
      assets: imageAssets.map((a) => ({ name: a.name, kind: a.kind })),
    });
    if (latest().projectId !== draft.projectId) {
      setBusyAction("");
      return fail(STALE_PROJECT);
    }
    const mapped = mapAiScenes(res.scenes || [], draft, imageAssets, isProduct);
    const finalScenes = mapped.length ? mapped : buildLocalScenes(draft, isProduct);
    showScenes(finalScenes);
    setNotice({
      text: isProduct
        ? `Đã tạo ${finalScenes.length} cảnh cho ${spec.sheets} bảng storyboard ${spec.gridLabel} (${draft.productDuration}s).${res.filledScenes ? ` Lưu ý: AI trả thiếu ${res.filledScenes} cảnh, các cảnh đó chỉ có mô tả chung và chưa có lời.` : ""}`
        : `Đã tạo ${finalScenes.length} scene video dài (mỗi scene 5–10s).`,
    });
  } catch (e) {
    if (latest().projectId !== draft.projectId) {
      setBusyAction("");
      return fail(STALE_PROJECT);
    }
    showScenes(buildLocalScenes(draft, isProduct));
    setBusyAction("");
    return fail(`AI chia cảnh lỗi (${(e as Error).message}), đã tự tạo danh sách cảnh cục bộ để bạn chỉnh tiếp.`);
  }
  setBusyAction("");
  return "";
}
