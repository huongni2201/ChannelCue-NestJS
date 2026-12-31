import { useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Input, Switch } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { openAddChannel } from "@/dashboard/add-channel";
import { fieldKey } from "@/shared/lib/field";
import { cn } from "@/shared/lib/utils";
import { Picture } from "../picture";
import { mediaSrc, type Media, type Platform } from "../post-model";
import { useDestinations } from "./use-destinations";
import { Block, Body, Chips, ContentBox, MediaField } from "./fields";
import { ScheduleBar } from "./schedule-bar";

type OtherPlatform = Exclude<Platform, "facebook">;
const LABEL: Record<OtherPlatform, string> = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube" };

const TYPES: Record<OtherPlatform, readonly (readonly [string, string])[]> = {
  instagram: [["photo", "Ảnh"], ["carousel", "Nhiều ảnh"], ["reel", "Reel"], ["story", "Story"]],
  tiktok: [["video", "Video"], ["photos", "Bộ ảnh"]],
  youtube: [["video", "Video"], ["shorts", "Shorts"]],
};
const PRIVACY: Record<"tiktok" | "youtube", readonly (readonly [string, string])[]> = {
  tiktok: [["public", "Công khai"], ["friends", "Bạn bè"], ["private", "Chỉ mình tôi"]],
  youtube: [["public", "Công khai"], ["unlisted", "Không công khai"], ["private", "Riêng tư"]],
};
const MEDIA: Record<string, { accept: string; hint: string; multiple?: boolean }> = {
  "instagram:photo": { accept: "image/*", hint: "Một ảnh (bắt buộc)", multiple: false },
  "instagram:carousel": { accept: "image/*", hint: "2–10 ảnh, ảnh đầu là ảnh bìa" },
  "instagram:reel": { accept: "video/*", hint: "Video dọc 9:16 · 3–90 giây", multiple: false },
  "instagram:story": { accept: "image/*,video/*", hint: "Một ảnh hoặc video tối đa 15 giây", multiple: false },
  "tiktok:video": { accept: "video/*", hint: "Video dọc 9:16 · tối đa 10 phút", multiple: false },
  "tiktok:photos": { accept: "image/*", hint: "2–35 ảnh" },
  "youtube:video": { accept: "video/*", hint: "Tải video lên", multiple: false },
  "youtube:shorts": { accept: "video/*", hint: "Video dọc, tối đa 60 giây", multiple: false },
};

interface Who { id: string; name: string; picture?: string }

