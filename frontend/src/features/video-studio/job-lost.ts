import type { Job } from "./api";

/** Hàng đợi chỉ nằm trong bộ nhớ backend: 404 nghĩa là việc đã mất hẳn. Lỗi khác giữ nguyên để hỏi lại. */
export function readRenderJob(request: Promise<Job>): Promise<Job> {
  return request.catch((error: { status?: number }) => {
    if (error.status !== 404) throw error;
    return { trangThai: "loi", nhatKy: [], loi: "Máy chủ đã khởi động lại nên không còn việc này. Hãy xuất lại." };
  });
}
