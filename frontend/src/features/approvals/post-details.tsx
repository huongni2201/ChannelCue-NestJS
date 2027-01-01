import { useState, type ReactNode } from "react";
import { api, apiUpload } from "@/dashboard/api";
import { useFields } from "@/dashboard/field-context";
import { AiImages } from "@/features/planner/ai-images";
import { ConfirmButton } from "@/shared/ui/action-button";
import { Alert } from "@/shared/ui/alert";
import { Button, buttonVariants } from "@/shared/ui/button";
import { Icon } from "@/shared/ui/icons";
import { toast } from "@/shared/ui/toast";
import { ChannelRow } from "./channel-row";
import { FacebookRow, type FacebookState } from "./facebook-row";
import { PhoneLink } from "./phone-link";
import { CONTENT_TYPES, postFormat, type ContentType, type ManualPost } from "@shared/post-content";
import { DEFAULT_FIELD_ID } from "@shared/fields";
import { shortDateTime } from "@/shared/lib/time";

interface PostFile { name: string; type: string; url: string }
export interface PostItem {
  id: string; approvable?: boolean; editable?: boolean; contentType?: ContentType; manual?: ManualPost[]; facebook?: FacebookState; targetNames?: string[];
  media?: PostFile[]; mediaProblem?: string; makingImages?: boolean; canAddImages?: boolean;
}

/** Phần riêng của bài viết trên thẻ duyệt: tệp bên trái, nội dung (`children`) và từng kênh bên phải. */
export function PostDetails({ item, fieldId, text, onReload, skip, children }: { item: PostItem; fieldId?: string; text: string; onReload: () => Promise<void>; skip?: ReactNode; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const url = `/api/posts/${encodeURIComponent(item.id.slice(3))}`;
  const media = item.media ?? [], manual = item.manual ?? [];
  const spec = item.contentType && CONTENT_TYPES[item.contentType];
  // Đăng tay TikTok: nói rõ đăng bằng tài khoản nào của lĩnh vực.
  const { fields } = useFields();
  const handle = fields.length > 1 ? fields.find((f) => f.id === (fieldId ?? DEFAULT_FIELD_ID))?.tiktok.replace(/^@+/, "") : "";
  const account = (channel: string) => (channel === "tiktok" && handle ? `· @${handle}` : undefined);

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

  const blocked = busy || !!item.mediaProblem || item.makingImages;
  // Một nút bỏ qua cho mọi kênh còn chờ, nên chỉ đặt ở dòng chờ cuối.
  const lastWaiting = manual.filter((m) => !m.doneAt).at(-1);
  const canAttach = spec && item.editable && !item.makingImages && (spec.max === 1 || media.length < spec.max);
  const single = media.length === 1;

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
      {(!!media.length || canAttach) && (
        <div className={`grid flex-none content-start justify-items-start gap-2 ${single || !media.length ? "sm:w-44" : "sm:w-60"}`}>
          {!!media.length && (
            <div className={single ? "w-44 max-w-full" : "grid w-full grid-cols-2 gap-2"}>
              {media.map((file, i) => (
                <div key={file.url} className="grid gap-1">
                  {file.type.startsWith("video/")
                    ? (
                      <div className="relative">
                        <video src={file.url} controls preload="metadata" playsInline aria-label={`Video của bài: ${file.name}`} className="block max-h-80 w-full rounded-lg border bg-foreground" />
                        {/* Bình thường chỉ có icon (bóng đổ để đọc được trên nền sáng), hover mới hiện nền mờ. */}
                        {!!manual.length && <a className="absolute right-1.5 top-1.5 grid size-9 place-items-center rounded-lg text-white/80 transition-colors duration-150 hover:bg-black/45 hover:text-white focus-visible:bg-black/45 focus-visible:text-white focus-visible:outline-2 focus-visible:outline-white [&_svg]:drop-shadow-[0_0_2px_rgb(0_0_0/0.9)]" href={file.url} download={file.name} aria-label={`Tải về ${file.name}`} title="Tải về"><Icon name="download" size={16} /></a>}
                      </div>
                    )
                    : <a href={file.url} target="_blank" rel="noreferrer"><img src={file.url} alt={`Ảnh ${i + 1} của bài, bấm để xem lớn`} className="aspect-square w-full rounded-lg border object-cover" /></a>}
                  <div className="flex flex-wrap gap-1">
                    {!!manual.length && !file.type.startsWith("video/") && <a className={buttonVariants({ size: "sm", variant: "ghost" })} href={file.url} download={file.name} aria-label={`Tải về ${file.name}`}><Icon name="download" size={15} />Tải về</a>}
                    {spec && item.editable && !item.makingImages && <Button size="sm" variant="ghost" disabled={busy} aria-label={`Gỡ ${file.name}`} onClick={() => change(() => saveMedia(media.filter((f) => f !== file)))}>Gỡ</Button>}
                  </div>
                </div>
              ))}
            </div>
          )}
          {canAttach && (
            <label className={`${buttonVariants({ size: "sm" })} cursor-pointer focus-within:ring-2 focus-within:ring-primary`}>
              {busy ? "Đang gửi tệp…" : spec.media === "image" ? "Thêm ảnh" : media.length ? "Đổi video" : "Gắn video"}
              <input type="file" className="sr-only" disabled={busy} multiple={spec.max > 1} accept={spec.media === "video" ? "video/mp4,video/quicktime,video/webm" : "image/png,image/jpeg,image/webp"}
                onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (files.length) void attach(files); }} />
            </label>
          )}
        </div>
      )}
      <div className="grid min-w-0 flex-1 grid-cols-1 gap-3">
        <div className="grid grid-cols-1 gap-1.5">
          {children}
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
            {spec && <span>{spec.label}</span>}
            <Button size="sm" variant="ghost" onClick={copy}>Chép nội dung</Button>
          </div>
        </div>
        {item.mediaProblem && !item.makingImages && <Alert className="my-0">{item.mediaProblem}. Gắn đủ rồi mới duyệt hoặc đánh dấu đã đăng được.</Alert>}
        {(item.makingImages || item.canAddImages) && <AiImages postId={item.id.slice(3)} content={text} making={item.makingImages} counts={item.contentType === "album" ? [4] : [1, 4]} onStarted={() => void onReload()} />}
        {(item.facebook || !!manual.length) && (
          <div className="divide-y divide-border rounded-lg border border-border">
            {item.facebook && <FacebookRow key={`${item.facebook.status}:${item.facebook.scheduledAt}`} fb={item.facebook} postUrl={url} names={item.targetNames ?? []} text={text} disabled={blocked} onReload={onReload} />}
            {manual.map((m) => m.doneAt
              ? <ChannelRow key={m.channel} channel={m.channel} name={account(m.channel)} variant="ok" status={`Đã đăng ${shortDateTime(m.doneAt)}`} />
              : (
                <ChannelRow key={m.channel} channel={m.channel} name={account(m.channel)} variant="warn" status="Chờ bạn đăng tay" note="App chưa tự đăng kênh này. Mở bài trên điện thoại hoặc tải tệp về để đăng, xong thì đánh dấu.">
                  <PhoneLink getPostId={async () => item.id.slice(3)} text={text} disabled={blocked} onReload={onReload} />
                  <ConfirmButton size="sm" disabled={blocked} label="Đã đăng" armedLabel="Bấm lần nữa: đã đăng"
                    onConfirm={() => change(() => api("POST", `${url}/posted`, { channel: m.channel, content: text }))} />
                  {m === lastWaiting && skip}
                </ChannelRow>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}
