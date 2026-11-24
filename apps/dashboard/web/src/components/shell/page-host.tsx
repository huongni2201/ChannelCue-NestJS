import { ErrorBoundary } from "@/components/error-boundary";
import { EmbedFrame } from "@/components/embed-frame";
import { LegacyFrame } from "@/components/legacy-frame";
import { PAGES } from "@/tabs/registry";
import { TITLES } from "@/nav";

// Embedded and legacy frames stay mounted once opened (hidden when inactive) so form input and scroll survive tab switches;
// React pages mount only while active so their timers stop.
const everOpened = new Set<string>();
let lastLegacy = "overview";

export function PageHost({ activeKey }: { activeKey: string }) {
  everOpened.add(activeKey);
  const embeds = [...everOpened].filter((k) => PAGES[k]?.embed);
  const legacyOpened = [...everOpened].some((k) => !PAGES[k]?.component && !PAGES[k]?.embed);
  const active = PAGES[activeKey];
  const Page = active?.component;
  const legacyActive = !active?.component && !active?.embed;
  if (legacyActive) lastLegacy = activeKey;

  return (
    <div className="relative min-h-0 flex-1 overflow-auto">
      {Page && <ErrorBoundary key={activeKey}><div className="px-5 pb-6 md:px-7"><Page /></div></ErrorBoundary>}
      {embeds.map((k) => <div key={k} className="absolute inset-0" hidden={k !== activeKey}><EmbedFrame spec={PAGES[k].embed!} title={TITLES[k] ?? k} visible={k === activeKey} /></div>)}
      {legacyOpened && <div className="absolute inset-0" hidden={!legacyActive}><LegacyFrame pageKey={lastLegacy} visible={legacyActive} /></div>}
    </div>
  );
}
