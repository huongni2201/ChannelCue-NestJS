import { useMemo, useState } from "react";
import { useApp } from "@/app-context";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { composerRequest, type ComposerPreset } from "@/lib/composer";
import { cn } from "@/lib/utils";
import { Picture } from "../picture";
import {
  BACKGROUNDS, FORMATS, MAX_BACKGROUND_CHARS, RESULT_LABEL, STATUS_LABEL, TYPE_LABEL, normTarget, targetKey, targetName, toLocalInput,
  type Media, type Post, type PostFormat, type PostKind, type Target,
} from "../post-model";
import { DestinationPicker } from "./destinations";
import { Preview } from "./preview";
import { useArmed } from "@/components/action-button";

const MAX_IMAGE_MB = 4, MAX_VIDEO_MB = 30;
const readDataUrl = (f: File) => new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.readAsDataURL(f); });
const QUICK: [string, () => Date][] = [
  ["+1 giờ", () => { const d = new Date(); d.setHours(d.getHours() + 1, d.getMinutes(), 0, 0); return d; }],
  ["Tối nay 20:00", () => { const d = new Date(); d.setHours(20, 0, 0, 0); if (d < new Date()) d.setDate(d.getDate() + 1); return d; }],
  ["Sáng mai 8:00", () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0); return d; }],
];

/** Mounted once in the shell: opens whenever `composerRequest` holds a preset. */
export function ComposerHost() {
  const request = composerRequest.use();
  const { state } = useApp();
  if (!request) return null;
  const existing = request.postId ? (state?.posts as Post[] | undefined)?.find((p) => p.id === request.postId) : undefined;
  const close = () => composerRequest.set(null);
  return <Dialog open onClose={close} className="w-[min(96vw,1100px)]"><Composer request={request} existing={existing} onClose={close} /></Dialog>;
}

