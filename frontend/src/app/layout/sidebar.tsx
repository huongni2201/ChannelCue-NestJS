import { useApp } from "@/dashboard/app-context";
import { AccountAvatar } from "@/dashboard/account-avatar";
import { Icon, isIconName } from "@/shared/ui/icons";
import { openAddChannel } from "@/dashboard/add-channel";
import { HUBS, hubOf, keysOf, viewsOf } from "@shared/nav";
import { STATUS_TEXT, accountDialog } from "@/dashboard/accounts";
import { cn } from "@/shared/lib/utils";
import channelCueMark from "../../../assets/brand/channelcue-mark.svg?inline";

interface Props { activeKey: string; badges: Record<string, number>; pending: number; go: (key: string) => void }

export function Sidebar({ activeKey, badges, pending, go }: Props) {
  const { state, error } = useApp();
  const groups = [
    { title: "Công việc", ids: ["today", "post", "video-studio", "try-on"] },
    { title: "Khách hàng", ids: ["inbox", "find"] },
    { title: "Quản lý", ids: ["analytics", "ai", "setup"] },
  ];
  const activeHub = hubOf(activeKey).id;
  const status = state ? (error ? "Mất kết nối" : "Đã kết nối") : error ? `Lỗi: ${error}` : "Đang kết nối…";
  const online = !!state && !error;

  return (
    <aside className="flex min-w-0 items-center gap-2 border-b md:flex-col md:items-stretch md:overflow-y-auto border-border/90 bg-card px-3 py-3 md:sticky md:top-0 md:h-screen md:gap-4 md:border-b-0 md:border-r md:py-4">
      <div className="flex items-center gap-2.5 px-2 py-0.5">
        <img className="size-8 shrink-0 rounded-[9px] shadow-xs ring-1 ring-border/60" src={channelCueMark} alt="ChannelCue" />
        <div className="hidden min-w-0 leading-tight md:block">
          <div className="truncate text-[15px] font-bold tracking-tight text-foreground">ChannelCue</div>
          <div className="truncate text-[11px] font-medium text-muted-foreground">Workspace cục bộ</div>
        </div>
      </div>

      <select aria-label="Đi đến trang" value={activeKey} onChange={e => go(e.target.value)}
        className="h-10 min-w-0 flex-1 rounded-lg border bg-card px-2 text-sm font-medium md:hidden">
        {HUBS.map(hub => <optgroup key={hub.id} label={hub.name}>
          {hub.tabs.flatMap(t => viewsOf(t).map(([key, label]) =>
            <option key={key} value={key}>{label}{badges[key] ? " (" + badges[key] + ")" : ""}</option>))}
        </optgroup>)}
      </select>
      <span className={cn("size-2 shrink-0 rounded-full md:hidden", online ? "bg-success" : "bg-destructive")} role="status" aria-label={status} />
      <nav className="hidden shrink-0 flex-col gap-2 md:flex" aria-label="Khu chức năng">
        {groups.map(group => (
          <details key={group.title} open>
            <summary className="cursor-pointer px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{group.title}</summary>
            {HUBS.filter(hub => group.ids.includes(hub.id)).map((hub) => {
              const n = hub.tabs.reduce((sum, tab) => sum + keysOf(tab).reduce((s, k) => s + (badges[k] ?? 0), 0), 0);
              const on = hub.id === activeHub;
              return (
                <button
                  key={hub.id}
                  onClick={() => go(hub.id === "today" && !pending ? "overview" : hub.tabs[0].key)}
                  aria-current={on ? "page" : undefined}
                  className={cn(
                    "group relative flex min-h-9 w-full cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-left text-[13px] font-medium text-muted-foreground transition-colors duration-150 hover:bg-muted-soft hover:text-foreground",
                    on && "bg-primary-soft font-semibold text-accent hover:bg-primary-soft hover:text-accent",
                  )}
                >
                  {on && <span className="absolute inset-y-2 left-0 hidden w-[3px] rounded-r-full bg-primary md:block" />}
                  {isIconName(hub.id) && <Icon name={hub.id} size={17} className={cn("shrink-0 transition-opacity duration-150", on ? "text-primary opacity-100" : "opacity-70 group-hover:opacity-100")} />}
                  <span className="truncate">{hub.name}</span>
                  {n > 0 && <span className="ml-auto min-w-5 rounded-full bg-primary px-1.5 text-center text-[11px] font-semibold leading-5 text-primary-foreground" aria-label={`${n} mục mới`}>{n}</span>}
                </button>
              );
            })}
          </details>
        ))}
      </nav>

      <div className="hidden min-h-24 flex-1 flex-col gap-0.5 overflow-y-auto border-t border-border/80 pt-3 md:flex">
        <div className="flex items-center px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          <span>Kênh ({state?.accounts.length ?? 0})</span>
          <button
            aria-label="Thêm kênh"
            title="Thêm kênh"
            onClick={openAddChannel}
            className="ml-auto grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground"
          >
            <Icon name="plus" size={15} />
          </button>
        </div>
        {state?.accounts.map((a) => (
          <button
            key={a.id}
            onClick={() => accountDialog.set({ kind: "channel", id: a.id })}
            title={STATUS_TEXT[a.status ?? "unknown"]}
            className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors duration-150 hover:bg-muted-soft"
          >
            <AccountAvatar account={a} />
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">{a.profileName || a.label}</span>
            <span
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                a.status === "ok" ? "bg-success" : a.status === "bad" || a.status === "blocked" ? "bg-destructive" : "bg-muted-foreground/40",
              )}
              aria-hidden="true"
            />
          </button>
        ))}
        {state && !state.accounts.length && (
          <div className="rounded-lg border border-dashed border-border bg-muted-soft/70 px-3 py-3 text-center text-xs text-muted-foreground">
            Chưa có kênh nào.
          </div>
        )}
      </div>

      <div className="hidden shrink-0 items-center gap-2 rounded-lg border border-border/80 bg-muted-soft md:flex px-3 py-2 text-[11px] text-muted-foreground md:mt-auto">
        <span className={cn("size-2 shrink-0 rounded-full", online ? "bg-success" : "bg-destructive")} aria-hidden="true" />
        <span className="font-semibold text-foreground">{status}</span>
        <span className="ml-auto truncate font-mono text-[10.5px]">{location.host}</span>
      </div>
    </aside>
  );
}
