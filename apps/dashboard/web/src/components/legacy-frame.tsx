import { useEffect, useRef } from "react";

// One shared iframe runs the old dashboard (/cu/) for every page not yet ported to React.
// Switching page = changing its hash, so the old app keeps its state between tabs.
let frameWindow: Window | null = null;
const queue: unknown[] = [];

/** Send a command to the old dashboard; held until its iframe has loaded. */
export function postToLegacy(message: { type: "refresh" } | { type: "composer"; preset: object }) {
  if (frameWindow) frameWindow.postMessage(message, location.origin);
  else queue.push(message);
}

export function LegacyFrame({ pageKey, visible }: { pageKey: string; visible: boolean }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const first = useRef(pageKey);
  useEffect(() => {
    const win = ref.current?.contentWindow;
    if (win && frameWindow === win && win.location.hash !== `#${pageKey}`) win.location.hash = pageKey;
  }, [pageKey]);
  return (
    <iframe
      ref={ref}
      title="ChannelCue"
      src={`/cu/#${first.current}`}
      hidden={!visible}
      onLoad={() => { frameWindow = ref.current!.contentWindow; for (const m of queue.splice(0)) frameWindow!.postMessage(m, location.origin); }}
      className="size-full border-0"
    />
  );
}
