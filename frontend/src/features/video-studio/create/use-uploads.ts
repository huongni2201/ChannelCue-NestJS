import { type ChangeEvent } from "react";
import { call, randomHex, uploadCreateAsset, type CreateAsset } from "../api";
import { NO_EDIT, productSpec } from "../storyboard";
import { STALE_PROJECT } from "./once";
import type { useCreateState } from "./use-create-state";

// Uploading product images and storyboard sheets.
export function useUploads(s: ReturnType<typeof useCreateState>) {
  const { draftRef, setDraft, setBusyAction, setNotice, uploadSheetTargetRef, updateSheet } = s;

  async function handleUploadFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length) return;
    const projectId = draftRef.current.projectId;
    setBusyAction("upload");
    setNotice({ text: `Đang tải ${files.length} tệp tư liệu…` });
    const uploaded: CreateAsset[] = [];
    const errors: string[] = [];
    for (const file of files) {
      try {
        const res = await uploadCreateAsset(projectId, file);
        uploaded.push({
          id: randomHex(6),
          name: res.name,
          fileName: res.fileName,
          kind: res.kind,
          url: res.url,
        });
      } catch (e) {
        errors.push(`${file.name}: ${(e as Error).message}`);
      }
    }
    if (draftRef.current.projectId !== projectId) {
      setNotice({ text: STALE_PROJECT, error: true });
      return setBusyAction("");
    }
    if (uploaded.length) {
      const newImageIds = uploaded.filter((a) => a.kind === "image").map((a) => a.id);
      setDraft((d) => ({
        ...d,
        assets: [...d.assets, ...uploaded],
        scenes: newImageIds.length && d.createType === "long"
          ? d.scenes.map((s) => ({ ...s, refAssetIds: s.refAssetIds?.length ? s.refAssetIds : [...newImageIds] }))
          : d.scenes,
      }));
    }
    setNotice(errors.length
      ? { text: `Tải xong ${uploaded.length} tệp. Lỗi: ${errors.join("; ")}`, error: true }
      : { text: `Đã thêm ${uploaded.length} tệp vào bản nháp.` });
    setBusyAction("");
  }
  async function handleUploadSheet(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const sheetIndex = uploadSheetTargetRef.current;
    const spec = productSpec(draftRef.current.productDuration);
    const projectId = draftRef.current.projectId;
    const moved = () => draftRef.current.projectId !== projectId;
    setBusyAction(`sheet-${sheetIndex}`);
    updateSheet(sheetIndex, { status: "generating", error: undefined });
    setNotice({ text: `Đang tải ảnh Storyboard ${spec.gridLabel} (Bảng ${sheetIndex + 1}) và tự động cắt thành ${spec.scenesPerSheet} cảnh…` });
    try {
      const uploaded = await uploadCreateAsset(projectId, file);
      const sliced = await call<{
        sheetIndex: number;
        sheetFileName: string;
        sheetUrl: string;
        tiles: { index: number; row: number; col: number; fileName: string; url: string }[];
      }>("create/storyboard-slice", {
        projectId,
        sheetIndex,
        gridSize: spec.grid,
        targetDuration: draftRef.current.productDuration,
        fileName: uploaded.fileName,
      });
      if (moved()) {
        setNotice({ text: STALE_PROJECT, error: true });
        return setBusyAction("");
      }
      applySheetResult(sheetIndex, sliced);
      setNotice({ text: `Đã cắt Storyboard ${sheetIndex + 1} thành ${spec.scenesPerSheet} cảnh riêng biệt.` });
    } catch (e) {
      const msg = (e as Error).message;
      if (!moved()) updateSheet(sheetIndex, { status: "error", error: msg });
      setNotice({ text: moved() ? STALE_PROJECT : msg, error: true });
    }
    setBusyAction("");
  }
  /** Video AI đã có sẵn (ví dụ tải tay từ Muse) thay cho video của bảng. */
  async function handleUploadSheetVideo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const sheetIndex = uploadSheetTargetRef.current;
    const projectId = draftRef.current.projectId;
    setBusyAction(`video-${sheetIndex}`);
    setNotice({ text: `Đang tải video lên Bảng ${sheetIndex + 1}…` });
    try {
      const up = await uploadCreateAsset(projectId, file);
      if (draftRef.current.projectId !== projectId) throw new Error(STALE_PROJECT);
      if (up.kind !== "video") throw new Error("Chỉ nhận video MP4, MOV hoặc WEBM.");
      const before = draftRef.current.storyboardSheets[sheetIndex];
      if (before?.editStatus === "generating") void call(`jobs/${before.editJobId}/stop`, {}).catch(() => {});
      updateSheet(sheetIndex, { videoFileName: up.fileName, videoUrl: up.url, videoStatus: "ready", videoError: undefined, ...NO_EDIT });
      setNotice({ text: `Đã thêm video vào Bảng ${sheetIndex + 1}.` });
    } catch (e) {
      setNotice({ text: (e as Error).message, error: true });
    }
    setBusyAction("");
  }
  function applySheetResult(
    sheetIndex: number,
    res: { sheetFileName: string; sheetUrl: string; tiles: { index: number; fileName: string; url: string }[] },
  ) {
    // Ảnh storyboard mới → video cũ không còn khớp.
    updateSheet(sheetIndex, {
      fileName: res.sheetFileName, url: res.sheetUrl, status: "ready", error: undefined,
      videoFileName: undefined, videoUrl: undefined, videoStatus: "idle", videoError: undefined, ...NO_EDIT,
    });
    const perSheet = productSpec(draftRef.current.productDuration).scenesPerSheet;
    const startIdx = sheetIndex * perSheet;
    setDraft((d) => ({
      ...d,
      scenes: d.scenes.map((sc, idx) => {
        if (idx < startIdx || idx >= startIdx + perSheet) return sc;
        const tile = res.tiles[idx - startIdx];
        if (!tile) return sc;
        return {
          ...sc,
          sheetIndex,
          tileIndex: idx - startIdx,
          mediaSource: "storyboard-tile",
          assetId: undefined,
          mediaFileName: tile.fileName,
          mediaUrl: tile.url,
          mediaKind: "image",
          status: "ready",
          error: undefined,
        };
      }),
    }));
  }

  return { handleUploadFiles, handleUploadSheet, handleUploadSheetVideo, applySheetResult };
}
