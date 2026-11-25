import { useApp } from "@/dashboard/app-context";
import { AccountAvatar } from "@/dashboard/account-avatar";
import { Icon, isIconName } from "@/shared/ui/icons";
import { openAddChannel } from "@/dashboard/add-channel";
import { HUBS, hubOf, keysOf } from "@shared/nav";
import { STATUS_TEXT, accountDialog } from "@/dashboard/accounts";
import { cn } from "@/shared/lib/utils";
import channelCueMark from "../../../assets/brand/channelcue-mark.svg?inline";

interface Props { activeKey: string; badges: Record<string, number>; pending: number; go: (key: string) => void }

export function Sidebar({ activeKey, badges, pending, go }: Props) {
  const { state, error } = useApp();
  const activeHub = hubOf(activeKey).id;
  const status = state ? (error ? "Mất kết nối" : "Đã kết nối") : error ? `Lỗi: ${error}` : "Đang kết nối…";
  const online = !!state && !error;

  return (
    <aside className="flex flex-col gap-3 border-b bg-card px-3 py-3 md:sticky md:top-0 md:h-screen md:gap-4 md:border-b-0 md:border-r md:py-4">
      <div className="flex items-center gap-2.5 px-2">
        <img className="size-8 shrink-0 rounded-lg shadow-sm" src={channelCueMark} alt="" />
        <div className="leading-tight"><div className="text-[15px] font-semibold tracking-tight">ChannelCue</div><div className="text-[11px] text-muted-foreground">Bảng điều khiển cục bộ</div></div>
      </div>

      <nav className="flex gap-1 overflow-x-auto md:flex-col md:gap-0.5" aria-label="Khu chức năng">
        {HUBS.map((hub) => {
          const n = hub.tabs.reduce((sum, tab) => sum + keysOf(tab).reduce((s, k) => s + (badges[k] ?? 0), 0), 0);
          const on = hub.id === activeHub;
          return (
            <button
              key={hub.id}
              onClick={() => go(hub.id === "today" && !pending ? "overview" : hub.tabs[0].key)}
              aria-current={on ? "page" : undefined}
              className={cn(
                "group relative flex min-h-10 w-full items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-left text-[13px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                on && "bg-primary-soft text-accent hover:bg-primary-soft hover:text-accent",
              )}
            >
              {on && <span className="absolute inset-y-2 left-0 hidden w-[3px] rounded-r bg-primary md:block" />}
              {isIconName(hub.id) && <Icon name={hub.id} className={cn("shrink-0", on ? "opacity-100" : "opacity-70 group-hover:opacity-100")} />}
              {hub.name}
              {n > 0 && <span className="ml-auto min-w-5 rounded-full bg-primary px-1.5 text-center text-[11px] font-semibold leading-5 text-primary-foreground" aria-label={`${n} mục mới`}>{n}</span>}
            </button>
          );
        })}
      </nav>

      <div className="hidden min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto border-t pt-3 md:flex">
        <div className="flex items-center px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Kênh
          <button aria-label="Thêm kênh" title="Thêm kênh" onClick={openAddChannel} className="ml-auto grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"><Icon name="plus" size={16} /></button>
        </div>
        {state?.accounts.map((a) => (
          <button key={a.id} onClick={() => accountDialog.set({ kind: "channel", id: a.id })} title={STATUS_TEXT[a.status ?? "unknown"]} className="flex min-h-9 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted">
            <AccountAvatar account={a} />
            <span className="min-w-0 truncate text-[13px] font-medium">{a.profileName || a.label}</span>
          </button>
        ))}
        {state && !state.accounts.length && <p className="px-2 py-1 text-xs text-muted-foreground">Chưa có kênh nào.</p>}
      </div>

      <div className="flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-[11px] text-muted-foreground md:mt-auto">
        <span className={cn("size-2 shrink-0 rounded-full", online ? "bg-success" : "bg-destructive")} aria-hidden="true" />
        <span className="font-medium text-foreground">{status}</span>
        <span className="ml-auto truncate font-mono">{location.host}</span>
      </div>
    </aside>
  );
}
