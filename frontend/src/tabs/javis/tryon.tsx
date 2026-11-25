import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Input, Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { openComposerOnCalendar, urlsToMedia } from "@/lib/composer";
import { navigateTo } from "@/lib/navigation";
import { cn } from "@/lib/utils";

interface TryOnJob {
  id: string;
  modelUrl: string;
  outfitUrl: string;
  aspectRatio: string;
  autoAspect: boolean;
  note: string;
  customPrompt: string;
  prompt: string;
  status: "queued" | "running" | "done" | "error";
  provider?: string;
  url?: string;
  mediaId?: string;
  error?: string;
  createdAt: string;
  doneAt?: string;
}

interface TryOnStatus {
  ready: boolean;
  provider: string;
  providerLabel: string;
  accountLabel: string;
  accountCount: number;
  problem: string;
  providers: { id: string; label: string }[];
}

interface TryOnResponse {
  jobs: TryOnJob[];
  status: TryOnStatus;
  defaultPrompt: string;
}

interface LibraryItem {
  url: string;
  kind: "model" | "outfit" | "result" | "studio";
  label: string;
  createdAt: string;
}

const ASPECTS = [
  { id: "1:1", label: "1:1", hint: "Vuông · Bài đăng", ratio: 1 },
  { id: "16:9", label: "16:9", hint: "Ngang · YouTube", ratio: 16 / 9 },
  { id: "9:16", label: "9:16", hint: "Dọc · Reels/TikTok", ratio: 9 / 16 },
  { id: "4:3", label: "4:3", hint: "Ngang · Cổ điển", ratio: 4 / 3 },
  { id: "3:4", label: "3:4", hint: "Dọc · Lookbook", ratio: 3 / 4 },
  { id: "3:2", label: "3:2", hint: "Ngang · Ảnh thời trang", ratio: 3 / 2 },
  { id: "2:3", label: "2:3", hint: "Dọc · Chân dung", ratio: 2 / 3 },
] as const;

const PROVIDER_NAME: Record<string, string> = {
  chatgpt: "ChatGPT",
  gemini: "Gemini",
  muse: "Muse AI",
};

const POLL_MS = 5000;

function closestAspect(width: number, height: number): string {
  if (!width || !height) return "9:16";
  const target = width / height;
  let best: string = ASPECTS[2].id;
  let bestDiff = Infinity;
  for (const a of ASPECTS) {
    const diff = Math.abs(Math.log(target / a.ratio));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = a.id;
    }
  }
  return best;
}

function relativeTime(iso?: string): string {
  if (!iso) return "";
  const diff = Math.max(0, Date.now() - Date.parse(iso));
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "vừa xong";
  if (mins < 60) return `${mins} phút trước`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  return `${days} ngày trước`;
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("không đọc được tệp ảnh"));
    reader.readAsDataURL(file);
  });
}

async function uploadImageFile(file: File): Promise<string> {
  if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
    throw new Error("Chỉ hỗ trợ ảnh PNG, JPG hoặc WEBP");
  }
  if (file.size > 15e6) throw new Error("Ảnh vượt quá 15MB");
  const dataUrl = await fileToDataUrl(file);
  const res = await api<{ url: string }>("POST", "/api/media/upload", { dataUrl });
  return res.url;
}

