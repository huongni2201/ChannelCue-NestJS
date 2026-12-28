import { useState } from "react";
import { call, uploadCreateAsset, type Job } from "../api";
import { editedClips, productSpec } from "../storyboard";
import type { useCreateState } from "./use-create-state";

interface HookVariantDraft {
  text: string;
  title: string;
}

export interface VariantJobState {
  id: string;
  index: number;
  title: string;
  job: Job | null;
}

// Starting and stopping the MP4 export (single and batch hook variants).
export function useExport(s: ReturnType<typeof useCreateState>) {
  const { draftRef, setBusyAction, isProduct, isLong, patchDraft, watched, onStartJob, onJobError } = s;
  const [hookCount, setHookCount] = useState<3 | 5 | 10>(3);
  const [hookVariants, setHookVariants] = useState<HookVariantDraft[]>([]);
  const [variantJobs, setVariantJobs] = useState<VariantJobState[]>([]);
  const [variantError, setVariantError] = useState("");
  const [musicError, setMusicError] = useState("");

  async function uploadMusicFile(file: File | null): Promise<string> {
    if (!file) return "";
    if (!/\.(mp3|m4a)$/i.test(file.name)) {
      const msg = "Chỉ hỗ trợ nhạc nền định dạng MP3 hoặc M4A";
      setMusicError(msg);
      return msg;
    }
    setMusicError("");
    setBusyAction("upload-music");
    try {
      const projectId = draftRef.current.projectId;
      const up = await uploadCreateAsset(projectId, file);
      // Đổi dự án trong lúc tải: tệp nằm ở thư mục cũ, không gắn vào dự án mới.
      if (draftRef.current.projectId === projectId) patchDraft({ musicFileName: up.fileName, musicLabel: up.name || file.name });
      return "";
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Tải nhạc nền lỗi";
      setMusicError(msg);
      return msg;
    } finally {
      setBusyAction("");
    }
  }

  function clearMusicFile() {
    patchDraft({ musicFileName: "", musicLabel: "" });
    setMusicError("");
  }

  /** `edit`: cho phép xuất từ bản dựng. Biến thể hook đổi lời đọc nên luôn dùng video gốc. */
  function buildExportPayload(edit = true) {
    const draft = draftRef.current;
    const logo = draft.assets.find((a) => a.id === draft.logoAssetId);
    if (!draft.scenes.length) {
      return { ok: false, error: "Cần ít nhất 1 cảnh trong storyboard trước khi xuất." } as const;
    }
    // Sản phẩm: mỗi bảng storyboard = 1 clip do AI video tạo (không ghép ảnh tĩnh). Video dài: clip/ảnh từng scene.
    const exportSpec = productSpec(draft.productDuration);
    const sheets = draft.storyboardSheets.slice(0, exportSpec.sheets);
    if (edit && isProduct && !draft.useOriginalVideo && sheets.some((sh) => sh.editStatus === "generating")) {
      return { ok: false, error: "Antigravity đang dựng — chờ xong hoặc bật “Xuất từ video gốc”." } as const;
    }
    // Bản dựng đã có lời đọc và phụ đề: xuất chỉ ghép, thêm logo và nhạc nền.
    const edited = edit && isProduct ? editedClips(draft) : null;
    const segments = isProduct
      ? sheets.map((sh, i) => {
          const part = draft.scenes.slice(i * exportSpec.scenesPerSheet, (i + 1) * exportSpec.scenesPerSheet);
          return {
            id: `sheet-${i}`,
            duration: part.reduce((sum, s) => sum + (Number(s.duration) || 0), 0),
            narration: edited ? "" : part.map((s) => s.narration.trim()).filter(Boolean).join(" "),
            opening: edited ? "" : part[0]?.narration.trim() ?? "",
            mediaType: "video",
            mediaFileName: edited?.[i] ?? sh?.videoFileName ?? "",
            fitClip: true,
          };
        })
      : draft.scenes.map((s) => {
          const useVideo = isLong && s.sceneVideoFileName && !s.videoStale;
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
      return { ok: false, error: "Chưa có video AI cho đủ các bảng storyboard — chạy bước Video AI trước khi xuất." } as const;
    }
    return {
      ok: true,
      payload: {
        projectId: draft.projectId,
        createType: draft.createType,
        topic: draft.topic || (isProduct ? `Video sản phẩm ${draft.productDuration}s` : "Video dài AI"),
        format: draft.format,
        transitionStyle: draft.transitionStyle,
        language: draft.language,
        musicVolume: draft.musicVolume / 100,
        includeSubtitles: !edited && draft.includeSubtitles,
        voiceover: !edited && draft.voiceover === true,
        keepClipAudio: !!edited || draft.keepClipAudio !== false,
        logoFileName: logo?.fileName || "",
        ...(draft.musicFileName ? { musicFileName: draft.musicFileName } : {}),
        scenes: segments,
      },
    } as const;
  }

  async function startExport(): Promise<string> {
    const built = buildExportPayload();
    if (!built.ok) {
      onJobError(built.error);
      return built.error;
    }
    setBusyAction("export");
    try {
      patchDraft({ exportedFile: "" });
      const { id, jobsAhead } = await call<{ id: string; jobsAhead: number }>("create/render", built.payload);
      onStartJob(
        { id, prefixLog: [], projectId: built.payload.projectId },
        jobsAhead ? `Đã xếp hàng xuất MP4, còn ${jobsAhead} việc phía trước…` : isLong ? "Đang ghép các clip 5–10s, giọng đọc và chuyển cảnh thành video dài…" : "Đang ghép clip video AI, phụ đề và logo thành MP4…",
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

  async function generateHookVariants(count: 3 | 5 | 10 = hookCount): Promise<string> {
    const d = draftRef.current;
    const body = d.scriptBody.trim() || d.scenes.map((sc) => sc.narration.trim()).filter(Boolean).join("\n");
    setVariantError("");
    setBusyAction("hook-variants");
    try {
      const res = await call<{ hooks: HookVariantDraft[] }>("create/hook-variants", {
        topic: d.topic,
        body,
        cta: d.scriptCta,
        count,
      });
      setHookVariants(res.hooks || []);
      setVariantJobs([]);
      return "";
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Không tạo được biến thể hook";
      setVariantError(msg);
      return msg;
    } finally {
      setBusyAction("");
    }
  }

  function updateHookVariant(index: number, patch: Partial<HookVariantDraft>) {
    setHookVariants((list) => list.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  async function startExportVariants(): Promise<string> {
    const built = buildExportPayload(false);
    if (!built.ok) {
      setVariantError(built.error);
      return built.error;
    }
    const cleanHooks = hookVariants.map(h => ({ text: h.text.trim(), title: h.title.trim() }));
    const invalid = cleanHooks.findIndex(h => !h.text || !h.title || h.title.length > 40);
    if (!cleanHooks.length || invalid >= 0) {
      const msg = invalid >= 0 ? `Bản ${invalid + 1} cần lời thoại và tiêu đề tối đa 40 ký tự.` : "Chưa có bản hook để xuất.";
      setVariantError(msg);
      return msg;
    }
    setVariantError("");
    setBusyAction("render-variants");
    try {
      const { ids } = await call<{ ids: string[] }>("create/render-variants", {
        ...built.payload,
        hooks: cleanHooks,
      });
      setVariantJobs(ids.map((id, index) => ({
        id,
        index,
        title: cleanHooks[index]?.title || `hook-${index + 1}`,
        job: null,
      })));
      return "";
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Không xếp được lệnh xuất các bản hook";
      setVariantError(msg);
      return msg;
    } finally {
      setBusyAction("");
    }
  }

  function finishVariantJob(id: string, job: Job) {
    setVariantJobs((list) => list.map((item) => (item.id === id ? { ...item, job } : item)));
  }

  const stopVariants = async (ids: string[]) => {
    for (const id of ids) await call(`jobs/${id}/stop`, {}).catch(() => {});
  };

  const stopExport = async () => {
    if (watched) await call(`jobs/${watched.id}/stop`, {}).catch(() => {});
  };

  return {
    startExport,
    stopExport,
    stopVariants,
    hookCount,
    setHookCount,
    hookVariants,
    variantJobs,
    variantError,
    generateHookVariants,
    updateHookVariant,
    startExportVariants,
    finishVariantJob,
    musicFileName: s.draft.musicFileName || "",
    musicLabel: s.draft.musicLabel || "",
    musicError,
    uploadMusicFile,
    clearMusicFile,
  };
}
