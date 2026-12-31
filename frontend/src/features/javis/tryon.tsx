import { useEffect, useRef, useState } from "react";
import { RESOLUTIONS, type Resolution } from "../../../../shared/video-script";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button, buttonVariants } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Dialog } from "@/shared/ui/dialog";
import { Icon } from "@/shared/ui/icons";
import { Checkbox, Input, Select, Textarea } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { cn } from "@/shared/lib/utils";
import { useRemote } from "@/shared/lib/use-remote";
import { readJobs, createJob, removeJob, uploadImageFile, type TryOnJob } from "./tryon/api";
import { ASPECTS, PROVIDER_NAME, closestAspect } from "./tryon/model";
import { JobHistory } from "./tryon/history";
import { JobResult } from "./tryon/result";
import { ImageLibrary } from "./tryon/library";
import { ImageSlot } from "./tryon/image-slot";

const isActive = (job: TryOnJob) => job.status === "running" || job.status === "queued";

// A library selection, clear or newer upload wins even if an earlier upload finishes last.
function useImageInput() {
  const [url, setUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const version = useRef(0);
  const select = (next: string) => {
    version.current++;
    setUploading(false);
    setUrl(next);
  };
  const upload = async (file?: File) => {
    if (!file) return;
    const request = ++version.current;
    setUploading(true);
    try {
      const next = await uploadImageFile(file);
      if (version.current === request) setUrl(next);
    } catch (cause) {
      if (version.current === request) toast(cause instanceof Error ? cause.message : "Không tải được ảnh");
    } finally {
      if (version.current === request) setUploading(false);
    }
  };
  return { url, select, uploading, upload };
}

export function TryOnTab() {
  const { data, reload: load, error, loading } = useRemote(readJobs, value => value?.jobs.some(isActive) ? 5000 : undefined);
  const { jobs = [], status, defaultPrompt = "" } = data ?? {};
  const hasActive = jobs.some(isActive);
  const [selectedId, setSelectedId] = useState<string>("");

  const model = useImageInput();
  const outfit = useImageInput();
  const { url: modelUrl, select: setModelImage } = model;
  const { url: outfitUrl, select: setOutfitUrl } = outfit;
  const [modelRatio, setModelRatio] = useState("");
  const [note, setNote] = useState("");
  const [showCustomPrompt, setShowCustomPrompt] = useState(false);
  const [customPrompt, setCustomPrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState("9:16");
  const [autoAspect, setAutoAspect] = useState(true);
  const [resolution, setResolution] = useState<Resolution>(1080);
  const uploading = model.uploading || outfit.uploading;
  const [submitting, setSubmitting] = useState(false);

  const [libraryFor, setLibraryFor] = useState<"model" | "outfit" | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string>("");
  const activeJob = jobs.find(job => job.id === selectedId) ?? jobs[0] ?? null;

  useEffect(() => {
    setModelRatio("");
    if (!modelUrl) return;
    const image = new Image();
    image.onload = () => {
      const matched = closestAspect(image.naturalWidth, image.naturalHeight);
      setModelRatio(matched);
      if (autoAspect) setAspectRatio(matched);
    };
    image.src = modelUrl;
    return () => { image.onload = null; };
  }, [modelUrl, autoAspect]);

  const swapImages = () => {
    const prevModel = modelUrl;
    const prevOutfit = outfitUrl;
    setOutfitUrl(prevModel);
    setModelImage(prevOutfit);
  };

  const runTryOn = async (override?: TryOnJob) => {
    if (submitting || hasActive || loading || error) return;
    const mUrl = override?.modelUrl ?? modelUrl;
    const oUrl = override?.outfitUrl ?? outfitUrl;
    if (!mUrl || !oUrl) {
      toast("Hãy chọn đủ ảnh người mẫu và ảnh trang phục");
      return;
    }
    setSubmitting(true);
    try {
      const job = await createJob({
        modelUrl: mUrl,
        outfitUrl: oUrl,
        aspectRatio: override?.aspectRatio ?? aspectRatio,
        autoAspect: override?.autoAspect ?? autoAspect,
        resolution: override ? override.resolution : resolution,
        note: override?.note ?? note,
        customPrompt: override?.customPrompt ?? (showCustomPrompt ? customPrompt : ""),
      });
      setSelectedId(job.id);
      toast("Đang thay đổi trang phục bằng AI…");
      await load();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const deleteJob = async (jobId: string) => {
    if (!confirm("Xoá lượt này khỏi lịch sử?")) return;
    try {
      await removeJob(jobId);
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
    setAutoAspect(job.autoAspect);
    if (job.resolution) setResolution(job.resolution);
    setShowCustomPrompt(!!job.customPrompt);
    setCustomPrompt(job.customPrompt || "");
    toast("Đã nạp lại ảnh mẫu và trang phục");
  };

  const activeAspectInfo = ASPECTS.find((a) => a.id === aspectRatio) ?? ASPECTS[2];
  const providerTitle = status?.provider ? (PROVIDER_NAME[status.provider] ?? status.providerLabel) : "AI thử trang phục";

  const missing = [
    !modelUrl && "ảnh người mẫu",
    !outfitUrl && "ảnh trang phục",
    !status?.ready && providerTitle,
  ].filter(Boolean) as string[];
  const canRun = !loading && !error && !uploading && !submitting && !hasActive && missing.length === 0;

  return (
    <div className="grid items-start gap-4 px-5 pb-8 pt-5 md:px-7 lg:grid-cols-[340px_minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)_300px]">
      {/* Cột trái: thiết lập đầu vào */}
      <div className="grid min-w-0 gap-3.5">
        {error && <Alert variant="error">{error} <Button onClick={() => void load()}>Thử lại</Button></Alert>}
        <Card className="grid grid-cols-[minmax(0,1fr)] gap-3.5">
          <StepHeader n={1} title="Ảnh đầu vào" hint="Giữ nguyên khuôn mặt & dáng người mẫu" />

          <div className="relative grid grid-cols-2 gap-2.5">
            <ImageSlot
              label="Người mẫu"
              badge={modelRatio ? `#1 · ${modelRatio}` : "#1"}
              url={modelUrl}
              uploading={model.uploading}
              onUpload={model.upload}
              onOpenLibrary={() => setLibraryFor("model")}
              onClear={() => setModelImage("")}
            />
            <ImageSlot
              label="Trang phục"
              badge="#2"
              url={outfitUrl}
              uploading={outfit.uploading}
              onUpload={outfit.upload}
              onOpenLibrary={() => setLibraryFor("outfit")}
              onClear={() => setOutfitUrl("")}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={swapImages}
              title="Đổi vị trí người mẫu và trang phục"
              aria-label="Đổi vị trí người mẫu và trang phục"
              className="absolute left-1/2 top-[42%] z-10 grid size-8 -translate-x-1/2 -translate-y-1/2 cursor-pointer place-items-center rounded-full border bg-card text-muted-foreground transition-colors hover:border-primary hover:bg-primary-soft hover:text-accent"
            >
              <Icon name="swap" size={14} />
            </button>
          </div>

          <label className="grid gap-1">
            <span className="flex items-center justify-between text-xs">
              <span className="font-medium">Ghi chú thêm</span>
              <span className="text-muted-foreground">Tuỳ chọn</span>
            </span>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="VD: Giữ nguyên giày trắng"
            />
          </label>

          <div className="grid gap-2 rounded-lg border bg-muted/30 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-medium">Prompt tuỳ chỉnh</div>
                <div className="truncate text-[11px] text-muted-foreground">
                  {showCustomPrompt ? "Đang dùng prompt riêng" : "Đang dùng prompt mặc định"}
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant={showCustomPrompt ? "default" : "outline"}
                aria-pressed={showCustomPrompt}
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
                  <Button type="button" size="sm" variant="ghost" onClick={() => setCustomPrompt(defaultPrompt)}>
                    Đặt lại mặc định
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>

        {/* Công cụ tạo ảnh */}
        <Card className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <StepHeader
            n={2}
            title="Công cụ tạo ảnh"
            aside={<Badge variant={status?.ready ? "ok" : "warn"}>{providerTitle}</Badge>}
          />

          <div className="flex items-center gap-2.5 rounded-lg border bg-muted/30 p-2.5">
            <span
              className={cn(
                "grid size-9 shrink-0 place-items-center rounded-lg",
                status?.ready ? "bg-primary-soft text-primary" : "bg-warning-soft text-warning",
              )}
            >
              <Icon name={status?.ready ? "check" : "ai"} size={16} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-semibold">
                {status?.ready ? "Sẵn sàng" : status?.problem || "Kiểm tra cấu hình AI"}
              </div>
              <div className="text-xs text-muted-foreground">
                {status?.provider === "agy" ? "Đăng nhập bằng agy login trước khi ghép ảnh." : status?.provider === "codex" ? "Đăng nhập bằng codex login trước khi ghép ảnh." : "Đổi nhà cung cấp ở Thiết lập › Cài đặt."}
              </div>
            </div>
          </div>
        </Card>

        {/* Tỷ lệ khung hình */}
        <Card className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <StepHeader
            n={3}
            title="Tỷ lệ khung hình"
            aside={<span className="text-xs text-muted-foreground">{activeAspectInfo.hint}</span>}
          />

          <div className="grid grid-cols-4 gap-1.5">
            {ASPECTS.map((a) => {
              const active = aspectRatio === a.id;
              const w = a.ratio >= 1 ? 20 : Math.round(20 * a.ratio);
              const h = a.ratio >= 1 ? Math.round(20 / a.ratio) : 20;
              return (
                <button
                  key={a.id}
                  type="button"
                  aria-pressed={active}
                  title={a.hint}
                  onClick={() => {
                    setAspectRatio(a.id);
                    if (autoAspect && modelRatio && modelRatio !== a.id) setAutoAspect(false);
                  }}
                  className={cn(
                    "flex cursor-pointer flex-col items-center gap-1 rounded-lg border px-1 py-2 text-xs font-medium transition-colors",
                    active
                      ? "border-primary bg-primary-soft text-accent ring-1 ring-primary"
                      : "border-input bg-card text-foreground hover:bg-muted",
                  )}
                >
                  <span className="grid size-5 place-items-center">
                    <span
                      className={cn("rounded-[3px] border-[1.5px]", active ? "border-primary" : "border-muted-foreground/60")}
                      style={{ width: w, height: h }}
                    />
                  </span>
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

          <label className="grid gap-1">
            <span className="text-xs font-medium">Độ phân giải</span>
            <Select value={resolution} onChange={(e) => setResolution(Number(e.target.value) as Resolution)}>
              {RESOLUTIONS.map((r) => <option key={r} value={r}>{r === 1440 ? "2K (1440p)" : `${r}p`}</option>)}
            </Select>
          </label>
        </Card>

        <div className="grid gap-1.5">
          <Button
            type="button"
            variant="default"
            className="h-11 w-full"
            disabled={!canRun}
            onClick={() => runTryOn()}
          >
            <Icon name="ai" size={16} />
            {hasActive ? "Đang xử lý…" : submitting ? "Đang gửi yêu cầu…" : "Thay đổi trang phục"}
          </Button>
          {!hasActive && !submitting && missing.length > 0 && (
            <p className="text-center text-[11px] text-muted-foreground">Còn thiếu: {missing.join(", ")}</p>
          )}
        </div>
      </div>

      <JobResult activeJob={activeJob} aspectRatio={aspectRatio} busy={hasActive || submitting || loading || !!error}
        runTryOn={runTryOn} deleteJob={deleteJob} setModelImage={setModelImage}
        setLightboxUrl={setLightboxUrl} loadInputsFromJob={loadInputsFromJob} />
      <JobHistory jobs={jobs} activeJob={activeJob} setSelectedId={setSelectedId} deleteJob={deleteJob} />
      {libraryFor && <ImageLibrary libraryFor={libraryFor} onClose={() => setLibraryFor(null)} onPick={url => {
        if (libraryFor === "model") setModelImage(url);
        else setOutfitUrl(url);
        setLibraryFor(null);
      }} />}

      {/* Dialog xem ảnh lớn */}
      <Dialog open={!!lightboxUrl} onClose={() => setLightboxUrl("")} label="Xem ảnh lớn" className="w-[min(94vw,860px)]">
        <div className="grid gap-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">Xem ảnh kết quả</span>
            <div className="flex gap-2">
              {lightboxUrl && (
                <a className={buttonVariants({ size: "sm", variant: "default" })} href={lightboxUrl} download>
                  <Icon name="download" size={14} /> Tải về
                </a>
              )}
              <Button type="button" size="sm" variant="ghost" onClick={() => setLightboxUrl("")}>
                <Icon name="close" size={14} /> Đóng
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

function StepHeader({ n, title, hint, aside }: { n: number; title: string; hint?: string; aside?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-bold text-accent">{n}</span>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-semibold leading-6">{title}</div>
        {hint && <p className="m-0 text-xs text-muted-foreground">{hint}</p>}
      </div>
      {aside && <div className="shrink-0 leading-6">{aside}</div>}
    </div>
  );
}
