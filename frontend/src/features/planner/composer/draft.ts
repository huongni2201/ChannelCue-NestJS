// Bài đang soạn dở: rời trang hay tải lại vẫn còn. Tệp mới chọn (dataUrl) chỉ giữ trong bộ nhớ vì quá lớn để lưu.
import type { Media, PostFormat, Target } from "@/features/planner/post-model";
import { fieldKey } from "../../../shared/lib/field.ts";

interface ComposerDraft {
  content: string; link: string; postUrl: string; at: string; firstCommentText: string;
  format?: PostFormat; scope: string; accountId: string; media?: Media[]; picked: [string, Target][];
  base?: string;
  background?: number; category?: string; evergreen?: boolean; aiRewrite?: boolean; firstCommentDelay?: string;
}

export const mediaKey = (media: Media[]) => media.map((m) => m.url || m.dataUrl).join("\n");

/** Máy chủ đổi tệp sau khi ghi nháp (ảnh AI xong): giữ chữ, còn tệp và loại bài theo máy chủ, nếu không lần lưu sau sẽ xoá ảnh. */
export function freshDraft(draft: ComposerDraft | undefined, server: Media[] | undefined): ComposerDraft | undefined {
  if (!draft || !server || draft.base === undefined || draft.base === mediaKey(server)) return draft;
  return { ...draft, media: undefined, format: undefined };
}

const memory = new Map<string, ComposerDraft>();
/** Bài mới giữ nháp riêng từng lĩnh vực; bài đã lưu thuộc một lĩnh vực cố định nên chỉ có một nháp.
 *  Form giữ khoá lấy lúc mở, để việc chạy xong muộn không đụng nháp lĩnh vực khác. */
export const draftKey = (id: string) => (id === "new" ? fieldKey(`composer-draft:${id}`) : `composer-draft:${id}`);

export function readDraft(key: string): ComposerDraft | undefined {
  const held = memory.get(key);
  if (held) return held;
  try {
    const saved = sessionStorage.getItem(key);
    return saved ? (JSON.parse(saved) as ComposerDraft) : undefined;
  } catch { return undefined; }
}

export function writeDraft(key: string, draft: ComposerDraft) {
  memory.set(key, draft);
  try { sessionStorage.setItem(key, JSON.stringify({ ...draft, media: draft.media?.filter((m) => m.url) })); }
  catch { /* đầy hoặc bị chặn: vẫn còn trong bộ nhớ */ }
}

export function clearDraft(key: string) {
  memory.delete(key);
  try { sessionStorage.removeItem(key); } catch { /* không có gì để xoá */ }
}
