import { useApp } from "@/app-context";
import { AccountAvatar } from "@/components/account-avatar";
import { openAddChannel } from "@/lib/add-channel";
import { HUBS, hubOf, keysOf } from "@/nav";
import { STATUS_TEXT, accountDialog } from "@/tabs/system/common";
import { cn } from "@/lib/utils";

interface Props { activeKey: string; badges: Record<string, number>; pending: number; go: (key: string) => void }

export function Sidebar({ activeKey, badges, pending, go }: Props) {
  const { state, error } = useApp();
  const activeHub = hubOf(activeKey).id;
  const status = state ? (error ? "Mất kết nối" : "Đã kết nối") : error ? `Lỗi: ${error}` : "Đang kết nối…";
  const online = !!state && !error;

  return (
    <aside className="flex flex-col gap-4 border-b bg-card px-3 py-4 md:sticky md:top-0 md:h-screen md:border-b-0 md:border-r">
      <div className="flex items-center gap-2.5 px-2">
        <div className="grid size-[34px] place-items-center rounded-[10px] bg-foreground text-[15px] font-bold text-background">C</div>
        <div><div className="text-[15px] font-bold leading-tight">ChannelCue</div><div className="text-[11.5px] text-muted-foreground">local dashboard</div></div>
      </div>

      <nav className="flex gap-0.5 overflow-x-auto md:flex-col" aria-label="Khu chức năng">
        {HUBS.map((hub) => {
          const n = hub.tabs.reduce((sum, tab) => sum + keysOf(tab).reduce((s, k) => s + (badges[k] ?? 0), 0), 0);
          return (
            <button
              key={hub.id}
              onClick={() => go(hub.id === "today" && !pending ? "overview" : hub.tabs[0].key)}
              aria-current={hub.id === activeHub ? "page" : undefined}
              className={cn("flex w-full items-center gap-2.5 whitespace-nowrap rounded-[9px] border-0 px-3 py-2.5 text-left text-sm font-medium transition-colors hover:bg-muted", hub.id === activeHub && "bg-primary-soft text-accent")}
            >
              <span className="w-[18px] text-center opacity-75">{hub.icon}</span>{hub.name}
              {n > 0 && <span className="ml-auto rounded-full bg-primary px-1.5 text-[11px] font-medium text-primary-foreground">{n}</span>}
            </button>
          );
        })}
      </nav>

      <div className="hidden min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto md:flex">
        <div className="flex items-center px-2 pb-1 text-[11.5px] font-semibold uppercase tracking-wide text-muted-foreground">
          Kênh
          <button aria-label="Thêm kênh" title="Thêm kênh" onClick={openAddChannel} className="ml-auto rounded px-1.5 text-base leading-none hover:bg-muted">＋</button>
        </div>
        {state?.accounts.map((a) => (
          <button key={a.id} onClick={() => accountDialog.set({ kind: "channel", id: a.id })} title={STATUS_TEXT[a.status ?? "unknown"]} className="flex items-center gap-2.5 rounded-[9px] px-2 py-1.5 text-left hover:bg-muted">
            <AccountAvatar account={a} />
            <span className="min-w-0"><span className="block truncate text-[13px] font-medium">{a.profileName || a.label}</span></span>
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-1.5 px-2 text-[11.5px] text-muted-foreground md:mt-auto">
        <div className="flex items-center gap-1.5"><span className={cn("size-2 rounded-full", online ? "bg-success" : "bg-destructive")} />{status}</div>
        <div className="font-mono">{location.host}</div>
      </div>
    </aside>
  );
}
