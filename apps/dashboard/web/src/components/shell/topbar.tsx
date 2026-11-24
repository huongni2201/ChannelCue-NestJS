import { toast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import type { CareMode } from "@/lib/types";
import { cn } from "@/lib/utils";
import { hubOf, tabOf, viewsOf, keysOf, TITLES } from "@/nav";

const CARE: [CareMode, string, string][] = [
  ["tay", "Tự tay", "Bạn tự trả lời và đăng. AI không soạn sẵn, không gửi gì."],
  ["duyet", "AI soạn, tôi duyệt", "AI soạn sẵn câu trả lời, bài, tin chăm khách. Không gì được gửi khi bạn chưa bấm Duyệt."],
  ["tu-dong", "AI tự làm", "AI tự trả lời và gửi trong giới hạn mỗi ngày ở Trợ lý AI. Bạn vẫn xem lại được ở Nhật ký."],
];

interface Props {
  activeKey: string;
  badges: Record<string, number>;
  care: { mode: CareMode; setMode: (m: CareMode) => Promise<string> };
  queued: number;
  go: (key: string) => void;
  onCompose: () => void;
  onRefresh: () => void;
}

export function Topbar({ activeKey, badges, care, queued, go, onCompose, onRefresh }: Props) {
  const hub = hubOf(activeKey);
  const tab = tabOf(activeKey);
  const views = tab?.views ? viewsOf(tab) : [];
  const badge = (n: number) => (n > 0 ? <span className="rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground">{n}</span> : null);

  const pick = async (mode: CareMode, hint: string) => {
    if (mode === care.mode) return;
    try { const label = await care.setMode(mode); toast(`Đã chuyển sang "${label}". ${hint}`); } catch (e) { toast((e as Error).message); }
  };

  return (
    <header className="shrink-0 px-5 pt-5 md:px-7">
      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <h1 className="mr-auto text-[22px] font-semibold tracking-tight">{TITLES[activeKey] ?? activeKey}</h1>
        <div className="flex items-center gap-2 max-md:order-last max-md:w-full max-md:overflow-x-auto">
          <span className="text-xs text-muted-foreground max-xl:hidden">Chế độ</span>
          <div role="radiogroup" aria-label="Chế độ chăm sóc" className="inline-flex gap-0.5 rounded-[10px] bg-muted p-[3px]">
            {CARE.map(([mode, label, hint]) => (
              <button key={mode} role="radio" aria-checked={mode === care.mode} title={hint} onClick={() => pick(mode, hint)}
                className={cn("whitespace-nowrap rounded-lg px-2.5 py-1 text-[12.5px] font-medium text-muted-foreground", mode === care.mode && (mode === "tu-dong" ? "bg-primary text-primary-foreground" : "bg-card text-foreground shadow-sm"))}>{label}</button>
            ))}
          </div>
        </div>
        <Button variant="default" size="sm" onClick={onCompose}>＋ Tạo bài</Button>
        <Button variant="ghost" size="sm" onClick={onRefresh}>↻ Làm mới</Button>
        <span className={cn("rounded-full border px-2.5 py-0.5 text-xs", queued ? "bg-warning-soft text-warning" : "bg-primary-soft text-accent")}>{queued ? `bridge: ${queued} chờ extension` : "local"}</span>
      </div>

      <div role="tablist" className="mb-4 flex flex-wrap gap-1 border-b pb-2.5">
        {hub.tabs.map((t) => {
          const on = t === tab;
          const n = keysOf(t).reduce((s, k) => s + (badges[k] ?? 0), 0);
          return (
            <button key={t.key} role="tab" aria-selected={on} onClick={() => go(t.key)}
              className={cn("inline-flex items-center gap-1.5 rounded-full border border-transparent px-3 py-1.5 text-[13px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground", on && "border-primary-soft bg-primary-soft text-accent")}>
              {t.label}{badge(n)}
            </button>
          );
        })}
      </div>

      {views.length > 0 && (
        <div className="-mt-2 mb-4 flex flex-wrap gap-1.5">
          {views.map(([key, label]) => (
            <button key={key} onClick={() => go(key)} className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px]", key === activeKey && "border-primary bg-primary-soft font-semibold")}>
              {label}{badge(badges[key] ?? 0)}
            </button>
          ))}
        </div>
      )}
    </header>
  );
}
