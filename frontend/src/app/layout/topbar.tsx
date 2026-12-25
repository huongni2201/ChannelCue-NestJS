import { toast } from "@/shared/ui/toast";
import { Button } from "@/shared/ui/button";
import { Icon } from "@/shared/ui/icons";
import type { CareMode } from "@/dashboard/types";
import { cn } from "@/shared/lib/utils";
import { hubOf, tabOf, viewsOf, keysOf, TITLES } from "@shared/nav";

const CARE: [CareMode, string, string][] = [
  ["manual", "Tự tay", "Bạn tự trả lời và đăng. AI không soạn sẵn, không gửi gì."],
  ["review", "AI soạn, tôi duyệt", "AI soạn sẵn câu trả lời, bài, tin chăm khách. Không gì được gửi khi bạn chưa bấm Duyệt."],
  ["automatic", "AI tự làm", "AI tự trả lời và gửi trong giới hạn mỗi ngày ở Trợ lý AI. Bạn vẫn xem lại được ở Nhật ký."],
];

interface Props {
  activeKey: string;
  badges: Record<string, number>;
  care: { error?: string; reload: () => Promise<void>; saving: boolean; mode?: CareMode; setMode: (m: CareMode) => Promise<string> };
  queued: number;
  paused: boolean;
  onTogglePause: () => void;
  go: (key: string) => void;
  onCompose: () => void;
  onRefresh: () => void;
}

export function Topbar({ activeKey, badges, care, queued, paused, onTogglePause, go, onCompose, onRefresh }: Props) {
  const hub = hubOf(activeKey);
  const tab = tabOf(activeKey);
  const views = tab?.views ? viewsOf(tab) : [];
  const badge = (n: number) => (n > 0 ? <span className="min-w-5 rounded-full bg-primary px-1.5 text-center text-[11px] font-semibold leading-5 text-primary-foreground">{n}</span> : null);

  const pick = async (mode: CareMode, hint: string) => {
    if (mode === care.mode) return;
    try { const label = await care.setMode(mode); toast(`Đã chuyển sang "${label}". ${hint}`); } catch (e) { toast((e as Error).message); }
  };

  return (
    <header className="shrink-0 border-b border-border/90 bg-card/85 px-5 pt-3.5 backdrop-blur-md md:px-7">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="mr-auto min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{hub.name}</div>
          <h1 className="truncate text-[19px] font-bold tracking-tight text-foreground">{TITLES[activeKey] ?? activeKey}</h1>
        </div>
        <div className="flex items-center gap-2 max-md:order-last max-md:w-full max-md:overflow-x-auto">
          <span className="text-xs font-medium text-muted-foreground max-xl:hidden">Chế độ</span>
          {care.error && <button type="button" className="text-xs text-destructive underline" onClick={() => void care.reload()}>Tải lại chế độ</button>}
          <div role="radiogroup" aria-label="Chế độ chăm sóc" className="inline-flex gap-0.5 rounded-[10px] border border-border/70 bg-muted p-[3px]">
            {CARE.map(([mode, label, hint]) => (
              <button
                key={mode}
                role="radio"
                disabled={care.saving}
                aria-checked={mode === care.mode}
                title={hint}
                onClick={() => pick(mode, hint)}
                className={cn(
                  "min-h-7 cursor-pointer whitespace-nowrap rounded-md px-3 text-xs font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground",
                  mode === care.mode && (mode === "automatic" ? "bg-primary font-semibold text-primary-foreground shadow-xs hover:text-primary-foreground" : "bg-card font-semibold text-foreground shadow-xs"),
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <span className={cn("hidden md:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium", queued ? "border-warning-border bg-warning-soft text-warning" : "border-border bg-muted-soft text-muted-foreground")}>
          <span className={cn("size-1.5 rounded-full", queued ? "bg-warning" : "bg-success")} aria-hidden="true" />
          {queued ? `${queued} việc đang chờ` : "Cục bộ"}
        </span>
        <Button variant="destructive" size="sm" aria-pressed={paused} onClick={onTogglePause} title={paused ? "Cho phép app tự chạy lại" : "Ngừng mọi việc app tự làm trên trình duyệt: quét, đăng, bình luận, nhắn tin"}
          className={paused ? "border-destructive bg-destructive-soft font-semibold" : undefined}>
          {paused ? "Đang dừng khẩn cấp · Bật lại" : "Dừng khẩn cấp"}
        </Button>
        <Button variant="ghost" size="sm" onClick={onRefresh} aria-label="Làm mới dữ liệu" title="Làm mới">
          <Icon name="refresh" size={15} /><span className="max-sm:hidden">Làm mới</span>
        </Button>
        {["today", "post"].includes(hub.id) && <Button variant="default" size="sm" onClick={onCompose}>
          <Icon name="plus" size={15} />Tạo bài
        </Button>}
      </div>

      {hub.tabs.length > 1 && (
        <div role="tablist" aria-label={hub.name} className="-mb-px hidden gap-1 overflow-x-auto md:flex">
          {hub.tabs.map((t) => {
            const on = t === tab;
            const n = keysOf(t).reduce((s, k) => s + (badges[k] ?? 0), 0);
            return (
              <button
                key={t.key}
                role="tab"
                aria-selected={on}
                onClick={() => go(t.key)}
                className={cn(
                  "inline-flex min-h-10 cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent px-3 text-[13px] font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground",
                  on && "border-primary font-semibold text-accent hover:text-accent",
                )}
              >
                {t.label}{badge(n)}
              </button>
            );
          })}
        </div>
      )}

      {views.length > 0 && (
        <div className="hidden flex-wrap gap-1.5 border-t md:flex border-border/70 py-2.5">
          {views.map(([key, label]) => (
            <button
              key={key}
              onClick={() => go(key)}
              aria-pressed={key === activeKey}
              className={cn(
                "inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3 text-[13px] font-medium text-muted-foreground transition-colors duration-150 hover:bg-muted-soft hover:text-foreground",
                key === activeKey && "border-primary/60 bg-primary-soft font-semibold text-accent hover:bg-primary-soft hover:text-accent",
              )}
            >
              {label}{badge(badges[key] ?? 0)}
            </button>
          ))}
        </div>
      )}
    </header>
  );
}
