import { ErrorBoundary } from "@/shared/ui/error-boundary";
import { PAGES } from "@/app/routing/registry";

// Pages marked keepMounted stay mounted once opened (hidden when inactive) so their state survives tab switches;
// the other pages mount only while active so their timers stop.
const everOpened = new Set<string>();

export function PageHost({ activeKey }: { activeKey: string }) {
  everOpened.add(activeKey);
  const kept = [...everOpened].filter((k) => PAGES[k]?.keepMounted);
  const active = PAGES[activeKey];

  return (
    <div className="relative min-h-0 flex-1 overflow-auto">
      {active && !active.keepMounted && <ErrorBoundary key={activeKey}><div className="px-5 pb-8 pt-5 md:px-7"><active.component /></div></ErrorBoundary>}
      {kept.map((k) => { const Page = PAGES[k].component; return <div key={k} className="absolute inset-0 overflow-auto" hidden={k !== activeKey}><ErrorBoundary><Page /></ErrorBoundary></div>; })}
    </div>
  );
}
