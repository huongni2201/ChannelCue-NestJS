import { useRef, useState } from "react";
import { Button } from "@/shared/ui/button";
import { Icon } from "@/shared/ui/icons";
import { cn } from "@/shared/lib/utils";

export function ImageSlot({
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
  const [over, setOver] = useState(false);
  const pick = () => inputRef.current?.click();
  return (
    <div className="grid min-w-0 gap-1.5 rounded-xl border bg-muted/20 p-2">
      <div className="flex items-center justify-between gap-1">
        <span className="truncate text-xs font-medium">{label}</span>
        <span className="rounded-full bg-foreground px-1.5 py-0.5 text-[10px] font-semibold text-background">{badge}</span>
      </div>

      <div
        role="button"
        tabIndex={0}
        aria-label={url ? `Đổi ảnh ${label}` : `Tải ảnh ${label}`}
        onClick={pick}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            pick();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          onUpload(e.dataTransfer.files?.[0]);
        }}
        className={cn(
          "relative grid aspect-[3/4] cursor-pointer place-items-center overflow-hidden rounded-lg border border-dashed bg-card transition-colors hover:border-primary hover:bg-primary-soft/40",
          url && "border-solid",
          over && "border-primary bg-primary-soft/60",
        )}
      >
        {url ? (
          <img src={url} alt={label} className="size-full object-cover" />
        ) : (
          <div className="grid justify-items-center gap-1.5 px-2 text-center text-[11px] text-muted-foreground">
            <span className="grid size-9 place-items-center rounded-full bg-muted text-foreground/70">
              <Icon name={uploading ? "refresh" : "upload"} size={16} className={uploading ? "animate-spin motion-reduce:animate-none" : undefined} />
            </span>
            <span className="font-medium text-foreground">{uploading ? "Đang tải lên…" : "Tải ảnh lên"}</span>
            {!uploading && <span>hoặc kéo thả vào đây</span>}
          </div>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            onUpload(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>

      <div className="flex items-center gap-1">
        <Button type="button" size="sm" variant="outline" className="h-8 flex-1 px-2 text-xs" onClick={onOpenLibrary}>
          <Icon name="image" size={13} /> Thư viện
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-8 px-2 text-destructive hover:bg-destructive-soft hover:text-destructive"
          disabled={!url}
          onClick={onClear}
          title="Xoá ảnh"
          aria-label={`Xoá ảnh ${label}`}
        >
          <Icon name="trash" size={14} />
        </Button>
      </div>
    </div>
  );
}
