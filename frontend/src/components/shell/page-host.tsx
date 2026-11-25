import { ErrorBoundary } from "@/components/error-boundary";
import { EmbedFrame } from "@/components/embed-frame";
import { PAGES } from "@/tabs/registry";
import { TITLES } from "@shared/nav";

// Embedded apps stay mounted once opened (hidden when inactive) so their state survives tab switches;
// React pages mount only while active so their timers stop.
const everOpened = new Set<string>();

export function PageHost({ activeKey }: { activeKey: string }) {
  everOpened.add(activeKey);
  const embeds = [...everOpened].filter((k) => PAGES[k]?.embed);
  const Page = PAGES[activeKey]?.component;

  return (
    <div className="relative min-h-0 flex-1 overflow-auto">
      {Page && <ErrorBoundary key={activeKey}><div className="px-5 pb-8 pt-5 md:px-7"><Page /></div></ErrorBoundary>}
      {embeds.map((k) => <div key={k} className="absolute inset-0" hidden={k !== activeKey}><EmbedFrame spec={PAGES[k].embed!} title={TITLES[k] ?? k} visible={k === activeKey} /></div>)}
    </div>
  );
}
