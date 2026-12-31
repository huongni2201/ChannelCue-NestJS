import type { CreateDraft, FinalPost } from "../api";
import { once, STALE_PROJECT } from "./once.ts";
import { holdField } from "../../../shared/lib/field.ts";

export const DEFAULT_FINAL_POST: FinalPost = { caption: "", channels: ["tiktok", "facebook"] };

interface SavedPost { status?: string; rejected?: boolean }
interface PostFile { url: string; type: string }

/** Các lệnh gọi máy chủ, tách ra để test bằng hàm giả. */
export interface FinalPostDeps {
  latest: () => CreateDraft;
  patchDraft: (patch: Partial<CreateDraft>) => void;
  write: (body: Record<string, unknown>) => Promise<{ text: string }>;
  /** null khi bài đã bị xoá. */
  readPost: (id: string) => Promise<SavedPost | null>;
  uploadVideo: (fileName: string) => Promise<PostFile>;
  createPost: (body: Record<string, unknown>) => Promise<{ id: string }>;
  updateCaption: (id: string, content: string) => Promise<unknown>;
}

const topicOf = (d: CreateDraft) => d.topic.trim() || d.scriptHook.trim() || "Video ngắn";

function patchPost({ latest, patchDraft }: FinalPostDeps, projectId: string, patch: Partial<FinalPost>) {
  if (latest().projectId !== projectId) throw new Error(STALE_PROJECT);
  patchDraft({ finalPost: { ...(latest().finalPost ?? DEFAULT_FINAL_POST), ...patch } });
}

export async function writeCaption(deps: FinalPostDeps): Promise<void> {
  const draft = deps.latest();
  const script = [draft.scriptHook, draft.scriptBody, draft.scriptCta].join("\n").trim() || draft.scenes.map((s) => s.narration).join("\n");
  const extra = [
    draft.targetAudience.trim() && `Khách hàng: ${draft.targetAudience.trim()}`,
    draft.contentAngle.trim() && `Góc nội dung: ${draft.contentAngle.trim()}`,
    script.trim() && `Lời trong video:\n${script.trim()}`,
  ].filter(Boolean).join("\n");
  const { text } = await deps.write({ topic: topicOf(draft), extra, contentType: "video", channels: (draft.finalPost ?? DEFAULT_FINAL_POST).channels });
  patchPost(deps, draft.projectId, { caption: text });
}

/** Bài ở Chờ duyệt ứng với video vừa dựng: chưa có thì tạo kèm video, có rồi thì dùng lại. Trả mã bài. */
export function ensureFinalPost(deps: FinalPostDeps): Promise<string> {
  return once(`${deps.latest().projectId}|final-post`, () => sendFinalPost(deps));
}

async function sendFinalPost(deps: FinalPostDeps): Promise<string> {
  const sameField = holdField();
  const draft = deps.latest();
  const fileName = draft.finalEdit?.status === "ready" ? draft.finalEdit.fileName : "";
  if (!fileName) throw new Error("Chưa có video hoàn chỉnh");
  const { caption, channels, postId, fileName: postedFile, sentCaption } = draft.finalPost ?? DEFAULT_FINAL_POST;
  if (postId && postedFile === fileName) {
    const post = await deps.readPost(postId);
    if (post && !post.rejected) {
      // Chỉ ghi khi caption ở đây vừa đổi: không đè chữ đã sửa bên Chờ duyệt.
      if (post.status === "review" && caption.trim() && caption !== sentCaption) {
        await deps.updateCaption(postId, caption);
        patchPost(deps, draft.projectId, { sentCaption: caption });
      }
      return postId;
    }
  }
  const media = [{ name: fileName, ...await deps.uploadVideo(fileName) }];
  sameField();
  const { id } = await deps.createPost({ content: caption.trim() || topicOf(draft), contentType: "video", channels, media });
  patchPost(deps, draft.projectId, { postId: id, fileName, sentCaption: caption });
  return id;
}
