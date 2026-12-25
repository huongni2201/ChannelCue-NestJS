// Bài đang soạn dở: rời trang hay tải lại vẫn còn. Tệp mới chọn (dataUrl) chỉ giữ trong bộ nhớ vì quá lớn để lưu.
import type { Media, PostFormat, Target } from "@/features/planner/post-model";

export interface ComposerDraft {
  content: string; link: string; postUrl: string; at: string; firstCommentText: string;
  format: PostFormat; scope: string; accountId: string; media: Media[]; picked: [string, Target][];
}

const memory = new Map<string, ComposerDraft>();
const storageKey = (id: string) => `composer-draft:${id}`;

export function readDraft(id: string): ComposerDraft | undefined {
  const held = memory.get(id);
  if (held) return held;
  try {
    const saved = sessionStorage.getItem(storageKey(id));
    return saved ? (JSON.parse(saved) as ComposerDraft) : undefined;
  } catch { return undefined; }
}

export function writeDraft(id: string, draft: ComposerDraft) {
  memory.set(id, draft);
  try { sessionStorage.setItem(storageKey(id), JSON.stringify({ ...draft, media: draft.media.filter((m) => "url" in m && m.url) })); }
  catch { /* đầy hoặc bị chặn: vẫn còn trong bộ nhớ */ }
}

export function clearDraft(id: string) {
  memory.delete(id);
  try { sessionStorage.removeItem(storageKey(id)); } catch { /* không có gì để xoá */ }
}
