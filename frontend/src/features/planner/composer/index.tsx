import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { useArmed } from "@/shared/ui/action-button";
import { Button } from "@/shared/ui/button";
import { Chip, Segmented } from "@/shared/ui/choice";
import { Input, Select, Switch, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { api } from "@/dashboard/api";
import { composerRequest, type ComposerPreset } from "@/features/planner/open-composer";
import { navigateTo } from "@/dashboard/navigation";
import { cn } from "@/shared/lib/utils";
import { Picture } from "../picture";
import {
  BACKGROUNDS, FORMATS, GROUP_BLOCKED_FORMATS, MAX_BACKGROUND_CHARS, RESULT_LABEL, SCOPES, SCOPE_TYPES, STATUS_LABEL, TYPE_LABEL, normTarget, targetKey, targetName, toLocalInput,
  type FbScope, type Media, type Post, type PostFormat, type Target,
} from "../post-model";
import { DestinationPicker } from "./destinations";
import { Block, Body, Chips, ContentBox, MediaField } from "./fields";
import { OtherPlatformForm } from "./other-platforms";
import { Preview } from "./preview";
import { ScheduleBar } from "./schedule-bar";

const identity = (t: Target): Target => (t.type === "page" ? t : { accountId: t.accountId, type: "profile", targetId: "", targetName: "", picture: "" });
type AdaptPlatform = "facebook" | "tiktok" | "reels" | "youtube";
const ADAPT_PLATFORMS: readonly (readonly [AdaptPlatform, string])[] = [
  ["facebook", "Facebook"],
  ["tiktok", "TikTok"],
  ["reels", "Reels"],
  ["youtube", "YouTube"],
];
const DEFAULT_BEST_HOURS = [11, 19, 21];
const CATEGORIES = ["Mẹo hay", "Review", "Hài hước", "Bán hàng"] as const;
type EvergreenPost = Post & { category?: string; evergreen?: boolean; recycledFrom?: string };
function nextBestSlot(hours: number[], now: Date): Date {
  const sorted = [...new Set(hours.filter((h) => Number.isInteger(h) && h >= 0 && h <= 23))].sort((a, b) => a - b);
  const list = sorted.length ? sorted : DEFAULT_BEST_HOURS;
  const minMs = now.getTime() + 15 * 60_000;
  for (let dayOffset = 0; dayOffset <= 2; dayOffset++) {
    for (const h of list) {
      const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, h, 0, 0, 0);
      if (candidate.getTime() >= minMs) return candidate;
    }
  }
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, list[0], 0, 0, 0);
}

export const InstagramPage = () => <OtherPlatformForm platform="instagram" />;
export const TikTokPage = () => <OtherPlatformForm platform="tiktok" />;
export const YouTubePage = () => <OtherPlatformForm platform="youtube" />;

/** The Facebook tab. A preset left in `composerRequest` (from the calendar, AI writer…) seeds a fresh form. */
export function FacebookPage() {
  const request = composerRequest.use();
  const { state } = useApp();
  const [seed, setSeed] = useState(() => ({ preset: composerRequest.get() ?? ({} as ComposerPreset), n: 0 }));
  useEffect(() => {
    if (!request) return;
    setSeed((s) => (s.preset === request ? s : { preset: request, n: s.n + 1 }));
    composerRequest.set(null);
  }, [request]);
  const existing = seed.preset.postId ? (state?.posts as Post[] | undefined)?.find((p) => p.id === seed.preset.postId) : undefined;
  return <Composer key={seed.n} request={seed.preset} existing={existing} onReset={() => setSeed((s) => ({ preset: {}, n: s.n + 1 }))} />;
}

