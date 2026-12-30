import { useState } from "react";
import { api, apiUpload } from "@/dashboard/api";
import { AiImages } from "@/features/planner/ai-images";
import { ConfirmButton } from "@/shared/ui/action-button";
import { Alert } from "@/shared/ui/alert";
import { Button, buttonVariants } from "@/shared/ui/button";
import { toast } from "@/shared/ui/toast";
import { PhoneLink } from "./phone-link";
import { CHANNEL_LABELS, CONTENT_TYPES, postFormat, type ContentType, type ManualPost } from "@shared/post-content";
import { dateTime } from "@/shared/lib/time";

interface PostFile { name: string; type: string; url: string }
export interface PostItem {
  id: string; approvable?: boolean; editable?: boolean; contentType?: ContentType; manual?: ManualPost[]; targetNames?: string[];
  media?: PostFile[]; mediaProblem?: string; makingImages?: boolean; canAddImages?: boolean;
}

/** Phần riêng của bài viết trên thẻ duyệt: kênh, ảnh hoặc video, gắn tệp, đăng tay. */
export function PostDetails({ item, text, onReload }: { item: PostItem; text: string; onReload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const url = `/api/posts/${encodeURIComponent(item.id.slice(3))}`;
  const media = item.media ?? [], manual = item.manual ?? [];
  const spec = item.contentType && CONTENT_TYPES[item.contentType];

  const saveMedia = (next: PostFile[]) => api("PATCH", url, { media: next, format: postFormat(item.contentType!, next) });
  const change = async (run: () => Promise<unknown>) => {
    setBusy(true);
    try { await run(); } catch (e) { toast((e as Error).message); }
    await onReload();
    setBusy(false);
  };
  const attach = (files: File[]) => change(async () => {
    const added: PostFile[] = [];
    for (const file of files) added.push({ name: file.name, ...await apiUpload<{ url: string; type: string }>("/api/media/file", file) });
    // Loại một video thì tệp mới thay tệp cũ; loại ảnh thì thêm vào.
    await saveMedia(spec!.max === 1 ? added.slice(-1) : [...media, ...added]);
  });
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); toast("Đã chép"); } catch { toast("Không chép được, hãy bôi đen rồi chép tay"); }
  };

  return (
    <>
      {spec && <div className="text-[13px] text-muted-foreground">{spec.label} · {[...(item.targetNames ?? []).map((name) => `Facebook: ${name}`), ...manual.map((m) => CHANNEL_LABELS[m.channel])].join(", ")}</div>}
      {!!media.length && (
        <div className="flex flex-wrap gap-2">
          {media.map((file, i) => (
            <div key={file.url} className="grid justify-items-start gap-1">
              {file.type.startsWith("video/")
                ? <video src={file.url} controls preload="metadata" playsInline aria-label={`Video của bài: ${file.name}`} className="max-h-72 max-w-full rounded-lg border" />
                : <a href={file.url} target="_blank" rel="noreferrer"><img src={file.url} alt={`Ảnh ${i + 1} của bài, bấm để xem lớn`} className="size-32 rounded-lg border object-cover" /></a>}
              <div className="flex gap-1">
                {!!manual.length && <a className={buttonVariants({ size: "sm" })} href={file.url} download={file.name} aria-label={`Tải về ${file.name}`}>Tải về</a>}
                {spec && item.editable && !item.makingImages && <Button size="sm" variant="ghost" disabled={busy} aria-label={`Gỡ ${file.name}`} onClick={() => change(() => saveMedia(media.filter((f) => f !== file)))}>Gỡ</Button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {item.mediaProblem && !item.makingImages && <Alert>{item.mediaProblem}. Gắn đủ rồi mới duyệt hoặc đánh dấu đã đăng được.</Alert>}
      {spec && item.editable && !item.makingImages && (spec.max === 1 || media.length < spec.max) && (
        <label className={`${buttonVariants({ size: "sm" })} cursor-pointer justify-self-start focus-within:ring-2 focus-within:ring-primary`}>
          {busy ? "Đang gửi tệp…" : spec.media === "image" ? "Thêm ảnh" : media.length ? "Đổi video" : "Gắn video"}
          <input type="file" className="sr-only" disabled={busy} multiple={spec.max > 1} accept={spec.media === "video" ? "video/mp4,video/quicktime,video/webm" : "image/png,image/jpeg,image/webp"}
            onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (files.length) void attach(files); }} />
        </label>
      )}
      {(item.makingImages || item.canAddImages) && <AiImages postId={item.id.slice(3)} content={text} making={item.makingImages} counts={item.contentType === "album" ? [4] : [1, 4]} onStarted={() => void onReload()} />}
      {!!manual.length && (
        <div className="flex flex-wrap items-center gap-1.5">
          {manual.some((m) => !m.doneAt) && <PhoneLink getPostId={async () => item.id.slice(3)} text={text} disabled={busy || !!item.mediaProblem || item.makingImages} onReload={onReload} />}
          <Button size="sm" onClick={copy}>Chép nội dung</Button>
          {manual.map((m) => m.doneAt
            ? <span key={m.channel} className="text-[13px] text-muted-foreground">Đã đăng {CHANNEL_LABELS[m.channel]} lúc {dateTime(m.doneAt)}</span>
            : <ConfirmButton key={m.channel} size="sm" disabled={busy || !!item.mediaProblem || item.makingImages} label={`Đã đăng ${CHANNEL_LABELS[m.channel]}`} armedLabel={`Bấm lần nữa: đã đăng ${CHANNEL_LABELS[m.channel]}`}
                onConfirm={() => change(() => api("POST", `${url}/posted`, { channel: m.channel, content: text }))} />)}
        </div>
      )}
    </>
  );
}
