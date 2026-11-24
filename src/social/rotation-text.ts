export const MAX_BACKGROUND_CHARS = 130;

export interface Rewrite {
  text: string;
  provider: string;
  at: string;
  status: "ok" | "failed";
  error?: string;
}

/** Nhóm cần viết: "missing" = chưa có bản nào (kể cả bản lỗi); "failed" = chỉ các bản lỗi. */
export function groupsToRewrite(groups: { id: string }[], rewrites: Record<string, Rewrite> | undefined, mode: "missing" | "failed"): string[] {
  return groups.map((g) => g.id).filter((id) => (mode === "missing" ? !rewrites?.[id] : rewrites?.[id]?.status === "failed"));
}

/** Văn bản sẽ đăng cho một nhóm: bản viết lại nếu có và dùng được, không thì bản gốc đã spin. */
export function postText(rewrite: Rewrite | undefined, spun: string, format: string): string {
  if (rewrite?.status !== "ok" || !rewrite.text) return spun;
  if (format === "background" && rewrite.text.length > MAX_BACKGROUND_CHARS) return spun;
  return rewrite.text;
}
