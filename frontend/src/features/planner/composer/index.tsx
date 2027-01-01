import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { Icon } from "@/shared/ui/icons";
import { get } from "@/dashboard/api";
import { useRemote } from "@/shared/lib/use-remote";
import { useApp } from "@/dashboard/app-context";
import { useFields } from "@/dashboard/field-context";
import { inField } from "@/shared/lib/field";
import { DEFAULT_FIELD_ID } from "@shared/fields";
import { useArmed } from "@/shared/ui/action-button";
import { Button } from "@/shared/ui/button";
import { Chip, Segmented } from "@/shared/ui/choice";
import { Input, Select, Switch, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { BumpTab } from "@/features/marketing/bump";
import { AdaptPanel } from "./adapt-panel";
import { BestTime } from "./best-time";
import { postsApi } from "./api";
import { postRequest, publishedChanged, unsavedDraft, unsavedForRetry, type SaveMode } from "./post-request";
import { composerRequest, type ComposerPreset, isSeeded } from "@/features/planner/open-composer";
import { navigateTo } from "@/dashboard/navigation";
import { cn } from "@/shared/lib/utils";
import { pollUntil } from "@/shared/lib/poll-until";
import { AiImages } from "../ai-images";
import { Picture } from "../picture";
import {
  BACKGROUNDS, FORMATS, GROUP_BLOCKED_FORMATS, MAX_BACKGROUND_CHARS, RESULT_LABEL, SCOPES, SCOPE_TYPES, STATUS_LABEL, TYPE_LABEL, normTarget, targetKey, targetName, toLocalInput,
  type FbScope, type Media, type Post, type PostFormat, type Target,
} from "../post-model";
import { DestinationPicker } from "./destinations";
import { Block, Body, Chips, ContentBox, MediaField } from "./fields";
import { clearDraft, draftKey, freshDraft, mediaKey, readDraft, writeDraft } from "./draft";
import { OtherPlatformForm } from "./other-platforms";
import { Preview } from "./preview";
import { ScheduleBar } from "./schedule-bar";
import { dateTime } from "@/shared/lib/time";

const identity = (t: Target): Target => (t.type === "page" ? t : { accountId: t.accountId, type: "profile", targetId: "", targetName: "", picture: "" });
const CATEGORIES = ["Mẹo hay", "Review", "Hài hước", "Bán hàng"] as const;
type EvergreenPost = Post & { category?: string; evergreen?: boolean; recycledFrom?: string };

export const InstagramPage = () => <OtherPlatformForm platform="instagram" />;
export const TikTokPage = () => <OtherPlatformForm platform="tiktok" />;
export const YouTubePage = () => <OtherPlatformForm platform="youtube" />;

/** The Facebook tab. A preset left in `composerRequest` (from the calendar, AI writer…) seeds a fresh form. */
export function FacebookPage() {
  const request = composerRequest.use();
  const { state, error, reload } = useApp();
  const [seed, setSeed] = useState(() => ({ preset: composerRequest.get() ?? ({} as ComposerPreset), n: 0 }));
  useEffect(() => {
    if (!request) return;
    setSeed((s) => (s.preset === request ? s : { preset: request, n: s.n + 1 }));
    composerRequest.set(null);
  }, [request]);
  const readPost = useCallback((signal: AbortSignal) => seed.preset.postId
    ? get<Post>("/api/posts/" + encodeURIComponent(seed.preset.postId), signal)
    : Promise.resolve(undefined), [seed.preset.postId, seed.n]);
  const { data: existing, loading: loadingPost, error: postError, reload: reloadPost } = useRemote(readPost);
  if (seed.preset.postId && loadingPost) return <p role="status">Đang tải bài cần sửa…</p>;
  if (!state) return error
    ? <Button onClick={() => void reload()}>Tải lại dữ liệu soạn bài</Button>
    : <p role="status">Đang tải dữ liệu soạn bài…</p>;
  if (seed.preset.postId && !existing) return (
    <div role="alert">{postError || "Không tìm thấy bài cần sửa."} <Button onClick={reloadPost}>Thử lại</Button> <Button onClick={() => navigateTo("calendar")}>Về lịch đăng</Button></div>
  );
  return <Composer key={seed.n} request={seed.preset} existing={existing} onReset={() => setSeed((s) => ({ preset: {}, n: s.n + 1 }))} />;
}

function Composer({ request, existing, onReset }: { request: ComposerPreset; existing?: Post; onReset: () => void }) {
  const { state, reload } = useApp();
  const accounts = state?.accounts ?? [];
  const { fields, current, pages } = useFields();
  const fieldId = existing ? existing.fieldId ?? DEFAULT_FIELD_ID : current.id;
  const initialComment = (existing?.kind ?? request.kind) === "comment";
  const initial = useMemo(() => {
    const raw = (existing ? existing.targets : request.targets ?? []).map(normTarget);
    // A comment is made as a profile or Page, never "into" a group: fold old group targets into the account's profile.
    const targets = initialComment ? [...new Map(raw.map((t) => [targetKey(identity(t)), identity(t)])).values()] : raw;
    return { targets, firstAccount: targets[0]?.accountId || (accounts.find((a) => a.platform === "facebook") ?? accounts[0])?.id || "" };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [draftId] = useState(() => draftKey(existing?.id ?? "new"));
  // Nội dung chuyển sang từ nơi khác thắng nháp cũ (openComposer đã hỏi trước khi thay).
  const draft = useMemo(() => (!existing && isSeeded(request) ? undefined : freshDraft(readDraft(draftId), existing?.media)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const saved = useRef(false); // đã lưu bài lên máy chủ thì không ghi nháp nữa
  const serverMedia = useRef(existing?.media ?? []); // tệp máy chủ mà form đang dựa vào
  const [bumping, setBumping] = useState(false);
  const [scope, setScope] = useState<FbScope>((draft?.scope as FbScope | undefined) ?? (initialComment ? "comment" : initial.targets.some((t) => t.type === "group") ? "group"
    : initial.targets.length && initial.targets.every((t) => t.type === "profile") ? "profile" : "page"));
  const [format, setFormat] = useState<PostFormat>(draft?.format ?? (existing?.format || request.format || (request.media?.length ? (request.media.some((m) => m.type.startsWith("video/")) ? "video" : "photo") : "status")));
  const [link, setLink] = useState(draft?.link ?? existing?.link ?? "");
  const [background, setBackground] = useState(draft?.background ?? (existing?.background || 1));
  const [content, setContent] = useState(draft?.content ?? (existing?.content || request.content || ""));
  const [media, setMedia] = useState<Media[]>(draft?.media ?? (existing ? [...existing.media] : [...(request.media ?? [])]));
  const [postUrl, setPostUrl] = useState(draft?.postUrl ?? (existing?.postUrl || request.postUrl || ""));
  const [at, setAt] = useState(() => { if (draft) return draft.at; const d = existing?.scheduledAt ? new Date(existing.scheduledAt) : request.scheduledAt; return d ? toLocalInput(d) : ""; });
  const [picked, setPicked] = useState(() => {
    const start = new Map<string, Target>(draft?.picked ?? initial.targets.map((t) => [targetKey(t), t]));
    // Bản nháp mới: Page có thể đã chuyển lĩnh vực, hoặc nơi đăng được mang sang từ màn khác.
    return existing ? start : new Map([...start].filter(([, t]) => inField(t, pages, fieldId, fields.length)));
  });
  const [accountId, setAccountId] = useState(draft?.accountId || initial.firstAccount);
  const [armedDelete, setArmedDelete] = useArmed();
  const [busy, setBusy] = useState(false);
  const [aiRewrite, setAiRewrite] = useState(draft?.aiRewrite ?? !!existing?.aiRewrite);
  const [firstCommentText, setFirstCommentText] = useState(draft?.firstCommentText ?? existing?.firstComment?.text ?? "");
  const [firstCommentDelay, setFirstCommentDelay] = useState(draft?.firstCommentDelay ?? String(existing?.firstComment?.delaySec || 60));
  const [category, setCategory] = useState(draft?.category ?? ((existing as EvergreenPost | undefined)?.category || ""));
  const [evergreen, setEvergreen] = useState(draft?.evergreen ?? !!(existing as EvergreenPost | undefined)?.evergreen);
  const [adaptOpen, setAdaptOpen] = useState(false);
  const [making, setMaking] = useState(!!existing?.makingImages);

  // Ảnh AI được gắn vào bài trên máy chủ: đưa về form, nếu không lần lưu sau sẽ ghi đè mất ảnh.
  useEffect(() => {
    if (!making || !existing) return;
    const stop = new AbortController();
    pollUntil({
      read: (signal) => get<Post>("/api/posts/" + encodeURIComponent(existing.id), signal),
      done: (post) => !post.makingImages, intervalMs: 5000, timeoutMs: 3 * 3_600_000, signal: stop.signal,
    }).then((post) => {
      setMaking(false);
      if (post?.media.length) { serverMedia.current = post.media; setMedia(post.media); setFormat("photo"); }
      if (post?.imageError) toast(`Thiếu ảnh, ${post.imageError}`);
    }).catch(() => { /* rời trang */ });
    return () => stop.abort();
  }, [making]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickedList = [...picked.values()];
  const form = {
    scope, format, aiRewrite, link, background, content, media, postUrl,
    firstCommentText, firstCommentDelay, targets: pickedList, category, evergreen, at,
  };
  useEffect(() => {
    if (saved.current) return;
    const changed = existing
      ? unsavedDraft(existing, form)
      : !!(content || media.length || link || postUrl || firstCommentText);
    if (changed) writeDraft(draftId, { content, link, postUrl, at, firstCommentText, firstCommentDelay, format, background, category, evergreen, aiRewrite, scope, accountId, media, picked: [...picked], base: mediaKey(serverMedia.current) });
    else clearDraft(draftId);
  });

  const comment = scope === "comment";
  const effectiveFormat: PostFormat = comment ? "status" : format;
  const formats = scope === "group" ? FORMATS.filter(([v]) => !GROUP_BLOCKED_FORMATS.includes(v)) : FORMATS;
  const bestAccount = pickedList.find((t) => t.type === "page")?.targetId || accountId || "";
  const wantsVideo = effectiveFormat === "video" || effectiveFormat === "reel";
  const showFile = !comment && !["status", "link", "background"].includes(effectiveFormat);

  const f = effectiveFormat;
  let note = "";
  if ((f === "reel" || f === "story") && pickedList.some((t) => t.type === "group")) note = `${f === "reel" ? "Reel" : "Story"} không đăng được vào nhóm. Bỏ chọn các nhóm hoặc đổi loại bài.`;
  else if (f === "reel" && !media.some((x) => String(x.type || "").startsWith("video/"))) note = "Reel cần một tệp video (dọc 9:16 là đẹp nhất).";
  else if (f === "story" && !media.length) note = "Story cần một ảnh hoặc một video.";
  else if (f === "story" && media.length > 1) note = "Story chỉ đăng tệp đầu tiên; các tệp sau bị bỏ qua.";
  else if ((f === "photo" || f === "video") && !media.length) note = "Thêm ít nhất một tệp cho loại bài này.";
  else if (f === "background" && content.length > MAX_BACKGROUND_CHARS) note = `Chữ nền màu tối đa ${MAX_BACKGROUND_CHARS} ký tự (đang ${content.length}). Dài hơn thì Facebook tự bỏ nền.`;

  const toggleTarget = (t: Target, on: boolean) => setPicked((p) => { const n = new Map(p); if (on) n.set(targetKey(t), t); else n.delete(targetKey(t)); return n; });
  const pickMany = (ts: Target[], replace: boolean) => setPicked((p) => { const n = new Map(replace ? [...p].filter(([, t]) => t.type !== "group") : p); for (const t of ts) n.set(targetKey(t), t); return n; });
  // Pages, profile and groups are different destinations: switching drops what the new flow cannot hold.
  const switchScope = (next: FbScope) => {
    setScope(next);
    setPicked((p) => new Map([...p].filter(([, t]) => SCOPE_TYPES[next].includes(t.type))));
    if (next === "group" && GROUP_BLOCKED_FORMATS.includes(format)) setFormat("status");
  };

  // Editing a scheduled post goes back to the calendar it came from; a new post starts a blank form.
  const finish = async (message: string) => { saved.current = true; clearDraft(draftId); toast(message); await reload(); if (existing) navigateTo("calendar"); else onReset(); };
  const run = async (fn: () => Promise<unknown>, message: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      await finish(message);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Không lưu được bài đăng");
    } finally {
      setBusy(false);
    }
  };

  const formBody = (mode: SaveMode) => postRequest(form, mode);
  const save = (mode: SaveMode) => {
    const posted = mode === "draft" ? 0 : Object.values(existing?.results ?? {}).filter((r) => r.status === "ok" || r.status === "pending").length;
    let changed = false;
    // Thời gian không hợp lệ: bỏ qua ở đây, run() bên dưới báo lỗi.
    try { changed = !!posted && publishedChanged(existing!, formBody(mode)); } catch { /* xem trên */ }
    if (changed && !confirm(`Nội dung đã đổi nên bài sẽ đăng lại từ đầu, kể cả ${posted} nơi đã đăng. Tiếp tục?`)) return;
    return run(() => postsApi.save(existing?.id, formBody(mode)), mode === "draft" ? "Đã lưu nháp"
      : posted && !changed ? "Đã lưu. Nơi đã đăng không đăng lại, chỉ đăng nơi còn thiếu."
      : mode === "now" ? "Đã đưa vào hàng chờ đăng" : "Đã hẹn giờ");
  };

  const retry = () => {
    let unsaved = true;
    try { unsaved = unsavedForRetry(existing!, formBody("draft")); } catch { /* giờ đăng đang gõ dở */ }
    if (unsaved) return toast("Bạn có thay đổi chưa lưu. Bấm «Đăng ngay» hoặc «Hẹn giờ» để lưu rồi đăng bản mới.");
    return run(() => postsApi.retry(existing!.id), "Đã đưa lại vào hàng chờ");
  };

  const tabs = (
    <Segmented<FbScope | "bump"> label="Kiểu đăng trên Facebook" className="justify-self-start"
      value={bumping ? "bump" : scope} options={existing ? SCOPES : [...SCOPES, ["bump", "Úp bài"]]}
      onChange={next => {
        setBumping(next === "bump");
        if (next !== "bump" && next !== scope) switchScope(next);
      }} />
  );
  if (bumping) return <div className="grid gap-3">{tabs}<BumpTab /></div>;

  return (
    <div className="grid gap-3">
      {existing && (
        <div className="flex items-center gap-2"><Button size="sm" variant="ghost" onClick={() => navigateTo("calendar")}>‹ Về lịch đăng</Button><h2 className="m-0 text-base font-semibold">Sửa bài đăng</h2></div>
      )}
      {tabs}

      <Body
        form={
          <>
            <Block label={comment ? "Bình luận bằng" : "Đăng lên"} aside={pickedList.length ? `${pickedList.length} ${scope === "group" ? "nhóm" : "nơi"} đã chọn` : undefined}>
              <DestinationPicker picked={picked} onToggle={toggleTarget} onPickMany={pickMany} accountId={accountId} setAccountId={setAccountId} scope={scope} fieldId={fieldId} />
              {scope !== "group" && pickedList.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {pickedList.map((t) => (
                    <span key={targetKey(t)} className="flex items-center gap-1.5 rounded-full border bg-card py-0.5 pl-1 pr-2 text-[13px]">
                      <Picture src={t.picture || accounts.find((a) => a.id === t.accountId)?.picture} name={targetName(t, accounts)} round className="size-5 text-[10px]" />
                      {targetName(t, accounts)}<span className="text-xs text-muted-foreground">{TYPE_LABEL[t.type]}</span>
                      <button aria-label={`Bỏ ${targetName(t, accounts)}`} onClick={() => toggleTarget(t, false)}><Icon name="x" size={12} /></button>
                    </span>
                  ))}
                </div>
              )}
            </Block>

            {comment ? (
              <Block label="Link bài viết cần bình luận"><Input aria-label="Link bài viết" value={postUrl} onChange={(e) => setPostUrl(e.target.value.trim())} placeholder="https://www.facebook.com/groups/…/posts/…" /></Block>
            ) : (
              <Block label="Loại bài">
                <Chips label="Loại bài" options={formats} value={format} onChange={setFormat} />
                {format === "background" && (
                  <div role="radiogroup" aria-label="Màu nền" className="mt-2 flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">Màu nền:
                    {BACKGROUNDS.map(([n, c], i) => <button key={n} role="radio" aria-checked={background === i + 1} title={n} aria-label={`Nền ${n}`} onClick={() => setBackground(i + 1)} style={{ background: c }} className={cn("size-7 rounded-full border-2 border-transparent", background === i + 1 && "border-foreground")} />)}
                    <span>tối đa {MAX_BACKGROUND_CHARS} ký tự, không kèm ảnh</span>
                  </div>
                )}
                {note && <div className="mt-2 rounded-lg bg-warning-soft px-3 py-2 text-warning">{note}</div>}
              </Block>
            )}

            <Block
              label={comment ? "Nội dung bình luận" : "Nội dung"}
              aside={!comment && fieldId === current.id ? (
                <Button size="sm" variant="ghost" onClick={() => setAdaptOpen((v) => !v)}>
                  Viết cho từng nền tảng
                </Button>
              ) : undefined}
            >
              <ContentBox value={content} onChange={setContent} placeholder={comment ? "Viết bình luận…" : "Bạn muốn chia sẻ điều gì?"} />
              <AdaptPanel open={!comment && fieldId === current.id && adaptOpen} content={content} setContent={setContent} />
            </Block>
            {scope === "group" && (
              <div className="rounded-lg border p-3">
                <Switch checked={aiRewrite} onChange={setAiRewrite}>Viết lại nội dung mỗi nhóm một bản bằng AI (tránh bị coi là spam)</Switch>
                {aiRewrite && <p className="mb-0 mt-2 text-xs text-muted-foreground">AI viết lần lượt từng nhóm trước khi đăng. Nhóm có bản lỗi sẽ dùng bài gốc.</p>}
              </div>
            )}
            {!comment && (
              <div className="grid gap-3 rounded-lg border p-3">
                <div className="grid gap-1.5">
                  <span className="text-[13px] font-semibold">Chủ đề</span>
                  <div className="flex flex-wrap gap-1.5">
                    {CATEGORIES.map((c) => (
                      <Chip key={c} active={category === c} onClick={() => setCategory((prev) => (prev === c ? "" : c))}>{c}</Chip>
                    ))}
                  </div>
                </div>
                <Switch checked={evergreen} onChange={setEvergreen}>Cho vào kho Evergreen</Switch>
              </div>
            )}
            {!comment && format === "link" && <Block label="Liên kết xem trước"><Input aria-label="Liên kết" value={link} onChange={(e) => setLink(e.target.value.trim())} placeholder="https://…" /></Block>}
            {existing && !media.length && !comment && (making || (existing.canAddImages && format === "status")) && <AiImages postId={existing.id} content={content} making={making} onStarted={() => setMaking(true)} />}
            {showFile && <Block label="Tệp đính kèm"><MediaField media={media} setMedia={setMedia} multiple={format !== "reel" && format !== "story"} accept={wantsVideo ? "video/*" : format === "story" ? "image/*,video/*" : "image/*"} hint={wantsVideo ? "Thêm video" : format === "story" ? "Một ảnh hoặc video" : "Thêm một hoặc nhiều ảnh"} /></Block>}
            {!comment && (
              <Block
                label="Bình luận đầu (link Affiliate)"
                aside={
                  <Select
                    aria-label="Thời gian chờ bình luận đầu"
                    className="min-h-7 w-auto py-1 text-xs text-foreground"
                    value={firstCommentDelay}
                    onChange={(e) => setFirstCommentDelay(e.target.value)}
                  >
                    <option value="30">30 giây</option>
                    <option value="60">1 phút</option>
                    <option value="120">2 phút</option>
                    {!["30", "60", "120"].includes(firstCommentDelay) && (
                      <option value={firstCommentDelay}>{firstCommentDelay} giây</option>
                    )}
                  </Select>
                }
              >
                <Textarea
                  rows={2}
                  className="min-h-[68px]"
                  aria-label="Bình luận đầu (link Affiliate)"
                  value={firstCommentText}
                  onChange={(e) => setFirstCommentText(e.target.value)}
                  placeholder="Tự động bình luận dưới bài sau khi đăng (vd: Link mua: https://…)"
                />
              </Block>
            )}

            {existing?.results && (
              <Block label={<>Kết quả đăng <span className="ml-1 rounded-full bg-muted px-2 py-0.5 text-xs font-normal">{STATUS_LABEL[existing.status] || existing.status}</span></>}>
                <div className="grid gap-1.5">
                  {existing.targets.map(normTarget).map((t) => {
                    const r = existing.results![targetKey(t)] ?? {};
                    return (
                      <div key={targetKey(t)} className="flex items-center gap-2.5 rounded-lg border p-2">
                        <Picture src={t.picture || accounts.find((a) => a.id === t.accountId)?.picture} name={targetName(t, accounts)} round={t.type !== "group"} />
                        <div className="min-w-0 text-[13px]"><b className="block">{targetName(t, accounts)}</b><span className="text-muted-foreground">{RESULT_LABEL[r.status ?? ""] || "Chưa chạy"}{r.at ? ` · ${dateTime(r.at)}` : ""}</span>{r.error && <span className="block text-destructive">{r.error}</span>}</div>
                        {r.shot && <a className="ml-auto text-primary" href={`/${r.shot}`} target="_blank" rel="noreferrer">Ảnh lỗi</a>}
                      </div>
                    );
                  })}
                </div>
                {["failed", "partial"].includes(existing.status) && <Button size="sm" disabled={busy} className="mt-2" onClick={() => void retry()}>Thử lại chỗ bị lỗi</Button>}
              </Block>
            )}
            <p className="m-0 text-[13px] text-muted-foreground">Bài được đăng bằng trình duyệt thật chạy ngầm, dùng cookie của tài khoản. Mỗi nơi cách nhau 30–60 giây.</p>
          </>
        }
        preview={
          <>
            <div className="mb-2 text-[13px] font-semibold">Xem trước</div>
            <Preview kind={comment ? "comment" : "post"} format={effectiveFormat} background={background} content={content} link={link} postUrl={postUrl} media={media} picked={pickedList} index={0} scheduled={!!at} />
          </>
        }
      />

      <ScheduleBar at={at} setAt={setAt}>
        <BestTime account={bestAccount} setAt={setAt} />
        {existing && <Button size="sm" disabled={busy} className="text-destructive" onClick={() => (armedDelete ? void run(() => postsApi.remove(existing.id), "Đã xoá bài") : setArmedDelete(true))}>{armedDelete ? "Bấm lần nữa để xoá" : "Xoá"}</Button>}
        {existing?.status === "review" && <Button size="sm" disabled={busy || making} variant="default" onClick={() => run(() => postsApi.approve(existing.id, formBody("draft")), "Đã duyệt, bài đã vào lịch đăng")}>Duyệt bài</Button>}
        <Button size="sm" disabled={busy || making} onClick={() => save("draft")}>Lưu nháp</Button>
        <Button size="sm" disabled={busy || making} onClick={() => save("now")}>Đăng ngay</Button>
        <Button size="sm" variant="default" disabled={busy || making} onClick={() => save("sched")}>Hẹn giờ</Button>
      </ScheduleBar>
    </div>
  );
}
