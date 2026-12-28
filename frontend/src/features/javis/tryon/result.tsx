import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button, buttonVariants } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Icon } from "@/shared/ui/icons";
import { toast } from "@/shared/ui/toast";
import { openComposerOnCalendar, urlsToMedia } from "@/features/planner/open-composer";
import { navigateTo } from "@/dashboard/navigation";
import { PROVIDER_NAME, relativeTime } from "./model";
import type { TryOnJob } from "./api";

interface Props {
  activeJob: TryOnJob | null;
  aspectRatio: string;
  busy: boolean;
  runTryOn: (job: TryOnJob) => void;
  deleteJob: (id: string) => void;
  setModelImage: (url: string) => void;
  setLightboxUrl: (url: string) => void;
  loadInputsFromJob: (job: TryOnJob) => void;
}

export function JobResult({ activeJob, aspectRatio, busy, runTryOn, deleteJob, setModelImage, setLightboxUrl, loadInputsFromJob }: Props) {
  return (
    <Card className="grid min-h-[540px] content-start gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="m-0 text-sm font-semibold">Kết quả &amp; tiến trình</h3>
          <Badge>Khung {activeJob?.aspectRatio || aspectRatio}</Badge>
          {activeJob?.provider && <Badge variant="ok">{PROVIDER_NAME[activeJob.provider] ?? activeJob.provider}</Badge>}
        </div>
      </div>

      {!activeJob && (
        <div className="grid min-h-[420px] place-items-center px-2 text-center">
          <div className="grid max-w-md justify-items-center gap-4">
            <span className="grid size-16 place-items-center rounded-2xl bg-primary-soft text-primary">
              <Icon name="try-on" size={30} />
            </span>
            <div>
              <div className="text-[15px] font-semibold">Chưa có kết quả thay trang phục</div>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Cấu hình AI trong Thiết lập › Cài đặt để ghép trang phục lên người mẫu.
              </p>
            </div>
            <ol className="m-0 grid w-full list-none gap-2 p-0 text-left text-xs sm:grid-cols-3">
              {[
                ["Chọn ảnh", "Người mẫu (#1) và trang phục (#2)"],
                ["Chọn AI & khung", "Tài khoản AI và tỷ lệ ảnh"],
                ["Bấm Thay đổi", "Chờ khoảng 30–90 giây"],
              ].map(([t, d], i) => (
                <li key={t} className="rounded-lg border bg-muted/30 p-2.5">
                  <span className="mb-1.5 grid size-5 place-items-center rounded-full bg-primary-soft text-[11px] font-bold text-accent">
                    {i + 1}
                  </span>
                  <div className="font-medium">{t}</div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">{d}</div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}

      {activeJob && (activeJob.status === "queued" || activeJob.status === "running") && (
        <div className="grid min-h-[420px] content-center justify-items-center gap-5 py-8 text-center" role="status" aria-live="polite">
          <div className="flex items-center gap-3">
            <img src={activeJob.modelUrl} alt="Người mẫu" className="h-36 w-28 rounded-xl border object-cover shadow-sm" />
            <span className="grid size-8 place-items-center rounded-full bg-primary-soft text-accent">
              <Icon name="plus" size={16} />
            </span>
            <img src={activeJob.outfitUrl} alt="Trang phục" className="h-36 w-28 rounded-xl border object-cover shadow-sm" />
          </div>
          <div className="grid w-full max-w-xs gap-2">
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full w-1/2 animate-pulse rounded-full bg-primary motion-reduce:animate-none" />
            </div>
            <div className="text-sm font-medium">
              Đang ghép trang phục bằng {PROVIDER_NAME[activeJob.provider || ""] ?? "AI web"}…
            </div>
          </div>
          <p className="max-w-md text-xs text-muted-foreground">
            {activeJob.provider === "agy" || activeJob.provider === "codex" ? `${activeJob.provider} trên máy đang ghép 2 ảnh tham chiếu` : `Trình duyệt tự động đang gửi 2 ảnh tham chiếu lên ${PROVIDER_NAME[activeJob.provider || ""] ?? "AI web"}`} và chờ ảnh kết quả. Thường mất khoảng 30–90 giây.
          </p>
        </div>
      )}

      {activeJob && activeJob.status === "error" && (
        <div className="grid gap-3 py-4">
          <Alert variant="error">
            <div className="font-semibold">Thay đổi trang phục thất bại</div>
            <div className="mt-1 text-xs">{activeJob.error || "Có lỗi xảy ra khi gọi AI."}</div>
          </Alert>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="default"
              disabled={busy}
              onClick={() => runTryOn(activeJob)}
            >
              <Icon name="refresh" size={14} /> Thử lại
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => navigateTo("settings")}>
              Đổi công cụ AI trong Cài đặt
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => deleteJob(activeJob.id)}>
              <Icon name="trash" size={14} /> Xoá lượt lỗi
            </Button>
          </div>
        </div>
      )}

      {activeJob && activeJob.status === "done" && activeJob.url && (
        <div className="grid justify-items-center gap-3.5">
          <div className="flex w-full justify-center rounded-xl bg-muted/40 p-3">
            <img
              src={activeJob.url}
              alt="Kết quả thay trang phục"
              onClick={() => setLightboxUrl(activeJob.url!)}
              className="max-h-[560px] w-auto max-w-full cursor-zoom-in rounded-lg object-contain shadow-md"
            />
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setLightboxUrl(activeJob.url!)}>
              <Icon name="expand" size={14} /> Xem lớn
            </Button>
            <a className={buttonVariants({ size: "sm", variant: "outline" })} href={activeJob.url} download>
              <Icon name="download" size={14} /> Tải về
            </a>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => runTryOn(activeJob)}
            >
              <Icon name="refresh" size={14} /> Tạo lại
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
              <Icon name="users" size={14} /> Dùng làm người mẫu
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => loadInputsFromJob(activeJob)}>
              <Icon name="history" size={14} /> Nạp lại ảnh gốc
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
              <Icon name="post" size={14} /> Đăng bài với ảnh này
            </Button>
          </div>

          <div className="flex w-full items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            <div className="flex min-w-0 items-center gap-2">
              <img src={activeJob.modelUrl} alt="" className="size-8 shrink-0 rounded object-cover" />
              <Icon name="plus" size={12} className="shrink-0" />
              <img src={activeJob.outfitUrl} alt="" className="size-8 shrink-0 rounded object-cover" />
              <span className="line-clamp-1">{activeJob.note || "Giữ nguyên khuôn mặt & dáng người mẫu"}</span>
            </div>
            <span className="shrink-0">{relativeTime(activeJob.doneAt || activeJob.createdAt)}</span>
          </div>
        </div>
      )}
    </Card>
  );
}
