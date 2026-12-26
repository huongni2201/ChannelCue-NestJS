import { useApp } from "@/dashboard/app-context";
import { Picture } from "../picture";
import { useDestinations } from "./use-destinations";
import { BACKGROUNDS, mediaSrc, type Media, type PostFormat, type PostKind, type Target } from "../post-model";

interface Props { kind: PostKind; format: PostFormat; background: number; content: string; link: string; postUrl: string; media: Media[]; picked: Target[]; index: number; scheduled: boolean }

const MediaEl = ({ m }: { m: Media }) => (m.type.startsWith("video") ? <video src={mediaSrc(m)} muted className="size-full object-cover" /> : <img src={mediaSrc(m)} alt="" className="size-full object-cover" />);

/** Facebook-style preview of the post as it would appear on the chosen destination. */
export function Preview({ kind, format, background, content, link, postUrl, media, picked, index, scheduled }: Props) {
  const { state } = useApp();
  const t = picked[index];
  const acc = state?.accounts.find((a) => a.id === t?.accountId) ?? state?.accounts[0];
  const me = acc ? acc.profileName || acc.label : "Bạn";
  // A Page posts as itself; profile and groups post as you, unless a group post is made as a Page.
  const pageId = t?.actAs;
  const asPage = useDestinations(pageId ? t.accountId : "").data?.pages.find((p) => p.id === pageId);
  const author = t?.type === "page" || t?.type === "instagram" ? { name: t.targetName, picture: t.picture }
    : pageId ? { name: asPage?.name ?? "Page", picture: asPage?.picture }
    : { name: me, picture: acc?.picture };
  const text = content || <span className="text-muted-foreground">{kind === "comment" ? "Bình luận của bạn…" : "Nội dung bài viết…"}</span>;
  const footer = <div className="flex justify-around border-t pt-1.5 text-xs text-muted-foreground"><span>Thích</span><span>Bình luận</span><span>Chia sẻ</span></div>;
  const many = picked.length > 1 && <div className="mt-2 text-center text-xs text-muted-foreground">Bài sẽ đăng lên {picked.length} nơi</div>;

  if (kind === "comment") {
    return (
      <div className="rounded-xl border bg-card p-3">
        <div className="mb-2 truncate text-xs text-muted-foreground">{postUrl || "Bài viết gốc"}</div>
        <div className="flex gap-2"><Picture src={acc?.picture} name={me} round /><div className="rounded-2xl bg-muted px-3 py-1.5"><b className="block text-[13px]">{me}</b><span className="whitespace-pre-wrap break-words">{text}</span></div></div>
      </div>
    );
  }
  if (format === "reel" || format === "story") {
    return (
      <>
        <div className="relative mx-auto aspect-[9/16] max-h-[420px] overflow-hidden rounded-xl bg-foreground text-background">
          {media[0] && <MediaEl m={media[0]} />}
          <div className="absolute inset-x-0 top-0 flex items-center gap-2 bg-gradient-to-b from-black/60 p-2 text-white"><Picture src={author.picture} name={author.name} round className="size-6" />{author.name}</div>
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 p-2 text-white">{content.slice(0, 140)}</div>
        </div>
        <div className="mt-2 text-center text-xs text-muted-foreground">{format === "reel" ? "Reel" : "Story, tự ẩn sau 24 giờ"}</div>
      </>
    );
  }
  const where = t?.type === "group" && <span className="block text-xs text-muted-foreground">▸ {t.targetName}</span>;
  const head = (
    <div className="mb-2 flex items-center gap-2"><Picture src={author.picture} name={author.name} round />
      <div><b className="block text-[13px]">{author.name}</b><small className="text-muted-foreground">{where}{scheduled ? "Đã lên lịch" : "Vừa xong"} · Công khai</small></div></div>
  );
  if (format === "background") {
    return (
      <>
        <div className="rounded-xl border bg-card p-3">{head}
          <div className="grid min-h-[180px] place-items-center whitespace-pre-wrap break-words rounded-lg p-4 text-center text-xl font-bold text-white" style={{ background: BACKGROUNDS[(background || 1) - 1][1] }}>{text}</div>
          <div className="mt-2">{footer}</div></div>
        {many}
      </>
    );
  }
  const showMedia = media.length > 0 && format !== "status" && format !== "link";
  let host = "";
  try { host = new URL(link).host; } catch { /* not a URL yet */ }
  return (
    <>
      <div className="rounded-xl border bg-card p-3">{head}
        <div className="mb-2 whitespace-pre-wrap break-words">{text}</div>
        {showMedia && <div className="mb-2 grid max-h-72 grid-cols-2 gap-0.5 overflow-hidden rounded-lg">{media.slice(0, 4).map((m, i) => <div key={i} className="aspect-square"><MediaEl m={m} /></div>)}</div>}
        {format === "link" && <div className="mb-2 rounded-lg bg-muted p-2"><small className="block text-muted-foreground">{host || "liên kết"}</small><b className="break-all">{link || "Dán liên kết để xem thẻ"}</b></div>}
        {footer}</div>
      {many}
    </>
  );
}
