import { useEffect } from "react";
import { call, read, rel, type Job } from "../api";
import type { useCreateState } from "./use-create-state";

const POLL_MS = 5000;

// Theo dõi các lượt Antigravity dựng lại của bản nháp, kể cả sau khi tải lại trang.
export function useEditWatch(s: ReturnType<typeof useCreateState>) {
  const { draft, draftRef, updateSheet } = s;
  const pending = draft.storyboardSheets
    .flatMap((sh) => (sh.editStatus === "generating" && sh.editJobId ? [`${sh.sheetIndex}:${sh.editJobId}:${sh.editFileName}`] : []))
    .join(",");

  useEffect(() => {
    if (!pending) return;
    const projectId = draftRef.current.projectId;
    async function check(entry: string) {
      const [index, jobId, fileName] = entry.split(":");
      const sheetIndex = Number(index) as 0 | 1;
      let job: Pick<Job, "status" | "error">;
      try {
        job = await read<Job>(`jobs/${jobId}`);
      } catch (e) {
        if ((e as { status?: number }).status !== 404) return; // lỗi mạng: lượt sau hỏi lại
        // Máy chủ đã khởi động lại: bản dựng xong thì tệp vẫn nằm trong dự án.
        const made = await fetch(rel(`create/assets/${projectId}/${fileName}`), { method: "HEAD" }).then((r) => r.ok, () => null);
        if (made === null) return;
        job = made ? { status: "completed" } : { status: "error", error: "Mất theo dõi lượt dựng do ứng dụng khởi động lại." };
      }
      if (job.status === "pending" || job.status === "running") return;
      // Đã đổi dự án hoặc tạo lại video: kết quả này không còn là của bảng đang xem.
      if (draftRef.current.projectId !== projectId || draftRef.current.storyboardSheets[sheetIndex]?.editJobId !== jobId) return;
      updateSheet(sheetIndex, job.status === "completed"
        ? { editStatus: "ready", editError: undefined }
        : { editStatus: "error", editError: job.error || "Đã dừng" });
    }
    const timer = setInterval(() => pending.split(",").forEach((entry) => void check(entry)), POLL_MS);
    return () => clearInterval(timer);
  }, [pending]);

  const stopEdit = (jobId: string) => void call(`jobs/${jobId}/stop`, {}).catch(() => {});
  return { stopEdit };
}