export function TryOnTab() {
  const [jobs, setJobs] = useState<TryOnJob[]>([]);
  const [status, setStatus] = useState<TryOnStatus | null>(null);
  const [defaultPrompt, setDefaultPrompt] = useState("");
  const [selectedId, setSelectedId] = useState<string>("");

  const [modelUrl, setModelUrl] = useState("");
  const [modelRatio, setModelRatio] = useState("");
  const [outfitUrl, setOutfitUrl] = useState("");
  const [note, setNote] = useState("");
  const [showCustomPrompt, setShowCustomPrompt] = useState(false);
  const [customPrompt, setCustomPrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState("9:16");
  const [autoAspect, setAutoAspect] = useState(true);
  const [uploading, setUploading] = useState<"model" | "outfit" | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [libraryFor, setLibraryFor] = useState<"model" | "outfit" | null>(null);
  const [libraryItems, setLibraryItems] = useState<LibraryItem[]>([]);
  const [libraryFilter, setLibraryFilter] = useState<string>("all");
  const [lightboxUrl, setLightboxUrl] = useState<string>("");

  const load = useCallback(async () => {
    const res = await api<TryOnResponse>("GET", "/api/tryon");
    setJobs(res.jobs || []);
    setStatus(res.status || null);
    if (res.defaultPrompt) setDefaultPrompt(res.defaultPrompt);
  }, []);

  useEffect(() => {
    load().catch((e) => toast((e as Error).message));
  }, [load]);

  const hasActive = useMemo(() => jobs.some((j) => j.status === "running" || j.status === "queued"), [jobs]);

  useEffect(() => {
    if (!hasActive) return;
    const t = setTimeout(() => {
      load().catch(() => {});
    }, POLL_MS);
    return () => clearTimeout(t);
  }, [hasActive, jobs, load]);

  const activeJob = useMemo(() => {
    if (!jobs.length) return null;
    if (selectedId) {
      const hit = jobs.find((j) => j.id === selectedId);
      if (hit) return hit;
    }
    return jobs[0];
  }, [jobs, selectedId]);

  const detectModelAspect = useCallback((url: string) => {
    if (!url) {
      setModelRatio("");
      return;
    }
    const img = new Image();
    img.onload = () => {
      const matched = closestAspect(img.naturalWidth, img.naturalHeight);
      setModelRatio(matched);
      if (autoAspect) setAspectRatio(matched);
    };
    img.src = url;
  }, [autoAspect]);

  const setModelImage = useCallback((url: string) => {
    setModelUrl(url);
    detectModelAspect(url);
  }, [detectModelAspect]);

  const handleUpload = async (slot: "model" | "outfit", file: File | undefined) => {
    if (!file) return;
    setUploading(slot);
    try {
      const url = await uploadImageFile(file);
      if (slot === "model") setModelImage(url);
      else setOutfitUrl(url);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setUploading(null);
    }
  };

  const swapImages = () => {
    const prevModel = modelUrl;
    const prevOutfit = outfitUrl;
    setOutfitUrl(prevModel);
    setModelImage(prevOutfit);
  };

  const openLibrary = async (slot: "model" | "outfit") => {
    setLibraryFor(slot);
    setLibraryFilter("all");
    try {
      setLibraryItems(await api<LibraryItem[]>("GET", "/api/tryon/library"));
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const runTryOn = async (override?: { modelUrl?: string; outfitUrl?: string; aspectRatio?: string; note?: string; customPrompt?: string }) => {
    const mUrl = override?.modelUrl ?? modelUrl;
    const oUrl = override?.outfitUrl ?? outfitUrl;
    if (!mUrl || !oUrl) {
      toast("Hãy chọn đủ ảnh người mẫu và ảnh trang phục");
      return;
    }
    setSubmitting(true);
    try {
      const job = await api<TryOnJob>("POST", "/api/tryon", {
        modelUrl: mUrl,
        outfitUrl: oUrl,
        aspectRatio: override?.aspectRatio ?? aspectRatio,
        autoAspect,
        note: override?.note ?? note,
        customPrompt: override?.customPrompt ?? (showCustomPrompt ? customPrompt : ""),
      });
      setSelectedId(job.id);
      toast("Đang thay đổi trang phục bằng AI web…");
      await load();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const deleteJob = async (jobId: string) => {
    try {
      await api("DELETE", `/api/tryon/${jobId}`);
      if (selectedId === jobId) setSelectedId("");
      await load();
      toast("Đã xoá mục lịch sử");
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const loadInputsFromJob = (job: TryOnJob) => {
    setModelImage(job.modelUrl);
    setOutfitUrl(job.outfitUrl);
    setAspectRatio(job.aspectRatio || "9:16");
    setNote(job.note || "");
    if (job.customPrompt) {
      setShowCustomPrompt(true);
      setCustomPrompt(job.customPrompt);
    }
    toast("Đã nạp lại ảnh mẫu và trang phục");
  };

  const activeAspectInfo = ASPECTS.find((a) => a.id === aspectRatio) ?? ASPECTS[2];
  const providerTitle = status?.provider ? (PROVIDER_NAME[status.provider] ?? status.providerLabel) : "Chưa chọn AI";

  const filteredLibrary = useMemo(() => {
    if (libraryFilter === "all") return libraryItems;
    return libraryItems.filter((it) => it.kind === libraryFilter);
  }, [libraryItems, libraryFilter]);

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[340px_minmax(0,1fr)_290px]">
      {/* Cột trái: Thiết lập đầu vào */}
      <div className="grid gap-3.5">
        <Card className="grid gap-3">
          <div>
            <div className="text-[13.5px] font-semibold">
              Ảnh người mẫu &amp; trang phục <span className="text-destructive">*</span>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">Giữ nguyên khuôn mặt &amp; dáng</p>
          </div>

          <div className="relative grid grid-cols-2 gap-2.5">
            <ImageSlot
              label="Người mẫu"
              badge={modelRatio ? `#1 · ${modelRatio}` : "#1"}
              url={modelUrl}
              uploading={uploading === "model"}
              onUpload={(f) => handleUpload("model", f)}
              onOpenLibrary={() => openLibrary("model")}
              onClear={() => setModelImage("")}
            />
            <ImageSlot
              label="Trang phục"
              badge="#2"
              url={outfitUrl}
              uploading={uploading === "outfit"}
              onUpload={(f) => handleUpload("outfit", f)}
              onOpenLibrary={() => openLibrary("outfit")}
              onClear={() => setOutfitUrl("")}
            />
            <button
              type="button"
              onClick={swapImages}
              title="Đổi vị trí người mẫu và trang phục"
              className="absolute left-1/2 top-[44%] z-10 grid size-7 -translate-x-1/2 -translate-y-1/2 cursor-pointer place-items-center rounded-full border bg-card text-xs font-semibold text-muted-foreground shadow-sm transition-colors hover:border-primary hover:text-foreground"
            >
              ⇄
            </button>
          </div>

          <div className="grid gap-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium">Ghi chú thêm</span>
              <span className="text-muted-foreground">Tuỳ chọn</span>
            </div>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="VD: Giữ nguyên giày trắng, vừa vặn dáng người..."
            />
          </div>

          <div className="grid gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium">Prompt tuỳ chỉnh</span>
              <Button
                type="button"
                size="sm"
                variant={showCustomPrompt ? "default" : "outline"}
                onClick={() => {
                  const next = !showCustomPrompt;
                  setShowCustomPrompt(next);
                  if (next && !customPrompt && defaultPrompt) setCustomPrompt(defaultPrompt);
                }}
              >
                {showCustomPrompt ? "Đang tuỳ chỉnh" : "Tuỳ chỉnh"}
              </Button>
            </div>
            {showCustomPrompt && (
              <div className="grid gap-1.5">
                <Textarea
                  rows={4}
                  value={customPrompt}
                  onChange={(e) => setCustomPrompt(e.target.value)}
                  placeholder={defaultPrompt}
                  className="text-xs"
                />
                <div className="flex justify-end">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setCustomPrompt(defaultPrompt)}
                  >
                    Đặt lại mặc định
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>

        {/* Nguồn tài khoản AI */}
        <Card className="grid gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13.5px] font-semibold">
              Nguồn tài khoản AI <span className="text-destructive">*</span>
            </span>
            <Badge variant={status?.ready ? "ok" : "warn"}>{providerTitle}</Badge>
          </div>

          <div className="rounded-xl border border-foreground/15 bg-muted/40 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-[13px] font-semibold">
                  {status?.provider ? `Tài khoản ${providerTitle}` : "Chưa chọn công cụ AI web"}
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span
                    className={cn(
                      "inline-block size-2 rounded-full",
                      status?.ready ? "bg-emerald-500" : "bg-amber-500",
                    )}
                  />
                  <span className="truncate">
                    {status?.ready
                      ? `${status.accountCount} TK sẵn sàng`
                      : status?.problem || "Vào Cài đặt để chọn Muse / Gemini / ChatGPT"}
                  </span>
                </div>
              </div>
              <Button type="button" size="sm" variant="outline" onClick={() => navigateTo("settings")}>
                Đổi tool
              </Button>
            </div>
          </div>

          {!status?.ready && (
            <div className="flex flex-wrap gap-1.5">
              <Button type="button" size="sm" variant="outline" onClick={() => navigateTo("settings")}>
                Mở Cài đặt AI
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => navigateTo("accounts")}>
                Quản lý tài khoản
              </Button>
            </div>
          )}
        </Card>

        {/* Tỷ lệ khung hình */}
        <Card className="grid gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13.5px] font-semibold">Tỷ lệ khung hình</span>
            <span className="text-xs text-muted-foreground">{activeAspectInfo.label} · {activeAspectInfo.hint}</span>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {ASPECTS.map((a) => {
              const active = aspectRatio === a.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    setAspectRatio(a.id);
                    if (autoAspect && modelRatio && modelRatio !== a.id) setAutoAspect(false);
                  }}
                  className={cn(
                    "cursor-pointer rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground shadow-xs"
                      : "border-input bg-card text-foreground hover:bg-muted",
                  )}
                >
                  {a.label}
                </button>
              );
            })}
          </div>

          <Checkbox
            checked={autoAspect}
            onChange={(e) => {
              const checked = e.target.checked;
              setAutoAspect(checked);
              if (checked && modelRatio) setAspectRatio(modelRatio);
            }}
          >
            <span className="text-xs">Tự động khớp tỷ lệ theo ảnh người mẫu</span>
          </Checkbox>
        </Card>

        <Button
          type="button"
          variant="default"
          className="h-10 w-full text-sm font-semibold"
          disabled={submitting || hasActive || !modelUrl || !outfitUrl || !status?.ready}
          onClick={() => runTryOn()}
        >
          {hasActive ? "Đang xử lý trên AI web…" : submitting ? "Đang gửi yêu cầu…" : "✦ Thay đổi trang phục"}
        </Button>
      </div>

      {/* Cột giữa: Kết quả & tiến trình */}
      <Card className="grid min-h-[540px] content-start gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="m-0 text-[14px] font-semibold">Kết quả &amp; tiến trình</h3>
            <Badge variant="default">Khung {activeJob?.aspectRatio || aspectRatio}</Badge>
            {activeJob?.provider && (
              <Badge variant="ok">{PROVIDER_NAME[activeJob.provider] ?? activeJob.provider}</Badge>
            )}
          </div>
          {activeJob?.status === "done" && activeJob.url && (
            <div className="flex items-center gap-1.5">
              <Button type="button" size="sm" variant="outline" onClick={() => setLightboxUrl(activeJob.url!)}>
                Xem lớn
              </Button>
              <a className={buttonVariants({ size: "sm", variant: "outline" })} href={activeJob.url} download>
                Tải về
              </a>
            </div>
          )}
        </div>

        {!activeJob && (
          <div className="grid min-h-[420px] place-items-center text-center">
            <div className="max-w-sm space-y-2 text-muted-foreground">
              <div className="text-3xl">👗</div>
              <div className="text-sm font-medium text-foreground">Chưa có kết quả thay trang phục</div>
              <p className="text-xs leading-relaxed">
                Chọn <strong>Ảnh người mẫu (#1)</strong> và <strong>Ảnh trang phục (#2)</strong> ở cột bên trái,
                sau đó bấm <strong>Thay đổi trang phục</strong>. Công cụ AI web (Muse, Gemini, ChatGPT) có thể đổi bất cứ lúc nào trong <strong>Cài đặt</strong>.
              </p>
            </div>
          </div>
        )}

        {activeJob && (activeJob.status === "queued" || activeJob.status === "running") && (
          <div className="grid min-h-[420px] content-center justify-items-center gap-4 py-8 text-center">
            <div className="flex items-center gap-3">
              <img src={activeJob.modelUrl} alt="Người mẫu" className="h-32 w-24 rounded-xl border object-cover shadow-xs" />
              <span className="text-lg font-semibold text-muted-foreground">+</span>
              <img src={activeJob.outfitUrl} alt="Trang phục" className="h-32 w-24 rounded-xl border object-cover shadow-xs" />
            </div>
            <div className="flex items-center gap-2 text-sm font-medium">
              <span className="inline-block size-3 animate-ping rounded-full bg-primary" />
              <span>Đang ghép trang phục bằng {PROVIDER_NAME[activeJob.provider || ""] ?? "AI web"}…</span>
            </div>
            <p className="max-w-md text-xs text-muted-foreground">
              Trình duyệt tự động đang gửi 2 ảnh tham chiếu lên {PROVIDER_NAME[activeJob.provider || ""] ?? "AI web"} và chờ ảnh kết quả. Thường mất khoảng 30–90 giây.
            </p>
          </div>
        )}

        {activeJob && activeJob.status === "error" && (
          <div className="grid gap-3 py-4">
            <Alert variant="error">
              <div className="font-semibold">Thay đổi trang phục thất bại</div>
              <div className="mt-1 text-xs">{activeJob.error || "Có lỗi xảy ra khi gọi AI web."}</div>
            </Alert>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="default"
                onClick={() => runTryOn({
                  modelUrl: activeJob.modelUrl,
                  outfitUrl: activeJob.outfitUrl,
                  aspectRatio: activeJob.aspectRatio,
                  note: activeJob.note,
                  customPrompt: activeJob.customPrompt,
                })}
              >
                Thử lại
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => navigateTo("settings")}>
                Đổi công cụ AI trong Cài đặt
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => deleteJob(activeJob.id)}>
                Xoá lượt lỗi
              </Button>
            </div>
          </div>
        )}

        {activeJob && activeJob.status === "done" && activeJob.url && (
          <div className="grid justify-items-center gap-3">
            <div className="relative flex w-full justify-center rounded-xl bg-muted/30 p-3">
              <img
                src={activeJob.url}
                alt="Kết quả thay trang phục"
                onClick={() => setLightboxUrl(activeJob.url!)}
                className="max-h-[540px] w-auto cursor-zoom-in rounded-xl object-contain shadow-md"
              />
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setLightboxUrl(activeJob.url!)}>
                Xem lớn
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={hasActive || submitting}
                onClick={() => runTryOn({
                  modelUrl: activeJob.modelUrl,
                  outfitUrl: activeJob.outfitUrl,
                  aspectRatio: activeJob.aspectRatio,
                  note: activeJob.note,
                  customPrompt: activeJob.customPrompt,
                })}
              >
                Tạo lại
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setModelImage(activeJob.url!);
                  toast("Đã đặt ảnh kết quả làm Người mẫu (#1)");
                }}
              >
                Dùng làm người mẫu
              </Button>
              <Button
                type="button"
                size="sm"
                variant="default"
                onClick={async () => {
                  try {
                    openComposerOnCalendar({ content: "", media: await urlsToMedia([activeJob.url!]) });
                  } catch (e) {
                    toast((e as Error).message);
                  }
                }}
              >
                Đăng bài với ảnh này
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => loadInputsFromJob(activeJob)}>
                Nạp lại ảnh gốc
              </Button>
            </div>

            <div className="flex w-full items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              <div className="flex items-center gap-2">
                <img src={activeJob.modelUrl} alt="" className="size-8 rounded object-cover" />
                <span>+</span>
                <img src={activeJob.outfitUrl} alt="" className="size-8 rounded object-cover" />
                <span className="line-clamp-1">{activeJob.note || "Giữ nguyên khuôn mặt & dáng người mẫu"}</span>
              </div>
              <span className="shrink-0">{relativeTime(activeJob.doneAt || activeJob.createdAt)}</span>
            </div>
          </div>
        )}
      </Card>

      {/* Cột phải: Lịch sử */}
      <Card className="grid max-h-[760px] content-start gap-2.5 overflow-hidden">
        <div className="flex items-center justify-between border-b pb-2">
          <h3 className="m-0 text-[13.5px] font-semibold">Lịch sử</h3>
          <span className="text-xs text-muted-foreground">{jobs.length} lượt</span>
        </div>

        <div className="grid max-h-[680px] gap-2 overflow-y-auto pr-0.5">
          {jobs.map((j) => {
            const isSelected = activeJob?.id === j.id;
            const thumb = j.status === "done" && j.url ? j.url : j.modelUrl;
            return (
              <div
                key={j.id}
                onClick={() => setSelectedId(j.id)}
                className={cn(
                  "group flex cursor-pointer items-start gap-2.5 rounded-xl border p-2 transition-colors",
                  isSelected ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50",
                )}
              >
                <div className="relative size-14 shrink-0 overflow-hidden rounded-lg bg-muted">
                  {thumb && <img src={thumb} alt="" className="size-full object-cover" />}
                  {(j.status === "running" || j.status === "queued") && (
                    <div className="absolute inset-0 grid place-items-center bg-background/60 text-[10px] font-semibold">
                      Đang tạo
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="line-clamp-1 text-xs font-semibold">
                    {j.note || j.customPrompt || "Thay đổi trang phục"}
                  </div>
                  <div className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                    {j.prompt}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    <Badge variant={j.status === "error" ? "error" : j.status === "done" ? "ok" : "default"}>
                      {j.status === "done" ? "Thay đồ" : j.status === "error" ? "Lỗi" : "Đang chạy"}
                    </Badge>
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {j.aspectRatio}
                    </span>
                    <span className="text-[10px] text-muted-foreground">{relativeTime(j.createdAt)}</span>
                  </div>
                </div>
                {j.status !== "running" && (
                  <button
                    type="button"
                    title="Xoá"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteJob(j.id);
                    }}
                    className="cursor-pointer rounded p-1 text-xs text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-destructive group-hover:opacity-100"
                  >
                    ✕
                  </button>
                )}
              </div>
            );
          })}
          {!jobs.length && (
            <div className="py-10 text-center text-xs text-muted-foreground">
              Chưa có lịch sử thay trang phục nào.
            </div>
          )}
        </div>
      </Card>

      {/* Dialog Thư viện ảnh */}
      <Dialog open={!!libraryFor} onClose={() => setLibraryFor(null)}>
        <div className="grid gap-3">
          <div className="flex items-center justify-between">
            <h3 className="m-0 text-base font-semibold">
              Chọn từ thư viện — {libraryFor === "model" ? "Người mẫu (#1)" : "Trang phục (#2)"}
            </h3>
            <Button type="button" size="sm" variant="ghost" onClick={() => setLibraryFor(null)}>
              Đóng
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              ["all", "Tất cả"],
              ["model", "Người mẫu"],
              ["outfit", "Trang phục"],
              ["result", "Kết quả thay đồ"],
              ["studio", "Ảnh Studio"],
            ].map(([k, label]) => (
              <Button
                key={k}
                type="button"
                size="sm"
                variant={libraryFilter === k ? "default" : "outline"}
                onClick={() => setLibraryFilter(k)}
              >
                {label}
              </Button>
            ))}
          </div>
          {filteredLibrary.length ? (
            <div className="grid max-h-[60vh] grid-cols-3 gap-2.5 overflow-y-auto sm:grid-cols-4">
              {filteredLibrary.map((it) => (
                <button
                  key={it.url}
                  type="button"
                  onClick={() => {
                    if (libraryFor === "model") setModelImage(it.url);
                    else if (libraryFor === "outfit") setOutfitUrl(it.url);
                    setLibraryFor(null);
                  }}
                  className="group grid cursor-pointer gap-1 overflow-hidden rounded-xl border bg-card p-1 text-left transition-colors hover:border-primary"
                >
                  <img src={it.url} alt={it.label} className="aspect-[3/4] w-full rounded-lg object-cover" />
                  <span className="truncate px-1 text-[11px] text-muted-foreground group-hover:text-foreground">
                    {it.label}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="py-10 text-center text-xs text-muted-foreground">
              Chưa có ảnh nào trong thư viện. Hãy tải ảnh lên trước.
            </div>
          )}
        </div>
      </Dialog>

      {/* Dialog xem ảnh lớn */}
      <Dialog open={!!lightboxUrl} onClose={() => setLightboxUrl("")} className="w-[min(94vw,860px)]">
        <div className="grid gap-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">Xem ảnh kết quả</span>
            <div className="flex gap-2">
              {lightboxUrl && (
                <a className={buttonVariants({ size: "sm", variant: "default" })} href={lightboxUrl} download>
                  Tải về
                </a>
              )}
              <Button type="button" size="sm" variant="ghost" onClick={() => setLightboxUrl("")}>
                Đóng
              </Button>
            </div>
          </div>
          {lightboxUrl && (
            <div className="flex justify-center rounded-xl bg-muted/40 p-2">
              <img src={lightboxUrl} alt="Xem lớn" className="max-h-[76vh] w-auto rounded-lg object-contain" />
            </div>
          )}
        </div>
      </Dialog>
    </div>
  );
}

function ImageSlot({
  label,
  badge,
  url,
  uploading,
  onUpload,
  onOpenLibrary,
  onClear,
}: {
  label: string;
  badge: string;
  url: string;
  uploading: boolean;
  onUpload: (file: File | undefined) => void;
  onOpenLibrary: () => void;
  onClear: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="grid gap-1.5 rounded-xl border bg-muted/20 p-2">
      <div className="flex items-center justify-between gap-1">
        <span className="truncate text-xs font-medium">{label}</span>
        <span className="rounded-full bg-foreground px-1.5 py-0.5 text-[10px] font-semibold text-background">
          {badge}
        </span>
      </div>

      <div
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          onUpload(e.dataTransfer.files?.[0]);
        }}
        className={cn(
          "relative grid aspect-[3/4] cursor-pointer place-items-center overflow-hidden rounded-lg border border-dashed bg-card transition-colors hover:border-primary",
          url && "border-solid",
        )}
      >
        {url ? (
          <img src={url} alt={label} className="size-full object-cover" />
        ) : (
          <div className="px-2 text-center text-[11px] text-muted-foreground">
            {uploading ? "Đang tải lên…" : "Bấm hoặc kéo thả ảnh"}
          </div>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            onUpload(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>

      <div className="flex items-center gap-1">
        <Button type="button" size="sm" variant="outline" className="h-7 flex-1 px-2 text-[11px]" onClick={onOpenLibrary}>
          Thư viện
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-[11px] text-destructive hover:text-destructive"
          disabled={!url}
          onClick={onClear}
          title="Xoá ảnh"
        >
          🗑
        </Button>
      </div>
    </div>
  );
}
