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
    <aside className="flex min-w-0 items-center gap-2 border-b md:flex-col md:items-stretch md:overflow-y-auto border-border bg-card px-3 py-3 md:sticky md:top-0 md:h-screen md:gap-4 md:border-b-0 md:border-r md:py-4">
      <div className="flex items-center gap-2.5 px-2 py-0.5">
        <img className="size-8 shrink-0 rounded-[9px]" src={channelCueMark} alt="ChannelCue" />
        <div className="hidden min-w-0 truncate text-[15px] font-bold tracking-tight text-foreground md:block">ChannelCue</div>
      </div>

      <select aria-label="Đi đến trang" value={activeKey} onChange={e => go(e.target.value)}
        className="h-10 min-w-0 flex-1 rounded-lg border bg-card px-2 text-sm font-medium md:hidden">
        {HUBS.map(hub => <optgroup key={hub.id} label={hub.name}>
          {hub.tabs.flatMap(t => viewsOf(t).map(([key, label]) =>
            <option key={key} value={key}>{label}{badges[key] ? " (" + badges[key] + ")" : ""}</option>))}
        </optgroup>)}
      </select>
      <span className={cn("size-2 shrink-0 rounded-full md:hidden", online ? "bg-success" : "bg-destructive")} role="status" aria-label={status} />
      <nav className="hidden shrink-0 flex-col gap-3 md:flex" aria-label="Khu chức năng">
        {groups.map(group => (
          <div key={group.title}>
            <div className="px-3 pb-1 text-xs text-muted-foreground">{group.title}</div>
            {HUBS.filter(hub => group.ids.includes(hub.id)).map((hub) => {
              const n = hub.tabs.reduce((sum, tab) => sum + keysOf(tab).reduce((s, k) => s + (badges[k] ?? 0), 0), 0);
              const on = hub.id === activeHub;
              return (
                <button
                  key={hub.id}
                  onClick={() => go(hub.id === "today" && !pending ? "overview" : hub.tabs[0].key)}
                  aria-current={on ? "page" : undefined}
                  className={cn(
                    "group flex min-h-9 w-full cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-left text-[13px] font-medium text-muted-foreground transition-colors duration-150 hover:bg-muted-soft hover:text-foreground",
                    on && "bg-primary-soft font-semibold text-accent hover:bg-primary-soft hover:text-accent",
                  )}
                >
                  {isIconName(hub.id) && <Icon name={hub.id} size={17} className={cn("shrink-0 transition-opacity duration-150", on ? "text-primary opacity-100" : "opacity-70 group-hover:opacity-100")} />}
                  <span className="truncate">{hub.name}</span>
                  {n > 0 && <span className="ml-auto min-w-5 rounded-full bg-primary px-1.5 text-center text-[11px] font-semibold leading-5 text-primary-foreground" aria-label={`${n} mục mới`}>{n}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="hidden min-h-24 flex-1 flex-col gap-0.5 overflow-y-auto border-t border-border/80 pt-3 md:flex">
        <div className="flex items-center pb-1 pl-3 pr-2 text-xs text-muted-foreground">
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
            className="flex min-h-9 shrink-0 cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors duration-150 hover:bg-muted-soft"
          >
            <AccountAvatar account={a} />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-[13px] font-medium text-foreground">{a.profileName || a.label}</span>
              {(a.status === "bad" || a.status === "blocked") && <span className="block truncate text-xs text-destructive">{STATUS_TEXT[a.status]}</span>}
            </span>
          </button>
        ))}
        {state && !state.accounts.length && (
          <div className="rounded-lg border border-dashed border-border bg-muted-soft/70 px-3 py-3 text-center text-xs text-muted-foreground">
            Chưa có kênh nào.
          </div>
        )}
      </div>

      <div className="hidden shrink-0 items-center gap-2 border-t border-border px-3 pt-3 text-xs md:flex text-muted-foreground md:mt-auto">
        <span className={cn("size-2 shrink-0 rounded-full", online ? "bg-success" : "bg-destructive")} aria-hidden="true" />
        <span className="font-medium text-foreground">{status}</span>
        <span className="ml-auto truncate text-xs">{location.host}</span>
      </div>
    </aside>
  );
}
