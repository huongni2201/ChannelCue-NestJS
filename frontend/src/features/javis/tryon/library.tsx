import { useState } from "react";
import { Button } from "@/shared/ui/button";
import { Dialog } from "@/shared/ui/dialog";
import { Icon } from "@/shared/ui/icons";
import { useRemote } from "@/shared/lib/use-remote";
import { readLibrary } from "./api";

interface Props {
  libraryFor: "model" | "outfit";
  onPick: (url: string) => void;
  onClose: () => void;
}

export function ImageLibrary({ libraryFor, onPick, onClose }: Props) {
  const { data: items = [], error, loading, reload } = useRemote(readLibrary);
  const [libraryFilter, setLibraryFilter] = useState<string>("all");
  const filteredLibrary = libraryFilter === "all" ? items : items.filter(item => item.kind === libraryFilter);
  return (
    <Dialog open onClose={onClose} label="Thư viện">
      <div className="grid gap-3">
        <div className="flex items-center justify-between">
          <h3 className="m-0 text-base font-semibold">
            Chọn từ thư viện — {libraryFor === "model" ? "Người mẫu (#1)" : "Trang phục (#2)"}
          </h3>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            <Icon name="close" size={14} /> Đóng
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
              aria-pressed={libraryFilter === k}
              onClick={() => setLibraryFilter(k)}
            >
              {label}
            </Button>
          ))}
        </div>
        {loading ? <p role="status">Đang tải ảnh…</p> : error ? (
          <div role="alert">{error} <Button onClick={() => void reload()}>Thử lại</Button></div>
        ) : filteredLibrary.length ? (
          <div className="grid max-h-[60vh] grid-cols-3 gap-2.5 overflow-y-auto sm:grid-cols-4">
            {filteredLibrary.map((it) => (
              <button
                key={it.url}
                type="button"
                onClick={() => onPick(it.url)}
                className="group grid cursor-pointer gap-1 overflow-hidden rounded-xl border bg-card p-1 text-left transition-colors hover:border-primary"
              >
                <img loading="lazy" src={it.url} alt={it.label} className="aspect-[3/4] w-full rounded-lg object-cover" />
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
  );
}