/** Compose form for Instagram, TikTok and YouTube. Only the form exists so far; publishing is Facebook-only (see src/social/publisher.ts). */
export function OtherPlatformForm({ platform }: { platform: OtherPlatform }) {
  const { state } = useApp();
  const accounts = state?.accounts ?? [];
  const fbId = accounts.find((a) => a.platform === "facebook")?.id ?? "";
  const igList = useDestinations(platform === "instagram" ? fbId : "").data?.instagram;
  const who: Who[] = platform === "instagram" ? igList ?? [] : accounts.filter((a) => a.platform === platform).map((a) => ({ id: a.id, name: a.profileName || a.label, picture: a.picture }));

  // Chưa đăng được nhưng chữ đã gõ không được mất: nháp nằm trên máy này (không gồm tệp).
  const [saved] = useState((): Partial<Record<"type" | "text" | "title" | "tags" | "place" | "privacy" | "at", string>> => {
    try { return JSON.parse(localStorage.getItem(fieldKey(`draft:${platform}`)) || "{}"); } catch { return {}; }
  });
  const [type, setType] = useState(saved.type ?? TYPES[platform][0][0]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [media, setMedia] = useState<Media[]>([]);
  const [thumb, setThumb] = useState<Media[]>([]);
  const [text, setText] = useState(saved.text ?? "");
  const [title, setTitle] = useState(saved.title ?? "");
  const [tags, setTags] = useState(saved.tags ?? "");
  const [place, setPlace] = useState(saved.place ?? "");
  const [privacy, setPrivacy] = useState(saved.privacy ?? "public");
  const [at, setAt] = useState(saved.at ?? "");
  const [comments, setComments] = useState(true), [duet, setDuet] = useState(true), [stitch, setStitch] = useState(false);

  const spec = MEDIA[`${platform}:${type}`];
  const first = who.find((w) => picked.has(w.id)) ?? who[0];
  const tall = ["reel", "story", "shorts"].includes(type) || (platform === "tiktok" && type === "video");
  const noCaption = platform === "instagram" && type === "story";

  const form = (
    <>
      <Alert>Mới có giao diện soạn bài. Đăng lên {LABEL[platform]} chưa hoạt động: nút Đăng chỉ báo chưa hỗ trợ. "Lưu nháp" giữ chữ trên máy này.</Alert>
      <Block label="Đăng lên" aside={who.length ? `${picked.size} đã chọn` : undefined}>
        {who.length ? (
          <div className="flex flex-wrap gap-1.5">
            {who.map((w) => (
              <label key={w.id} className="flex cursor-pointer items-center gap-2 rounded-xl border px-2 py-1 text-[13px] transition-colors hover:bg-muted has-[:checked]:border-primary has-[:checked]:bg-primary-soft has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary">
                <input type="checkbox" className="sr-only" checked={picked.has(w.id)} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(w.id); else n.delete(w.id); return n; })} />
                <Picture src={w.picture} name={w.name} round className="size-6 text-[10px]" /><span className="max-w-[160px] truncate">{w.name}</span>
              </label>
            ))}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed p-3 text-center text-muted-foreground">
            {platform === "instagram" ? "Chưa thấy tài khoản Instagram nào liên kết với Trang Facebook của bạn." : `Chưa có kênh ${LABEL[platform]}.`}{" "}
            {platform !== "instagram" && <Button size="sm" onClick={openAddChannel}>Thêm kênh</Button>}
          </div>
        )}
      </Block>

      <Block label="Loại bài"><Chips label="Loại bài" options={TYPES[platform]} value={type} onChange={(t) => { setType(t); setMedia([]); }} /></Block>
      <Block label="Tệp đăng"><MediaField media={media} setMedia={setMedia} {...spec} /></Block>

      {platform === "youtube" && <Block label="Tiêu đề" aside={`${title.length} / 100`}><Input aria-label="Tiêu đề" maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} /></Block>}
      {!noCaption && <Block label={platform === "youtube" ? "Mô tả" : platform === "instagram" ? "Chú thích" : "Mô tả và hashtag"}><ContentBox value={text} onChange={setText} max={platform === "youtube" ? 5000 : 2200} placeholder={platform === "instagram" ? "Viết chú thích… #hashtag" : platform === "tiktok" ? "Mô tả + #hashtag" : "Mô tả video"} /></Block>}

      {platform === "instagram" && !noCaption && <Block label="Vị trí"><Input aria-label="Vị trí" value={place} onChange={(e) => setPlace(e.target.value)} placeholder="Đà Nẵng, Việt Nam" /></Block>}
      {platform === "youtube" && (
        <>
          <Block label="Ảnh thumbnail"><MediaField media={thumb} setMedia={setThumb} accept="image/*" hint="Ảnh bìa 1280×720" multiple={false} /></Block>
          <Block label="Thẻ tag"><Input aria-label="Thẻ tag" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="review, đà nẵng" /></Block>
        </>
      )}
      {platform !== "instagram" && <Block label={platform === "tiktok" ? "Ai xem được" : "Hiển thị"}><Chips label="Quyền riêng tư" options={PRIVACY[platform]} value={privacy} onChange={setPrivacy} /></Block>}
      {platform === "tiktok" && (
        <Block label="Tương tác">
          <div className="grid gap-2 rounded-lg border p-3">
            <Switch checked={comments} onChange={setComments}>Cho phép bình luận</Switch>
            {type === "video" && <><Switch checked={duet} onChange={setDuet}>Cho phép Duet</Switch><Switch checked={stitch} onChange={setStitch}>Cho phép Stitch</Switch></>}
          </div>
        </Block>
      )}
    </>
  );

  const m = media[0];
  const preview = (
    <>
      <div className="mb-2 text-[13px] font-semibold">Xem trước</div>
      <div className="rounded-xl border bg-card p-3">
        <div className="mb-2 flex items-center gap-2"><Picture src={first?.picture} name={first?.name} round /><b className="text-[13px]">{first?.name || "Chưa chọn kênh"}</b></div>
        <div className={cn("grid place-items-center overflow-hidden rounded-lg bg-muted text-xs text-muted-foreground", tall ? "mx-auto aspect-[9/16] max-h-[360px]" : type === "photo" || type === "carousel" ? "aspect-square" : "aspect-video")}>
          {m ? (m.type.startsWith("video") ? <video src={mediaSrc(m)} muted className="size-full object-cover" /> : <img src={mediaSrc(m)} alt="" className="size-full object-cover" />) : "Chưa có tệp"}
        </div>
        {title && <b className="mt-2 block break-words">{title}</b>}
        <p className="mb-0 mt-2 whitespace-pre-wrap break-words text-[13px]">{text || <span className="text-muted-foreground">Nội dung bài viết…</span>}</p>
      </div>
    </>
  );
  const unsupported = () => toast(`Chưa hỗ trợ đăng lên ${LABEL[platform]}. Hiện mới có giao diện soạn bài.`);
  const saveDraft = () => {
    try { localStorage.setItem(fieldKey(`draft:${platform}`), JSON.stringify({ type, text, title, tags, place, privacy, at })); toast("Đã lưu nháp trên máy này (chưa gồm tệp)"); }
    catch { toast("Không lưu được nháp: bộ nhớ trình duyệt đầy hoặc bị chặn"); }
  };
  return (
    <div className="grid gap-4">
      <Body form={form} preview={preview} />
      <ScheduleBar at={at} setAt={setAt}>
        <Button size="sm" onClick={saveDraft}>Lưu nháp</Button>
        <Button size="sm" onClick={unsupported}>Đăng ngay</Button>
        <Button size="sm" variant="default" onClick={unsupported}>Hẹn giờ</Button>
      </ScheduleBar>
    </div>
  );
}
