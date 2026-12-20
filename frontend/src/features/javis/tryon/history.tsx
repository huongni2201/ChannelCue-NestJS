import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Icon } from "@/shared/ui/icons";
import { cn } from "@/shared/lib/utils";
import type { TryOnJob } from "./api";
import { relativeTime } from "./model";

interface Props {
  jobs: TryOnJob[];
  activeJob: TryOnJob | null;
  setSelectedId: (id: string) => void;
  deleteJob: (id: string) => void;
}

export function JobHistory({ jobs, activeJob, setSelectedId, deleteJob }: Props) {
  return (
    <Card className="grid max-h-[760px] content-start gap-2.5 overflow-hidden lg:col-span-2 xl:col-span-1">
      <div className="flex items-center justify-between border-b pb-2.5">
        <h3 className="m-0 flex items-center gap-1.5 text-[13px] font-semibold">
          <Icon name="history" size={15} className="text-muted-foreground" /> Lịch sử
        </h3>
        <span className="text-xs text-muted-foreground">{jobs.length} lượt</span>
      </div>

      <div className="grid max-h-[680px] gap-2 overflow-y-auto pr-0.5">
        {jobs.map((j) => {
          const isSelected = activeJob?.id === j.id;
          const thumb = j.status === "done" && j.url ? j.url : j.modelUrl;
          return (
            <div
              key={j.id}
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              onClick={() => setSelectedId(j.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setSelectedId(j.id);
                }
              }}
              className={cn(
                "group flex cursor-pointer items-start gap-2.5 rounded-xl border p-2 transition-colors",
                isSelected ? "border-primary bg-primary-soft/50 ring-1 ring-primary" : "border-border hover:bg-muted/50",
              )}
            >
              <div className="relative size-14 shrink-0 overflow-hidden rounded-lg bg-muted">
                {thumb && <img src={thumb} alt="" className="size-full object-cover" />}
                {(j.status === "running" || j.status === "queued") && (
                  <div className="absolute inset-0 grid place-items-center bg-background/70 text-[10px] font-semibold">
                    Đang tạo
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="line-clamp-1 text-xs font-semibold">
                  {j.note || j.customPrompt || "Thay đổi trang phục"}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  <Badge variant={j.status === "error" ? "error" : j.status === "done" ? "ok" : "info"}>
                    {j.status === "done" ? "Hoàn tất" : j.status === "error" ? "Lỗi" : "Đang chạy"}
                  </Badge>
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                    {j.aspectRatio}
                  </span>
                </div>
                <div className="mt-1 text-[10px] text-muted-foreground">{relativeTime(j.createdAt)}</div>
              </div>
              {j.status !== "running" && (
                <button
                  type="button"
                  title="Xoá"
                  aria-label="Xoá mục lịch sử"
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteJob(j.id);
                  }}
                  className="cursor-pointer rounded-md p-1.5 text-muted-foreground opacity-60 transition-opacity hover:bg-destructive-soft hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
                >
                  <Icon name="trash" size={14} />
                </button>
              )}
            </div>
          );
        })}
        {!jobs.length && (
          <div className="grid justify-items-center gap-2 py-8 text-center text-xs text-muted-foreground">
            <span className="grid size-10 place-items-center rounded-xl bg-muted">
              <Icon name="history" size={18} />
            </span>
            Chưa có lịch sử thay trang phục nào.
          </div>
        )}
      </div>
    </Card>
  );
}
