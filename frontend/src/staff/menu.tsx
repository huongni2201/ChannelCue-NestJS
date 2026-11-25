import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { api } from "@/tabs/chat-hub/api";
import { isChannelRunning } from "@/tabs/chat-hub/channels";
import { useApp } from "@/tabs/chat-hub/context";
import { NAV_GROUP_ORDER, NAV_GROUP_TITLES, PAGES } from "./pages";

const navButton = "relative flex w-full items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 py-2 text-left hover:bg-background max-md:min-w-16 max-md:flex-col max-md:gap-0.5 max-md:px-2 max-md:py-1.5 max-md:text-[11px]";

export function Menu({ activePage, onNavigate }: { activePage: string; onNavigate: (id: string) => void }) {
  const { status, tick, setBotEnabled } = useApp();
  const [pendingLearning, setPendingLearning] = useState(0);

  // Items waiting for review in "Bot tự học": refreshed on every tick.
  useEffect(() => {
    api.learning.list().then((queues) => setPendingLearning(queues.cho.length + queues.thieu.length)).catch(() => {});
  }, [tick, activePage]);

  const badges: Record<string, number> = { inbox: status.unreadTotal, learning: pendingLearning };
  const channels = status.channels;

  return (
    <nav aria-label="Menu" className="flex min-h-0 flex-col gap-1 overflow-y-auto border-border bg-card p-1.5 max-md:order-2 max-md:flex-row max-md:overflow-x-auto max-md:border-t md:border-r md:px-3 md:py-[18px]">
      <div className="px-2.5 pb-3.5 text-[17px] font-bold max-md:hidden">Kênh Chat<small className="block text-xs font-normal text-muted-foreground">Chatbot AI · ChannelCue</small></div>
      <button type="button" className={navButton} onClick={() => (location.href = "/board/#/van-phong-3d")}><span aria-hidden>🏢</span>Văn phòng công ty</button>
      <button type="button" className={navButton} onClick={() => (location.href = "/board/")}><span aria-hidden>📊</span>Quản lý (việc, kho, đơn)</button>
      {NAV_GROUP_ORDER.map((group, index) => {
        const pages = PAGES.filter((page) => page.group === group);
        if (!pages.length) return null;
        return [
          index > 0 && (NAV_GROUP_TITLES[group]
            ? <div key={group + "-title"} className="mx-2.5 mb-0.5 mt-3 text-[11px] font-bold uppercase tracking-wider text-accent max-md:hidden">{NAV_GROUP_TITLES[group]}</div>
            : <div key={group + "-divider"} className="mx-2.5 my-1.5 border-t max-md:hidden" />),
          ...pages.map((page) => {
            const active = activePage === page.id;
            const count = badges[page.id] ?? 0;
            return (
              <button key={page.id} type="button" className={cn(navButton, active && "bg-primary-soft font-semibold text-primary shadow-[inset_3px_0_0_var(--primary)]")}
                aria-current={active ? "page" : undefined} onClick={() => onNavigate(page.id)}>
                <span aria-hidden>{page.icon}</span>{page.label}
                {count > 0 && <span className="ml-auto rounded-full bg-destructive px-[7px] py-px text-[11px] font-bold text-white max-md:absolute max-md:right-1 max-md:top-0 max-md:ml-0">{count}</span>}
              </button>
            );
          }),
        ];
      })}
      <div className="mt-auto p-2.5 text-xs text-muted-foreground max-md:hidden">
        <Checkbox className="text-sm text-foreground" checked={status.config.enabled} onChange={(event) => setBotEnabled(event.target.checked)}>Bot đang bật</Checkbox>
        <div className="mt-2 flex flex-col items-start gap-1">
          {([["Zalo", channels.zalo], ["Zalo OA", channels.zaloOA], ["Fanpage", channels.facebook], ["Telegram", channels.telegram]] as const).map(([name, value]) =>
            <Badge key={name} variant={isChannelRunning(value) ? "ok" : "default"} title={value}>{name}</Badge>)}
        </div>
      </div>
    </nav>
  );
}
