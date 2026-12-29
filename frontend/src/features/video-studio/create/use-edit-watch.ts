import { useEffect } from "react";
import { call, read, rel, type Job } from "../api";
import type { useCreateState } from "./use-create-state";

const POLL_MS = 5000;

// Theo dõi lượt Antigravity dựng video của bản nháp, kể cả sau khi tải lại trang.
export function useEditWatch(s: ReturnType<typeof useCreateState>) {
  const { draft, draftRef, patchDraft } = s;
  const jobId = draft.finalEdit?.status === "generating" ? draft.finalEdit.jobId : "";

  useEffect(() => {
    if (!jobId) return;
    const { projectId, finalEdit } = draftRef.current;
    async function check() {
      let job: Pick<Job, "status" | "error">;
      try {
        job = await read<Job>(`jobs/${jobId}`);
      } catch (e) {
        if ((e as { status?: number }).status !== 404) return; // lỗi mạng: lượt sau hỏi lại
        // Máy chủ đã khởi động lại: bản dựng xong thì tệp vẫn nằm trong dự án.
        const made = await fetch(rel(`create/assets/${projectId}/${finalEdit?.fileName}`), { method: "HEAD" }).then((r) => r.ok, () => null);
        if (made === null) return;
        job = made ? { status: "completed" } : { status: "error", error: "Mất theo dõi lượt dựng do ứng dụng khởi động lại." };
      }
      if (job.status === "pending" || job.status === "running") return;
      // Đã đổi dự án hoặc có lượt dựng mới hơn: bỏ kết quả này.
      const now = draftRef.current.finalEdit;
      if (now?.jobId !== jobId) return;
      patchDraft({ finalEdit: job.status === "completed" ? { ...now, status: "ready", error: undefined } : { ...now, status: "error", error: job.error || "Đã dừng" } });
    }
    const timer = setInterval(() => void check(), POLL_MS);
    return () => clearInterval(timer);
  }, [jobId]);

  const stopEdit = () => void call(`jobs/${jobId}/stop`, {}).catch(() => {});
  return { stopEdit };
}
