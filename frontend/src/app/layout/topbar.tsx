import { toast } from "@/shared/ui/toast";
import { Button } from "@/shared/ui/button";
import { Icon } from "@/shared/ui/icons";
import { Select } from "@/shared/ui/input";
import { useFields } from "@/dashboard/field-context";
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
  const { fields, current, select } = useFields();
  const hub = hubOf(activeKey);
  const tab = tabOf(activeKey);
  const views = tab?.views ? viewsOf(tab) : [];
  const badge = (n: number) => (n > 0 ? <span className="min-w-5 rounded-full bg-primary px-1.5 text-center text-[11px] font-semibold leading-5 text-primary-foreground">{n}</span> : null);

  const pick = async (mode: CareMode, hint: string) => {
    if (mode === care.mode) return;
    try { const label = await care.setMode(mode); toast(`Đã chuyển sang "${label}". ${hint}`); } catch (e) { toast((e as Error).message); }
  };

  return (
    <header className={cn("shrink-0 border-b border-border bg-card px-5 pt-3 md:px-7", activeKey === "video-studio" && "border-b-0")}>{/* Dựng video tự có thanh tab ngay bên dưới. */}
      <div className="mb-2 flex flex-wrap items-center gap-2 md:gap-3">
        <h1 className="min-w-0 flex-1 truncate text-[19px] font-bold tracking-tight text-foreground">{TITLES[activeKey] ?? activeKey}</h1>
        {/* Phần có lúc hiện lúc ẩn đứng trước, để cụm điều khiển bên phải không nhảy chỗ khi đổi trang. */}
        {queued > 0 && <span className="hidden items-center rounded-full border border-warning-border bg-warning-soft px-2.5 py-1 text-xs font-medium text-warning md:inline-flex">{queued} việc đang chờ</span>}
        {["today", "post"].includes(hub.id) && <Button variant="default" size="sm" onClick={onCompose} aria-label="Tạo bài">
          <Icon name="plus" size={15} /><span className="max-sm:hidden">Tạo bài</span>
        </Button>}
        {fields.length > 1 && <Select aria-label="Lĩnh vực" title="Lĩnh vực" className="min-h-8 w-auto max-w-64 py-1 text-[13px] max-sm:order-last max-sm:w-full max-sm:max-w-none" value={current.id} onChange={(e) => select(e.target.value)}>
          {fields.map((field) => <option key={field.id} value={field.id}>{field.name}</option>)}
        </Select>}
        <div className="flex items-center gap-2 max-xl:order-last max-xl:w-full max-xl:overflow-x-auto">
          <span className="text-xs font-medium text-muted-foreground max-xl:hidden">Chế độ</span>
          {care.error && <button type="button" className="text-xs text-destructive underline" onClick={() => void care.reload()}>Tải lại chế độ</button>}
          <div role="radiogroup" aria-label="Chế độ chăm sóc" className="inline-flex gap-0.5 rounded-lg border border-border/70 bg-muted p-[3px]">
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
        <Button variant="destructive" size="sm" aria-pressed={paused} onClick={onTogglePause} title={paused ? "Cho phép app tự chạy lại" : "Ngừng mọi việc app tự làm trên trình duyệt: quét, đăng, bình luận, nhắn tin"}
          className={paused ? "border-destructive bg-destructive-soft font-semibold" : undefined}>
          {paused ? "Đã dừng · Bật lại" : "Dừng khẩn cấp"}
        </Button>
        <Button variant="ghost" size="icon" onClick={onRefresh} aria-label="Làm mới dữ liệu" title="Làm mới">
          <Icon name="refresh" size={16} />
        </Button>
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
