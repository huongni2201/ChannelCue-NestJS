import { useState } from "react";
import { api, apiBlob, apiUpload, get } from "@/dashboard/api";
import { navigateTo } from "@/dashboard/navigation";
import { PhoneLink } from "@/features/approvals/phone-link";
import { ActionButton } from "@/shared/ui/action-button";
import { Checkbox, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { CHANNEL_LABELS, type Channel } from "@shared/post-content";
import { rel } from "../api";
import { SectionHeader } from "../components/ui";
import { DEFAULT_FINAL_POST, ensureFinalPost, writeCaption, type FinalPostDeps } from "./final-post";
import type { CreateController } from "./use-create-video";

const CHANNELS: Channel[] = ["tiktok", "facebook"];

/** Caption, mã QR và nút đưa video vừa dựng vào Chờ duyệt. */
export function FinalPostBox({ c }: { c: CreateController }) {
  const { draft, draftRef, patchDraft } = c;
  const [busy, setBusy] = useState(false);
  const post = draft.finalPost ?? DEFAULT_FINAL_POST;
  const made = !!post.postId && post.fileName === draft.finalEdit?.fileName;
  const tiktok = post.channels.includes("tiktok");
  const patch = (next: Partial<typeof post>) => patchDraft({ finalPost: { ...post, ...next } });
  const deps: FinalPostDeps = {
    latest: () => draftRef.current,
    patchDraft,
    write: (body) => api("POST", "/api/write", body),
    readPost: (id) => get<{ status?: string; rejected?: boolean }>(`/api/posts/${encodeURIComponent(id)}`)
      .catch((e: { status?: number }) => { if (e.status === 404) return null; throw e; }),
    uploadVideo: async (fileName) => {
      const blob = await apiBlob(rel(`create/assets/${draftRef.current.projectId}/${fileName}`));
      return apiUpload("/api/media/file", new File([blob], fileName, { type: "video/mp4" }));
    },
    createPost: (body) => api("POST", "/api/posts/content", body),
    updateCaption: (id, content) => api("PATCH", `/api/posts/${encodeURIComponent(id)}`, { content }),
  };
  const run = async <T,>(action: () => Promise<T>) => {
    setBusy(true);
    try { return await action(); } finally { setBusy(false); }
  };

  return (
    <section className="grid gap-3" aria-label="Nội dung đăng">
      <SectionHeader as="h3" title="Nội dung đăng" description="Facebook: duyệt xong app đăng theo lịch. TikTok: quét mã QR để lấy video và caption trên điện thoại rồi đăng." />
      <div role="group" aria-label="Kênh đăng" className="flex flex-wrap items-center gap-3">
        {CHANNELS.map((channel) => {
          const on = post.channels.includes(channel);
          return (
            <Checkbox key={channel} checked={on} disabled={busy || (on && post.channels.length === 1)}
              onChange={() => patch({ postId: undefined, channels: CHANNELS.filter((k) => (k === channel ? !on : post.channels.includes(k))) })}>
              {CHANNEL_LABELS[channel]}
            </Checkbox>
          );
        })}
      </div>
      <Textarea aria-label="Caption" rows={6} disabled={busy} value={post.caption} onChange={(e) => patch({ caption: e.target.value })} placeholder="Tự viết, hoặc bấm Viết bằng AI" />
      <div className="aiJobActions">
        <ActionButton size="sm" disabled={busy} onAction={() => run(() => writeCaption(deps))}>{post.caption.trim() ? "Viết lại bằng AI" : "Viết bằng AI"}</ActionButton>
        <ActionButton size="sm" disabled={busy || !post.caption.trim()} onAction={async () => { await navigator.clipboard.writeText(post.caption); toast("Đã chép"); }}>Chép</ActionButton>
        <PhoneLink label="Lấy trên điện thoại (QR)" disabled={busy || !tiktok} getPostId={() => run(() => ensureFinalPost(deps))} />
        <ActionButton size="sm" variant="default" disabled={busy || !post.caption.trim()} onAction={async () => { await run(() => ensureFinalPost(deps)); navigateTo("approvals"); }}>
          {made ? "Mở Chờ duyệt" : "Đưa vào Chờ duyệt"}
        </ActionButton>
      </div>
      <small className="ccMuted">
        {!tiktok ? "Mã QR cần chọn kênh TikTok." : made ? "Bài đã nằm trong Chờ duyệt. Đổi kênh thì app tạo bài mới, nhớ bỏ qua bài cũ ở đó." : "Lấy mã QR cũng tạo bài trong Chờ duyệt. Chưa có caption thì bài tạm dùng chủ đề video."}
      </small>
    </section>
  );
}