function Composer({ request, existing, onClose }: { request: ComposerPreset; existing?: Post; onClose: () => void }) {
  const { state, reload } = useApp();
  const accounts = state?.accounts ?? [];
  const initial = useMemo(() => {
    const targets = (existing ? existing.targets : request.targets ?? []).map(normTarget);
    return { targets, firstAccount: targets[0]?.accountId || accounts[0]?.id || "" };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [kind, setKind] = useState<PostKind>(existing?.kind || request.kind || "post");
  const [format, setFormat] = useState<PostFormat>(existing?.format || request.format || (request.media?.length ? "photo" : "status"));
  const [link, setLink] = useState(existing?.link || "");
  const [background, setBackground] = useState(existing?.background || 1);
  const [content, setContent] = useState(existing?.content || request.content || "");
  const [media, setMedia] = useState<Media[]>(existing ? [...existing.media] : [...(request.media ?? [])]);
  const [postUrl, setPostUrl] = useState(existing?.postUrl || request.postUrl || "");
  const [at, setAt] = useState(() => { const d = existing?.scheduledAt ? new Date(existing.scheduledAt) : request.scheduledAt; return d ? toLocalInput(d) : ""; });
  const [picked, setPicked] = useState(() => new Map<string, Target>(initial.targets.map((t) => [targetKey(t), t])));
  const [accountId, setAccountId] = useState(initial.firstAccount);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [armedDelete, setArmedDelete] = useArmed();
  const [busy, setBusy] = useState(false);

  const effectiveFormat: PostFormat = kind === "comment" ? "status" : format;
  const pickedList = [...picked.values()];
  const wantsVideo = effectiveFormat === "video" || effectiveFormat === "reel";
  const showFile = !["status", "link", "background"].includes(effectiveFormat);

  // Format-specific warnings (hidden for comments).
  const f = effectiveFormat;
  let note = "";
  if ((f === "reel" || f === "story") && pickedList.some((t) => t.type === "group")) note = `${f === "reel" ? "Reel" : "Story"} không đăng được vào nhóm. Bỏ chọn các nhóm hoặc đổi loại bài.`;
  else if (f === "story" && pickedList.length && pickedList.every((t) => t.type === "group")) note = "Story chỉ có trên trang cá nhân, Trang và Instagram.";
  else if (f === "reel" && !media.some((x) => String(x.type || "").startsWith("video/"))) note = "Reel cần một tệp video (dọc 9:16 là đẹp nhất).";
  else if (f === "story" && !media.length) note = "Story cần một ảnh hoặc một video.";
  else if (f === "story" && media.length > 1) note = "Story chỉ đăng tệp đầu tiên; các tệp sau bị bỏ qua.";
  else if ((f === "photo" || f === "video") && !media.length) note = "Thêm ít nhất một tệp cho loại bài này.";
  else if (f === "background" && content.length > MAX_BACKGROUND_CHARS) note = `Chữ nền màu tối đa ${MAX_BACKGROUND_CHARS} ký tự (đang ${content.length}). Dài hơn thì Facebook tự bỏ nền.`;

  const toggleTarget = (t: Target, on: boolean) => setPicked((p) => { const n = new Map(p); if (on) n.set(targetKey(t), t); else n.delete(targetKey(t)); return n; });
  const addFiles = async (files: FileList | null) => {
    const added: Media[] = [];
    for (const file of Array.from(files ?? [])) {
      const max = file.type.startsWith("video") ? MAX_VIDEO_MB : MAX_IMAGE_MB;
      if (file.size > max * 1024 * 1024) { toast(`${file.name} lớn hơn ${max}MB`); continue; }
      added.push({ name: file.name, type: file.type, dataUrl: await readDataUrl(file) });
    }
    setMedia((m) => [...m, ...added]);
  };

  const finish = async (message: string) => { toast(message); onClose(); await reload(); };
  const save = async (mode: "draft" | "now" | "sched") => {
    const body: Record<string, unknown> = {
      kind, format: effectiveFormat, link, background: format === "background" ? background : 0, content,
      media: ["status", "link", "background"].includes(format) ? [] : media, postUrl, targets: pickedList,
    };
    if (mode === "draft") Object.assign(body, { scheduledAt: at ? new Date(at).toISOString() : null, status: "draft" });
    if (mode === "now") Object.assign(body, { scheduledAt: new Date().toISOString(), status: "scheduled" });
    if (mode === "sched") {
      if (!at) return toast("Chọn thời gian đăng trước");
      if (new Date(at) < new Date()) return toast("Thời gian đăng đã qua");
      Object.assign(body, { scheduledAt: new Date(at).toISOString(), status: "scheduled" });
    }
    setBusy(true);
    try {
      if (existing) await api("PATCH", `/api/posts/${existing.id}`, body); else await api("POST", "/api/posts", body);
      await finish(mode === "draft" ? "Đã lưu nháp" : mode === "now" ? "Đã đưa vào hàng chờ đăng" : "Đã hẹn giờ");
    } catch (e) { toast((e as Error).message); setBusy(false); }
  };
  const run = async (fn: () => Promise<unknown>, message: string) => { try { await fn(); await finish(message); } catch (e) { toast((e as Error).message); } };
  const chip = "rounded-lg border bg-card px-2.5 py-1 text-[13px]";

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <div className="grid min-w-0 gap-3">
        <div className="flex items-center gap-3">
          <h2 className="m-0 text-base font-semibold">{existing ? "Sửa bài" : "Tạo bài"}</h2>
          <div className="inline-flex gap-0.5 rounded-[10px] bg-muted p-[3px]">
            {([["post", "Bài viết"], ["comment", "Bình luận"]] as const).map(([k, label]) => <button key={k} onClick={() => setKind(k)} className={cn("rounded-lg px-3 py-1 text-[13px]", k === kind && "bg-card shadow-sm")}>{label}</button>)}
          </div>
          <Button size="sm" variant="ghost" className="ml-auto" aria-label="Đóng" onClick={onClose}>✕</Button>
        </div>

        <section>
          <div className="mb-1.5 font-semibold">Đăng lên <span className="font-normal text-muted-foreground">{pickedList.length ? `${pickedList.length} nơi` : ""}</span></div>
          <DestinationPicker picked={picked} onToggle={toggleTarget} accountId={accountId} setAccountId={setAccountId} />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {pickedList.map((t) => (
              <span key={targetKey(t)} className="flex items-center gap-1.5 rounded-full border bg-card py-0.5 pl-1 pr-2 text-[13px]">
                <Picture src={t.picture || accounts.find((a) => a.id === t.accountId)?.picture} name={targetName(t, accounts)} round className="size-5 text-[10px]" />
                {targetName(t, accounts)}<span className="text-xs text-muted-foreground">{TYPE_LABEL[t.type]}</span>
                <button aria-label="Bỏ" onClick={() => toggleTarget(t, false)}>✕</button>
              </span>
            ))}
          </div>
        </section>

        {kind === "post" ? (
          <section>
            <div className="mb-1.5 font-semibold">Loại bài</div>
            <div className="flex flex-wrap gap-1.5">{FORMATS.map(([v, label]) => <button key={v} onClick={() => setFormat(v)} className={cn(chip, v === format && "border-primary bg-primary-soft font-semibold text-accent")}>{label}</button>)}</div>
            {format === "background" && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-muted-foreground">Nền:
                {BACKGROUNDS.map(([n, c], i) => <button key={n} title={n} aria-label={`Nền ${n}`} onClick={() => setBackground(i + 1)} style={{ background: c }} className={cn("size-7 rounded-full border-2 border-transparent", background === i + 1 && "border-foreground")} />)}
                <span>tối đa {MAX_BACKGROUND_CHARS} ký tự, không kèm ảnh</span>
              </div>
            )}
            {note && <div className="mt-2 rounded-lg bg-warning-soft px-3 py-2 text-warning">{note}</div>}
          </section>
        ) : (
          <label className="block text-[13px] text-muted-foreground">Link bài viết cần bình luận<Input className="mt-1 text-foreground" value={postUrl} onChange={(e) => setPostUrl(e.target.value.trim())} placeholder="https://www.facebook.com/groups/…/posts/…" /></label>
        )}

        <section className="rounded-xl border">
          <Textarea className="min-h-32 border-0" value={content} onChange={(e) => setContent(e.target.value)} placeholder={kind === "comment" ? "Viết bình luận…" : "Bạn muốn chia sẻ điều gì?"} />
          {media.length > 0 && <div className="flex flex-wrap gap-2 px-3 pb-3">{media.map((m, i) => (
            <div key={i} className="relative size-20 overflow-hidden rounded-lg border">
              {m.type.startsWith("video") ? <video src={m.dataUrl} muted className="size-full object-cover" /> : <img src={m.dataUrl} alt={m.name} className="size-full object-cover" />}
              <button aria-label="Bỏ tệp" className="absolute right-0.5 top-0.5 rounded-full bg-black/60 px-1.5 text-xs text-white" onClick={() => setMedia(media.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}</div>}
          <div className="flex items-center gap-3 border-t px-3 py-2">
            {showFile && <label className="cursor-pointer rounded-lg border px-2.5 py-1 text-[13px] hover:bg-muted">＋ {wantsVideo ? "Video" : effectiveFormat === "story" ? "Ảnh hoặc video" : "Ảnh"}
              <input type="file" multiple hidden accept={wantsVideo ? "video/*" : effectiveFormat === "story" ? "image/*,video/*" : "image/*"} onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} /></label>}
            <span className="ml-auto text-xs text-muted-foreground">{content.length} ký tự</span>
          </div>
        </section>
        {kind === "post" && format === "link" && <label className="block text-[13px] text-muted-foreground">Liên kết<Input className="mt-1 text-foreground" value={link} onChange={(e) => setLink(e.target.value.trim())} placeholder="https://…" /></label>}

        {existing?.results && (
          <section>
            <div className="mb-1.5 font-semibold">Kết quả đăng <span className="ml-1 rounded-full bg-muted px-2 py-0.5 text-xs font-normal">{STATUS_LABEL[existing.status] || existing.status}</span></div>
            <div className="grid gap-1.5">
              {existing.targets.map(normTarget).map((t) => {
                const r = existing.results![targetKey(t)] ?? {};
                return (
                  <div key={targetKey(t)} className="flex items-center gap-2.5 rounded-lg border p-2">
                    <Picture src={t.picture || accounts.find((a) => a.id === t.accountId)?.picture} name={targetName(t, accounts)} round={t.type !== "group"} />
                    <div className="min-w-0 text-[13px]"><b className="block">{targetName(t, accounts)}</b><span className="text-muted-foreground">{RESULT_LABEL[r.status ?? ""] || "Chưa chạy"}{r.at ? ` · ${new Date(r.at).toLocaleString("vi-VN")}` : ""}</span>{r.error && <span className="block text-destructive">{r.error}</span>}</div>
                    {r.shot && <a className="ml-auto text-primary" href={`/${r.shot}`} target="_blank" rel="noreferrer">Ảnh lỗi</a>}
                  </div>
                );
              })}
            </div>
            {["failed", "partial"].includes(existing.status) && <Button size="sm" className="mt-2" onClick={() => run(() => api("POST", `/api/posts/${existing.id}/publish`, { onlyFailed: true }), "Đã đưa lại vào hàng chờ")}>Thử lại chỗ bị lỗi</Button>}
          </section>
        )}
        <p className="m-0 text-[13px] text-muted-foreground">Bài được đăng bằng trình duyệt thật chạy ngầm, dùng cookie của tài khoản. Mỗi nơi cách nhau 20–45 giây.</p>

        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <Input type="datetime-local" className="w-auto" value={at} onChange={(e) => setAt(e.target.value)} />
          {QUICK.map(([label, when]) => <Button key={label} size="sm" variant="ghost" onClick={() => setAt(toLocalInput(when()))}>{label}</Button>)}
          <div className="ml-auto flex flex-wrap gap-1.5">
            {existing && <Button size="sm" className="text-destructive" onClick={() => (armedDelete ? void run(() => api("DELETE", `/api/posts/${existing.id}`), "Đã xoá bài") : setArmedDelete(true))}>{armedDelete ? "Bấm lần nữa để xoá" : "Xoá"}</Button>}
            {existing?.status === "review" && <Button size="sm" variant="default" onClick={() => run(() => api("POST", `/api/posts/${existing.id}/approve`), "Đã duyệt, bài sẽ đăng đúng giờ hẹn")}>Duyệt bài</Button>}
            <Button size="sm" disabled={busy} onClick={() => save("draft")}>Lưu nháp</Button>
            <Button size="sm" disabled={busy} onClick={() => save("now")}>Đăng ngay</Button>
            <Button size="sm" variant="default" disabled={busy} onClick={() => save("sched")}>Hẹn giờ</Button>
          </div>
        </div>
      </div>

      <aside className="min-w-0">
        <div className="mb-2 flex items-center gap-2"><b className="text-[13px]">Xem trước</b>
          <Select className="w-auto min-w-0 flex-1" disabled={!pickedList.length} value={Math.min(previewIndex, Math.max(pickedList.length - 1, 0))} onChange={(e) => setPreviewIndex(Number(e.target.value))}>
            {pickedList.length ? pickedList.map((t, i) => <option key={targetKey(t)} value={i}>{targetName(t, accounts)} ({TYPE_LABEL[t.type]})</option>) : <option>Chưa chọn nơi đăng</option>}
          </Select>
        </div>
        <Preview kind={kind} format={effectiveFormat} background={background} content={content} link={link} postUrl={postUrl} media={media} picked={pickedList} index={Math.min(previewIndex, Math.max(pickedList.length - 1, 0))} scheduled={!!at} />
      </aside>
    </div>
  );
}