function Composer({ request, existing, onReset }: { request: ComposerPreset; existing?: Post; onReset: () => void }) {
  const { state, reload } = useApp();
  const accounts = state?.accounts ?? [];
  const initialComment = (existing?.kind ?? request.kind) === "comment";
  const initial = useMemo(() => {
    const raw = (existing ? existing.targets : request.targets ?? []).map(normTarget);
    // A comment is made as a profile or Page, never "into" a group: fold old group targets into the account's profile.
    const targets = initialComment ? [...new Map(raw.map((t) => [targetKey(identity(t)), identity(t)])).values()] : raw;
    return { targets, firstAccount: targets[0]?.accountId || (accounts.find((a) => a.platform === "facebook") ?? accounts[0])?.id || "" };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [scope, setScope] = useState<FbScope>(initialComment ? "comment" : initial.targets.some((t) => t.type === "group") ? "group"
    : initial.targets.length && initial.targets.every((t) => t.type === "profile") ? "profile" : "page");
  const [format, setFormat] = useState<PostFormat>(existing?.format || request.format || (request.media?.length ? "photo" : "status"));
  const [link, setLink] = useState(existing?.link || "");
  const [background, setBackground] = useState(existing?.background || 1);
  const [content, setContent] = useState(existing?.content || request.content || "");
  const [media, setMedia] = useState<Media[]>(existing ? [...existing.media] : [...(request.media ?? [])]);
  const [postUrl, setPostUrl] = useState(existing?.postUrl || request.postUrl || "");
  const [at, setAt] = useState(() => { const d = existing?.scheduledAt ? new Date(existing.scheduledAt) : request.scheduledAt; return d ? toLocalInput(d) : ""; });
  const [picked, setPicked] = useState(() => new Map<string, Target>(initial.targets.map((t) => [targetKey(t), t])));
  const [accountId, setAccountId] = useState(initial.firstAccount);
  const [armedDelete, setArmedDelete] = useArmed();
  const [busy, setBusy] = useState(false);
  const [aiRewrite, setAiRewrite] = useState(!!existing?.aiRewrite);
  const [firstCommentText, setFirstCommentText] = useState(existing?.firstComment?.text || "");
  const [firstCommentDelay, setFirstCommentDelay] = useState(String(existing?.firstComment?.delaySec || 60));
  const [category, setCategory] = useState((existing as EvergreenPost | undefined)?.category || "");
  const [evergreen, setEvergreen] = useState(!!(existing as EvergreenPost | undefined)?.evergreen);
  const [adaptOpen, setAdaptOpen] = useState(false);
  const [adaptPlatforms, setAdaptPlatforms] = useState<AdaptPlatform[]>(["facebook", "tiktok"]);
  const [adapting, setAdapting] = useState(false);
  const [adapted, setAdapted] = useState<Partial<Record<AdaptPlatform, string>> | null>(null);
  const [best, setBest] = useState<{ hours: number[]; source: "data" | "default" }>({ hours: DEFAULT_BEST_HOURS, source: "default" });

  const comment = scope === "comment";
  const effectiveFormat: PostFormat = comment ? "status" : format;
  const formats = scope === "group" ? FORMATS.filter(([v]) => !GROUP_BLOCKED_FORMATS.includes(v)) : FORMATS;
  const pickedList = [...picked.values()];
  const bestAccount = pickedList.find((t) => t.type === "page")?.targetId || accountId || "";
  useEffect(() => {
    let alive = true;
    api<{ hours: number[]; source: "data" | "default" }>(
      "GET",
      `/api/analytics/best-time?platform=facebook&account=${encodeURIComponent(bestAccount)}`,
    )
      .then((res) => {
        if (alive && Array.isArray(res?.hours) && res.hours.length) {
          setBest({ hours: res.hours, source: res.source === "data" ? "data" : "default" });
        }
      })
      .catch(() => {
        if (alive) setBest({ hours: DEFAULT_BEST_HOURS, source: "default" });
      });
    return () => { alive = false; };
  }, [bestAccount]);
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
  const finish = async (message: string) => { toast(message); await reload(); if (existing) navigateTo("calendar"); else onReset(); };
  const save = async (mode: "draft" | "now" | "sched") => {
    const fcText = firstCommentText.trim();
    const body: Record<string, unknown> = {
      kind: comment ? "comment" : "post", aiRewrite: scope === "group" && aiRewrite, format: effectiveFormat, link, background: format === "background" ? background : 0, content,
      media: comment || ["status", "link", "background"].includes(format) ? [] : media, postUrl,
      firstComment: comment || !fcText ? null : { text: fcText, delaySec: Number(firstCommentDelay) || 60 },
      targets: pickedList,
      category: comment ? "" : category, evergreen: !comment && evergreen,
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
    } catch (e) { toast((e as Error).message); }
    setBusy(false);
  };
  const run = async (fn: () => Promise<unknown>, message: string) => { try { await fn(); await finish(message); } catch (e) { toast((e as Error).message); } };
  const toggleAdaptPlatform = (p: AdaptPlatform) =>
    setAdaptPlatforms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  const runAdapt = async () => {
    if (!content.trim()) return toast("Nhập ý tưởng vào ô nội dung trước");
    if (!adaptPlatforms.length) return toast("Chọn ít nhất một nền tảng");
    setAdapting(true);
    try {
      const res = await api<Partial<Record<AdaptPlatform, string>>>("POST", "/api/posts/adapt", { idea: content, platforms: adaptPlatforms });
      setAdapted(res);
    } catch (e) {
      toast((e as Error).message);
    }
    setAdapting(false);
  };

  return (
    <div className="grid gap-3">
      {existing && (
        <div className="flex items-center gap-2"><Button size="sm" variant="ghost" onClick={() => navigateTo("calendar")}>‹ Về lịch đăng</Button><h2 className="m-0 text-base font-semibold">Sửa bài đăng</h2></div>
      )}
      <Segmented label="Kiểu đăng trên Facebook" className="justify-self-start" value={scope} onChange={switchScope} options={SCOPES} />

      <Body
        form={
          <>
            <Block label={comment ? "Bình luận bằng" : "Đăng lên"} aside={pickedList.length ? `${pickedList.length} ${scope === "group" ? "nhóm" : "nơi"} đã chọn` : undefined}>
              <DestinationPicker picked={picked} onToggle={toggleTarget} onPickMany={pickMany} accountId={accountId} setAccountId={setAccountId} scope={scope} />
              {scope !== "group" && pickedList.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {pickedList.map((t) => (
                    <span key={targetKey(t)} className="flex items-center gap-1.5 rounded-full border bg-card py-0.5 pl-1 pr-2 text-[13px]">
                      <Picture src={t.picture || accounts.find((a) => a.id === t.accountId)?.picture} name={targetName(t, accounts)} round className="size-5 text-[10px]" />
                      {targetName(t, accounts)}<span className="text-xs text-muted-foreground">{TYPE_LABEL[t.type]}</span>
                      <button aria-label={`Bỏ ${targetName(t, accounts)}`} onClick={() => toggleTarget(t, false)}>✕</button>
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
              aside={!comment ? (
                <Button size="sm" variant="ghost" onClick={() => setAdaptOpen((v) => !v)}>
                  Viết cho từng nền tảng
                </Button>
              ) : undefined}
            >
              <ContentBox value={content} onChange={setContent} placeholder={comment ? "Viết bình luận…" : "Bạn muốn chia sẻ điều gì?"} />
              {!comment && adaptOpen && (
                <div className="mt-2 grid gap-2 rounded-lg border bg-card p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {ADAPT_PLATFORMS.map(([p, label]) => (
                      <Chip key={p} active={adaptPlatforms.includes(p)} onClick={() => toggleAdaptPlatform(p)}>{label}</Chip>
                    ))}
                    <Button size="sm" variant="default" className="ml-auto" disabled={adapting} onClick={runAdapt}>
                      {adapting ? "Đang viết…" : "Tạo bản viết"}
                    </Button>
                  </div>
                  {adapted && (
                    <div className="grid gap-2">
                      {ADAPT_PLATFORMS.filter(([p]) => typeof adapted[p] === "string").map(([p, label]) => (
                        <div key={p} className="grid gap-1.5 rounded-lg border p-2.5 text-[13px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold">{label}</span>
                            <Button size="sm" variant="ghost" onClick={() => { setContent(adapted[p] || ""); toast(`Đã dùng bản ${label}`); }}>
                              Dùng bản này
                            </Button>
                          </div>
                          <p className="m-0 whitespace-pre-wrap text-muted-foreground">{adapted[p]}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </Block>
            {scope === "group" && (
              <div className="rounded-lg border p-3">
                <Switch checked={aiRewrite} onChange={setAiRewrite}>Viết lại nội dung mỗi nhóm một bản bằng AI (tránh bị coi là spam)</Switch>
                {aiRewrite && <p className="mb-0 mt-2 text-xs text-muted-foreground">Nhà cung cấp AI và số tab chọn ở Cài đặt. Viết lại xong mới bắt đầu đăng, mỗi bản mất 10–60 giây; bản nào lỗi thì đăng bản gốc.</p>}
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
                        <div className="min-w-0 text-[13px]"><b className="block">{targetName(t, accounts)}</b><span className="text-muted-foreground">{RESULT_LABEL[r.status ?? ""] || "Chưa chạy"}{r.at ? ` · ${new Date(r.at).toLocaleString("vi-VN")}` : ""}</span>{r.error && <span className="block text-destructive">{r.error}</span>}</div>
                        {r.shot && <a className="ml-auto text-primary" href={`/${r.shot}`} target="_blank" rel="noreferrer">Ảnh lỗi</a>}
                      </div>
                    );
                  })}
                </div>
                {["failed", "partial"].includes(existing.status) && <Button size="sm" className="mt-2" onClick={() => run(() => api("POST", `/api/posts/${existing.id}/publish`, { onlyFailed: true }), "Đã đưa lại vào hàng chờ")}>Thử lại chỗ bị lỗi</Button>}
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
        <Chip
          title="Đặt vào giờ vàng gần nhất"
          onClick={() => setAt(toLocalInput(nextBestSlot(best.hours, new Date())))}
        >
          Giờ vàng: {best.hours.map((h) => `${h}h`).join(" · ")}
          {best.source === "default" ? " (chưa có số liệu)" : ""}
        </Chip>
        {existing && <Button size="sm" className="text-destructive" onClick={() => (armedDelete ? void run(() => api("DELETE", `/api/posts/${existing.id}`), "Đã xoá bài") : setArmedDelete(true))}>{armedDelete ? "Bấm lần nữa để xoá" : "Xoá"}</Button>}
        {existing?.status === "review" && <Button size="sm" variant="default" onClick={() => run(() => api("POST", `/api/posts/${existing.id}/approve`), "Đã duyệt, bài sẽ đăng đúng giờ hẹn")}>Duyệt bài</Button>}
        <Button size="sm" disabled={busy} onClick={() => save("draft")}>Lưu nháp</Button>
        <Button size="sm" disabled={busy} onClick={() => save("now")}>Đăng ngay</Button>
        <Button size="sm" variant="default" disabled={busy} onClick={() => save("sched")}>Hẹn giờ</Button>
      </ScheduleBar>
    </div>
  );
}
